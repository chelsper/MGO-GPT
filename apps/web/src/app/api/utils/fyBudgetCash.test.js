// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: vi.fn(() => { throw new Error("Live SQL forbidden"); }) }));
import { aggregateBudgetCashCsv, BUDGET_CASH_CACHE_KEY, inspectBudgetCashQuery, refreshBudgetCash, publicBudgetCashState, saveImpactAllocation } from "./fyBudgetCash";
import { budgetFundGroup, correctedBudgetFundNames, defaultBudgetFundNames, suggestBudgetColumns, validateBudgetCashSource } from "@/utils/fyBudgetCash";

const source = { queryId: "31075", queryName: "Budget Relieving Cash - JUMGOGPT", mode: "gift", confirmed: true,
  columns: { giftId: "System Record ID", fundId: "Fund System Record ID", fundName: "Fund Description", amount: "Gift Amount" }, fundNames: defaultBudgetFundNames() };
const splitSource = { ...source, mode: "split", columns: { ...source.columns, splitId: "Gift Split System Record ID", amount: "Gift Split Amount" } };
const metadata = config => ({ id: "31075", name: config.queryName, type: "Gift", select_fields: Object.values(config.columns).map(name => ({ query_field: { selected_field_name: name } })) });
const csv = (rows, config = source) => `${Object.values(config.columns).join(",")}\n${rows}`;
const aggregate = (rows, count, config = source) => aggregateBudgetCashCsv(csv(rows, config), config, count);
describe("Budget cash source and named funds", () => {
  it("defaults to the five requested fund names and keeps every other fund in Other Scholarships", () => {
    expect(budgetFundGroup("  JU\u2019s Greatest Needs  ", source.fundNames)).toBe("greatest_needs");
    expect(budgetFundGroup("future made impact fund", source.fundNames)).toBe("impact");
    expect(budgetFundGroup("JU Scholarship Funds", source.fundNames)).toBe("other");
    expect(budgetFundGroup("Other Non-Scholarship Fund", source.fundNames)).toBe("other");
    expect(budgetFundGroup("Parents Fund", { ...source.fundNames, parent: "Parents Fund" })).toBe("parent");
    expect(source.fundNames.parent).toBe("JU Parents Fund");
    expect(source.fundNames.future_rising).toBe("Future. Rising. Scholarship Fund");
    expect(budgetFundGroup("JU Parents Fund", source.fundNames)).toBe("parent");
    expect(budgetFundGroup("JU Parent Fund", source.fundNames)).toBe("other");
    expect(budgetFundGroup("Future Rising Scholarship Fund", source.fundNames)).toBe("future_rising");
    expect(validateBudgetCashSource(source)).toEqual(source);
    expect(validateBudgetCashSource(splitSource)).toEqual(splitSource);
  });
  it("corrects only the original default names without mutating stored settings", () => {
    const legacy = { ...source.fundNames, parent: "JU Parent Fund", future_rising: "Future Rising Scholarship Fund", impact: "Custom Impact Fund" };
    expect(correctedBudgetFundNames(legacy)).toEqual({ ...source.fundNames, impact: "Custom Impact Fund" });
    expect(legacy.parent).toBe("JU Parent Fund");
    expect(correctedBudgetFundNames({ ...legacy, parent: "Custom Parents Fund" }).parent).toBe("Custom Parents Fund");
  });
  it("suggests only unambiguous output mappings for the selected amount basis", () => {
    expect(suggestBudgetColumns(Object.values(source.columns))).toEqual({ ...source.columns, splitId: "" });
    expect(suggestBudgetColumns(Object.values(splitSource.columns), "split")).toEqual(splitSource.columns);
    expect(suggestBudgetColumns([...Object.values(source.columns), "Gift System Record ID", "Fund Name"])).toMatchObject({ giftId: "", fundName: "" });
  });
  it.each([
    { queryId: "31074" }, { confirmed: false }, { mode: "all" }, { userId: 7 },
    { fundNames: { ...source.fundNames, parent: "JU's Greatest Needs" } },
    { columns: { ...source.columns, giftId: "Gift ID" } },
    { columns: { ...source.columns, fundId: "Fund ID" } },
    { columns: { ...source.columns, amount: "Pledge Balance" } },
    { columns: { ...source.columns, amount: "Gift Split Amount" } },
    { columns: { ...source.columns, amount: "Write-off Amount" } },
  ])("rejects invalid or unsafe mappings %j", changes => expect(() => validateBudgetCashSource({ ...source, ...changes })).toThrow());
  it("requires split identity and allocation amounts in split mode", () => {
    expect(() => validateBudgetCashSource({ ...source, mode: "split" })).toThrow();
    expect(() => validateBudgetCashSource({ ...splitSource, columns: { ...splitSource.columns, amount: "Gift Amount" } })).toThrow("fund-split");
  });
  it("checks the fixed query ID, name, type and output fields", () => {
    expect(inspectBudgetCashQuery(metadata(source), source)).toMatchObject({ queryId: "31075", suggested: { ...source.columns, splitId: "" } });
    expect(() => inspectBudgetCashQuery({ ...metadata(source), id: "31074" }, source)).toThrow();
    expect(() => inspectBudgetCashQuery({ ...metadata(source), name: "Changed" }, source)).toThrow();
    expect(() => inspectBudgetCashQuery({ ...metadata(source), type: "Constituent" }, source)).toThrow();
  });
});
describe("Budget cash aggregation", () => {
  it("reconciles the six rows to the total and counts duplicated query rows only once", () => {
    const rows = Object.values(source.fundNames).map((name, i) => `${i + 1},${i + 101},${name},10`).concat(["6,106,Named Endowment,20", "7,107,Another Fund,30", "1,101,JU's Greatest Needs,10"]);
    const result = aggregate(rows.join("\n"), 8);
    expect(result).toMatchObject({ receivedCents: 10000, giftCount: 7, allocationCount: 7, rawRows: 8, duplicateRows: 1 });
    expect(result.groups.map(group => group.receivedCents)).toEqual([1000, 1000, 1000, 1000, 1000, 5000]);
    expect(result.groups.reduce((sum, group) => sum + group.receivedCents, 0)).toBe(result.receivedCents);
    expect(result.funds.reduce((sum, fund) => sum + fund.receivedCents, 0)).toBe(result.receivedCents);
    expect(result).not.toHaveProperty("gifts");
  });
  it("supports multiple allocations without repeating whole gift amounts or overall gift counts", () => {
    const result = aggregate("1,101,JU Parents Fund,25,201\n1,102,JU Scholarship Fund,75,202\n1,102,JU Scholarship Fund,75,202", 3, splitSource);
    expect(result).toMatchObject({ receivedCents: 10000, giftCount: 1, allocationCount: 2, duplicateRows: 1 });
    expect(result.groups.find(group => group.key === "parent").receivedCents).toBe(2500);
    expect(result.groups.find(group => group.key === "scholarship").receivedCents).toBe(7500);
  });
  it("distinguishes a completed empty query from missing or incomplete results", () => {
    expect(aggregate("", 0)).toMatchObject({ receivedCents: 0, giftCount: 0, funds: [] });
    expect(aggregate("", 0).groups).toHaveLength(6);
    expect(() => aggregate("", null)).toThrow("row count");
    expect(() => aggregate("1,101,Fund,10", 2)).toThrow("count");
    expect(() => aggregateBudgetCashCsv("Other,Amount\n1,10", source, 1)).toThrow("missing");
  });
  it("keeps precise cents, negative adjustments and zero gifts", () => {
    const result = aggregate("1,101,JU Parents Fund,10.05\n2,101,JU Parents Fund,(5.20)\n3,102,Fund,0", 3);
    expect(result).toMatchObject({ receivedCents: 485, giftCount: 3 });
  });
  it.each([
    "1,101,Fund,10\n1,102,Another Fund,10", "1,101,Fund,10\n1,101,Fund,20",
    "1,101,Fund,10\n2,101,Different Name,10", "1,101,,10", ",101,Fund,10", "1,Fund Code,Fund,10", "1,101,Fund,not-money",
  ])("rejects conflicting or incomplete records instead of publishing partial totals: %s", rows => expect(() => aggregate(rows, rows.split("\n").length)).toThrow());
  it("rejects a split tied to different gifts, conflicting split amounts, and unsafe totals", () => {
    expect(() => aggregate("1,101,Fund,10,201\n2,101,Fund,10,201", 2, splitSource)).toThrow("conflicting gift IDs");
    expect(() => aggregate("1,101,Fund,10,201\n1,101,Fund,20,201", 2, splitSource)).toThrow("conflicting");
    expect(() => aggregate("1,101,Fund,90071992547409\n2,101,Fund,90071992547409", 2)).toThrow("range");
  });
  it("does not truncate after the usual dashboard display limit", () => {
    const rows = Array.from({ length: 1500 }, (_, i) => `${i + 1},101,JU Parents Fund,10`).join("\n");
    expect(aggregate(rows, 1500)).toMatchObject({ receivedCents: 1500000, giftCount: 1500 });
  });
});
describe("Atomic budget cash refresh", () => {
  function fixture() {
    return { input: source, revision: "before", user: { id: 3 },
      db: vi.fn().mockResolvedValueOnce([{ payload: { revision: "before", source, snapshot: { receivedCents: 500 } } }]).mockResolvedValue([{ report_key: BUDGET_CASH_CACHE_KEY }]),
      transport: { metadata: vi.fn().mockResolvedValue(metadata(source)), execute: vi.fn().mockResolvedValue({ body: new TextEncoder().encode(csv("1,101,JU Parents Fund,100")), contentType: "text/csv", queryJobRowCount: 1 }) } };
  }
  it("publishes source and verified totals together in the isolated cash snapshot", async () => {
    const f = fixture(); const result = await refreshBudgetCash(f);
    expect(result.snapshot).toMatchObject({ receivedCents: 10000, giftCount: 1 });
    expect(result.source).toEqual(source);
    expect(f.transport.metadata).toHaveBeenCalledTimes(2);
    expect(f.db).toHaveBeenCalledTimes(2);
    expect(f.db.mock.calls.every(call => call.includes(BUDGET_CASH_CACHE_KEY))).toBe(true);
  });
  it("rejects stale refreshes before query execution", async () => {
    const f = fixture(); await expect(refreshBudgetCash({ ...f, revision: "old" })).rejects.toMatchObject({ status: 409 });
    expect(f.transport.execute).not.toHaveBeenCalled(); expect(f.db).toHaveBeenCalledTimes(1);
  });
  it("moves corrected Parents Fund matching out of Other without changing cash or gift totals", async () => {
    const rows = "1,101,JU Parents Fund,100\n2,102,Future. Rising. Scholarship Fund,50\n3,103,Named Scholarship,25";
    const legacy = { ...source, fundNames: { ...source.fundNames, parent: "JU Parent Fund", future_rising: "Future Rising Scholarship Fund" } };
    const before = aggregate(rows, 3, legacy);
    const f = fixture();
    f.db.mockReset().mockResolvedValueOnce([{ payload: { revision: "before", source: legacy, snapshot: before } }]).mockResolvedValue([{ report_key: BUDGET_CASH_CACHE_KEY }]);
    f.transport.execute.mockResolvedValue({ body: new TextEncoder().encode(csv(rows)), contentType: "text/csv", queryJobRowCount: 3 });
    const after = await refreshBudgetCash(f);
    expect(before.groups.find(group => group.key === "other").receivedCents).toBe(12500);
    expect(after.snapshot.groups.find(group => group.key === "parent").receivedCents).toBe(10000);
    expect(after.snapshot.groups.find(group => group.key === "future_rising").receivedCents).toBe(5000);
    expect(after.snapshot.groups.find(group => group.key === "other").receivedCents).toBe(2500);
    expect(after.snapshot.receivedCents).toBe(before.receivedCents);
    expect(after.snapshot.giftCount).toBe(before.giftCount);
    expect(after.source.fundNames).toEqual(defaultBudgetFundNames());
  });
  it("preserves totals when NXT fails, result counts differ or metadata changes", async () => {
    for (const failure of ["network", "count", "metadata"]) {
      const f = fixture();
      if (failure === "network") f.transport.execute.mockRejectedValue(new Error("network"));
      if (failure === "count") f.transport.execute.mockResolvedValue({ body: new TextEncoder().encode(csv("1,101,Fund,10")), contentType: "text/csv", queryJobRowCount: 2 });
      if (failure === "metadata") f.transport.metadata.mockResolvedValueOnce(metadata(source)).mockResolvedValueOnce({ ...metadata(source), name: "Changed" });
      await expect(refreshBudgetCash(f)).rejects.toThrow(); expect(f.db).toHaveBeenCalledTimes(1);
    }
  });
});

describe("Received Impact Fund payments", () => {
  const date = new Date("2026-12-14T12:00:00Z");
  function fixture() {
    let state;
    const db = vi.fn(async (strings, ...args) => {
      if (strings[0].includes("SELECT")) return state ? [{ payload: state }] : [];
      const payload = JSON.parse(args.find(v => typeof v === "string" && v.startsWith("{")));
      if (state && !args.includes(state.revision)) return [];
      state = payload; return [{ report_key: BUDGET_CASH_CACHE_KEY }];
    });
    const refresh = (value = 100, fund = "Future. Made. Impact Fund") => {
      const content = "System Record ID,Fund System Record ID,Fund Description,Gift Amount,Name,Gift Date,Gift Type\n" +
        [`5,105,${fund},${value},Fictional Donor,12/01/2026,Pledge Payment`, `5,105,${fund},${value},Fictional Donor,12/01/2026,Pledge Payment`,
          "6,105," + fund + ",75,Second Donor,12/02/2026,Cash", "7,106,JU Parents Fund,200,Private Other,12/03/2026,Cash",
          "8,105," + fund + ",-2,Refund,12/04/2026,Other"].join("\n");
      return refreshBudgetCash({ input: source, user: { id: 4 }, revision: state?.revision ?? null, db,
        transport: { metadata: async () => metadata(source), execute: async () => ({ body: new TextEncoder().encode(content), contentType: "text/csv", queryJobRowCount: 5 }) } });
    };
    const save = (changes = {}, operation = "allocate-impact", revision = state?.revision) =>
      saveImpactAllocation({ user: { id: 4, name: "Tester" }, db, now: date, operation, revision,
        input: { key: "5", reason: "Pledge allocation", ...(operation === "allocate-impact" && {
          revenueAmount: "60", campaignAmount: "25.25", excludedAmount: "14.75" }), ...changes } });
    return { refresh, save };
  }
  it("retains only deduplicated Impact Fund receipts, including pledge payments, and redacts donor details for viewers", async () => {
    const { refresh, save } = fixture();
    const first = await refresh(), updated = await save();
    expect(first.snapshot.impactGifts.map(row => row.key)).toEqual(["8", "6", "5"]);
    expect(first.snapshot.impactGifts[2]).toMatchObject({ donor: "Fictional Donor", type: "Pledge Payment", date: "2026-12-01", cents: 10000 });
    expect(JSON.stringify(first)).not.toContain("Private Other");
    expect(updated.snapshot.receivedCents).toBe(37300);
    expect(updated.snapshot.refreshedAt).toBe(first.snapshot.refreshedAt);
    expect(updated.impactHistory[0]).toMatchObject({ by: "Tester", userId: 4, operation: "allocate-impact" });
    const viewer = publicBudgetCashState(updated, false);
    expect(viewer.snapshot.impactPlan).toMatchObject({ campaignCents: 2525, revenueCents: 6000, excludedCents: 1475, manualCents: 10000 });
    expect(viewer.snapshot).not.toHaveProperty("impactGifts");
    expect(JSON.stringify(viewer)).not.toMatch(/Fictional Donor|Pledge allocation|Tester/);
  });
  it("preserves an unchanged split, rejects a stale edit and restores automatic allocation when the amount changes", async () => {
    const { refresh, save } = fixture();
    const first = await refresh(); await save();
    await expect(save({}, "allocate-impact", first.revision)).rejects.toMatchObject({ status: 409 });
    expect((await refresh()).snapshot.impactPlan.campaignCents).toBe(2525);
    const changed = await refresh(120);
    expect(changed.snapshot.impactPlan).toMatchObject({ manualCents: 0, reviewCount: 1 });
    expect(changed.snapshot.impactGifts[2].needsReview).toBe(true);
    expect((await save({}, "reset-impact")).snapshot.impactPlan.reviewCount).toBe(0);
    await expect(save()).rejects.toThrow("must add up");
    expect((await save({ revenueAmount: "80" })).snapshot.impactPlan.manualCents).toBe(12000);
    expect((await save({}, "reset-impact")).snapshot.impactPlan.manualCents).toBe(0);
    await save({ revenueAmount: "80" });
    expect((await refresh(120, "Renamed Other Fund")).snapshot.impactGifts).toEqual([]);
    expect((await refresh(120)).snapshot.impactPlan.manualCents).toBe(0);
  });
  it("does not accept other funds, refunds, unknown gifts, over-allocations, fabricated totals or invalid cents", async () => {
    const { refresh, save } = fixture(); await refresh();
    for (const changes of [{ key: "7" }, { key: "8" }, { key: "999" }, { campaignAmount: "100.01" }, { campaignAmount: "-1" },
      { campaignAmount: "1.001" }, { cents: 100000 }, { reason: "" }]) await expect(save(changes)).rejects.toMatchObject({ revenueSafe: true });
    for (const changes of [{ excludedAmount: "14.74" }, { revenueAmount: "60.01" }, { revenueAmount: "" }, { excludedAmount: "-1" }])
      await expect(save(changes)).rejects.toMatchObject({ revenueSafe: true });
    expect((await save({ campaignAmount: "0", revenueAmount: "0", excludedAmount: "100" })).snapshot.impactPlan.excludedCents).toBe(10000);
  });
  it("stores only the fund portion of a split gift, once, without requiring optional names or dates", () => {
    const rows = aggregate("1,101,JU Parents Fund,75,201\n1,102,Future. Made. Impact Fund,25,202\n1,102,Future. Made. Impact Fund,25,202", 3, splitSource);
    expect(rows.impactGifts).toEqual([expect.objectContaining({ key: "1:202", giftId: "1", splitId: "202", cents: 2500, donor: null })]);
  });
});
