// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ read: vi.fn(), publish: vi.fn() }));
vi.mock("./sql", () => ({ default: vi.fn(() => { throw new Error("Live SQL forbidden"); }) }));
vi.mock("./fyRevenueGoals", async original => ({ ...await original(), readRevenueState: m.read, publishRevenueState: m.publish }));
import { aggregateSamePeriodCsv, inspectSamePeriodQuery, refreshSamePeriod, readSamePeriodStates } from "./fySamePeriod";
import { samePeriodEstimate, validateSamePeriodSource } from "@/utils/fySamePeriod";
import { defaultBudgetFundNames } from "@/utils/fyBudgetCash";
const columns = { giftId: "System Record ID", amount: "Gift Amount", giftDate: "Gift Date", giftType: "Gift Type" };
const source = { queryId: "31162", queryName: "Tax", columns, projection: "set_aside", confirmed: true };
const csv = "System Record ID,Gift Amount,Gift Date,Gift Type\n1,100.05,12/8/2025,One-Time Gift\n1,100.05,12/8/2025,One-Time Gift\n2,200,6/30/2026,One-Time Gift\n3,99,7/1/2026,One-Time Gift";
const query = { id: "31162", name: "Tax", type: "Gift", select_fields: Object.values(columns).map(selected_field_name => ({ query_field: { selected_field_name } })) };
beforeEach(() => { vi.clearAllMocks(); m.read.mockResolvedValue({ revision: null, source: null, snapshot: null }); m.publish.mockImplementation(async (_, state) => state); });
it("deduplicates by gift ID/date/amount, keeps daily totals, and leaves donor identities out of saved data", () => {
  const result = aggregateSamePeriodCsv("tax", csv, source, 4, "2025-12-08");
  expect(result).toMatchObject({ rawRows: 4, duplicateRows: 1, outsideComparisonRows: 1, days: [{ date: "2025-12-08", cents: 10005 }, { date: "2026-06-30", cents: 20000 }] });
  expect(result.days[0]).not.toHaveProperty("giftId");
});
it.each([
  [csv, 3], [csv.replace("1,100.05,12/8/2025", "1,100.06,12/8/2025"), 4],
  [csv.replace("1,100.05,12/8/2025", "1,100.05,12/9/2025"), 4], [csv.replace("12/8/2025", "2/30/2026"), 4],
  [csv.replace("100.05", ""), 4], [csv.replace("Gift Date", "Date Added"), 4],
])("rejects partial downloads, ambiguous duplicates, invalid dates/amounts, and missing fields", (text, count) => {
  expect(() => aggregateSamePeriodCsv("tax", text, source, count, "2025-12-08")).toThrow();
});
it("requires split outputs for mult-fund gifts and counts each fund split once", () => {
  const cash = { mode: "gift", columns: { ...columns, fundId: "Fund System Record ID", fundName: "Fund Description" } };
  const data = "System Record ID,Gift Amount,Gift Date,Gift Type,Fund System Record ID,Fund Description,Gift Split System Record ID\n1,100,12/8/2025,One-Time Gift,10,Impact,100\n1,100,12/8/2025,One-Time Gift,11,Other,101";
  expect(() => aggregateSamePeriodCsv("cash", data, cash, 2, "2025-12-08")).toThrow("conflicting");
  const result = aggregateSamePeriodCsv("cash", data, { ...cash, mode: "split", columns: { ...cash.columns, splitId: "Gift Split System Record ID" } }, 2, "2025-12-08");
  expect(result.days).toEqual([{ date: "2025-12-08", cents: 20000, funds: [{ name: "Impact", cents: 10000 }, { name: "Other", cents: 10000 }] }]);
});
it("inspects only the fixed nonprompted Gift query and checks outputs before saving", () => {
  expect(inspectSamePeriodQuery("tax", query).suggested).toEqual(columns);
  expect(() => inspectSamePeriodQuery("tax", { ...query, id: "31163" })).toThrow();
  expect(() => inspectSamePeriodQuery("tax", { ...query, has_ask_fields: true })).toThrow();
  expect(() => inspectSamePeriodQuery("tax", { ...query, name: "Changed" }, source)).toThrow();
});
it("publishes only verified complete history with a coverage date and revision fence", async () => {
  const transport = { metadata: vi.fn().mockResolvedValue(query), execute: vi.fn().mockResolvedValue({ body: new TextEncoder().encode(csv), contentType: "text/csv", queryJobRowCount: 4 }) };
  const result = await refreshSamePeriod({ kind: "tax", input: source, revision: null, user: { id: 1 }, transport, now: new Date("2026-12-07T15:00:00Z") });
  expect(result.snapshot.coverageStartsOn).toBe("2025-12-08"); expect(transport.metadata).toHaveBeenCalledTimes(2);
  expect(result.lastRefreshChange).toMatchObject({ beforeCents: null, afterCents: 3001, deltaCents: null,
    window: { startsOn: "2025-12-08", endsOn: "2026-06-30" } });
  expect(m.publish.mock.calls[0][3]).toBe("report:fy-revenue-goals:same-period:tax:v1");
});
it("retains prior history when revisions or provider results fail", async () => {
  const transport = { metadata: vi.fn().mockResolvedValue(query), execute: vi.fn().mockRejectedValue(new Error("NXT unavailable")) };
  await expect(refreshSamePeriod({ kind: "tax", input: source, revision: "old", user: { id: 1 }, transport })).rejects.toThrow("changed");
  expect(transport.metadata).not.toHaveBeenCalled();
  await expect(refreshSamePeriod({ kind: "tax", input: source, revision: null, user: { id: 1 }, transport, now: new Date("2026-12-07T15:00:00Z") })).rejects.toThrow("NXT unavailable");
  expect(m.publish).not.toHaveBeenCalled();
});
it("does not expose internal snapshot provenance", async () => {
  m.read.mockResolvedValue({ revision: "one", source, snapshot: { days: [] }, updatedBy: 7 });
  expect((await readSamePeriodStates()).tax).not.toHaveProperty("updatedBy");
});
it("leaves payment and commitment rows out before computing daily history", () => {
  const result = aggregateSamePeriodCsv("tax", csv + "\n4,100000,12/8/2025,Pledge Payment\n5,200000,12/8/2025,Matching Gift Pledge Payment\n6,300000,12/8/2025,Pay-Stock/Property", source, 7, "2025-12-08");
  expect(result).toMatchObject({ excludedPaymentRows: 3, duplicateRows: 1 });
  expect(result.days.map(day => day.cents)).toEqual([10005, 20000]);
});
it("uses actual split amounts, not repeated whole-gift amounts, for a verified cash source", () => {
  const cash = validateSamePeriodSource("cash", { queryId: "31163", queryName: "Cash", confirmed: true,
    mode: "split", fundNames: defaultBudgetFundNames(), columns: { ...columns, amount: "Gift Split Amount",
      fundId: "Fund System Record ID", fundName: "Fund Description", splitId: "Gift Split System Record ID" } });
  const data = "System Record ID,Gift Amount,Gift Date,Gift Type,Fund System Record ID,Fund Description,Gift Split System Record ID,Gift Split Amount\n1,100,12/8/2025,One-Time Gift,10,Impact,100,30\n1,100,12/8/2025,One-Time Gift,11,Other,101,70\n1,100,12/8/2025,One-Time Gift,10,Impact,100,30";
  expect(aggregateSamePeriodCsv("cash", data, cash, 3, "2025-12-08")).toMatchObject({ duplicateRows: 1, days: [{ date: "2025-12-08", cents: 10000,
    funds: [{ name: "Impact", cents: 3000 }, { name: "Other", cents: 7000 }] }] });
});
it("allows a verified empty estimate after excluding every payment row, but holds missing gift types", () => {
  const data = "System Record ID,Gift Amount,Gift Date,Gift Type\n1,100,12/8/2025,Pledge Payment";
  expect(aggregateSamePeriodCsv("tax", data, source, 1, "2025-12-08")).toMatchObject({ days: [], excludedPaymentRows: 1, duplicateRows: 0 });
  expect(() => validateSamePeriodSource("tax", { ...source, columns: { ...columns, giftType: "" } })).toThrow("Gift Type");
});

const cashSource = { queryId: "31163", queryName: "Cash", confirmed: true, mode: "gift", fundNames: defaultBudgetFundNames(),
  columns: { ...columns, fundId: "Fund System Record ID", fundName: "Fund Description" } };
const cashCsv = [
  "System Record ID,Gift Amount,Gift Date,Gift Type,Fund System Record ID,Fund Description",
  "11,53,11/18/2025,One-Time Gift,1,General",
  "11,53,11/18/2025,One-Time Gift,8,Scholarships",
  "12,100,12/8/2025,One-Time Gift,1,General",
  "12,100,12/8/2025,One-Time Gift,8,Scholarships",
  "13,300,12/9/2025,One-Time Gift,10,Future. Made. Impact Fund",
  "13,300,12/9/2025,One-Time Gift,10,Future. Made. Impact Fund",
  "14,200,6/30/2026,One-Time Gift,1,General",
  "15,400,7/1/2026,One-Time Gift,1,General",
  "15,400,7/1/2026,One-Time Gift,8,Scholarships",
  "16,999,12/9/2025,Pledge Payment,1,General",
  "17,888,12/9/2025,Matching Gift Pledge Payment,1,General",
].join("\n");

it("excludes out-of-window allocations before validating funds, without miscounting excluded rows as duplicates", () => {
  const snapshot = aggregateSamePeriodCsv("cash", cashCsv, cashSource, 11, "2025-12-09");
  expect(snapshot).toMatchObject({ coverageStartsOn: "2025-12-09", rawRows: 11, outsideComparisonRows: 6, duplicateRows: 1, excludedPaymentRows: 2,
    days: [{ date: "2025-12-09", cents: 30000 }, { date: "2026-06-30", cents: 20000 }] });
  expect(samePeriodEstimate("cash", { snapshot }, new Date("2026-12-08T15:00:00Z"))).toMatchObject({ ready: true, cents: 50000, impactCents: 30000 });
  expect(samePeriodEstimate("cash", { snapshot }, new Date("2026-12-09T15:00:00Z"))).toMatchObject({ ready: true, cents: 20000, impactCents: 0 });
  expect(samePeriodEstimate("cash", { snapshot }, new Date("2026-12-07T15:00:00Z")).ready).toBe(false);
});
it("still rejects in-window multi-fund gifts and invalid dates, and counts all downloaded rows", () => {
  expect(() => aggregateSamePeriodCsv("cash", cashCsv.replaceAll("11/18/2025", "12/9/2025"), cashSource, 11, "2025-12-09")).toThrow("conflicting");
  expect(() => aggregateSamePeriodCsv("cash", cashCsv.replace("11/18/2025", ""), cashSource, 11, "2025-12-09")).toThrow("Gift Date");
  expect(() => aggregateSamePeriodCsv("cash", cashCsv, cashSource, 10, "2025-12-09")).toThrow("download count");
});
it.each([false, true])("does not guess eligibility for conflicting gift dates across the window, reversed=%s", reversed => {
  const lines = ["99,53,11/18/2025,One-Time Gift,1,General", "99,53,12/9/2025,One-Time Gift,1,General"];
  if (reversed) lines.reverse();
  expect(() => aggregateSamePeriodCsv("cash", [cashCsv.split("\n")[0], ...lines].join("\n"), cashSource, 2, "2025-12-09")).toThrow("conflicting dates");
});
it.each([undefined, "", "12/9/2025", "2025-02-30", "2025-06-30", "2026-07-01"])("requires an explicit valid comparison start: %s", start => {
  expect(() => aggregateSamePeriodCsv("tax", csv, source, 4, start)).toThrow("starting date");
});
it("publishes only the requested window and retains the previous snapshot for genuine in-window conflicts", async () => {
  const metadata = { ...query, id: "31163", name: "Cash", select_fields: Object.values(cashSource.columns).map(selected_field_name => ({ query_field: { selected_field_name } })) };
  const transport = { metadata: vi.fn().mockResolvedValue(metadata), execute: vi.fn().mockResolvedValue({ body: new TextEncoder().encode(cashCsv), contentType: "text/csv", queryJobRowCount: 11 }) };
  const args = { kind: "cash", input: cashSource, revision: null, user: { id: 1 }, transport, now: new Date("2026-12-08T15:00:00Z") };
  const result = await refreshSamePeriod(args);
  expect(result.snapshot).toMatchObject({ coverageStartsOn: "2025-12-09", outsideComparisonRows: 6 });
  expect(result.snapshot.days.map(day => day.date)).toEqual(["2025-12-09", "2026-06-30"]);
  expect(m.publish).toHaveBeenCalledTimes(1);
  m.publish.mockClear();
  transport.execute.mockResolvedValue({ body: new TextEncoder().encode(cashCsv.replaceAll("11/18/2025", "12/9/2025")), contentType: "text/csv", queryJobRowCount: 11 });
  await expect(refreshSamePeriod(args)).rejects.toThrow("conflicting");
  expect(m.publish).not.toHaveBeenCalled();
});
