import { expect, it } from "vitest";
import { comparisonGiftType, samePeriodWindow, samePeriodEstimate, samePeriodEstimates, suggestSamePeriodColumns, validateSamePeriodSource, SAME_PERIOD_PRIOR } from "./fySamePeriod";
const date = new Date("2026-12-07T19:00:00Z");
const state = { snapshot: { period: SAME_PERIOD_PRIOR, coverageStartsOn: "2025-12-08", refreshedAt: date.toISOString(), days: [
  { date: "2025-12-07", cents: 999999 }, { date: "2025-12-08", cents: 10005 }, { date: "2025-12-09", cents: 20000 },
  { date: "2026-06-30", cents: 30000 }, { date: "2026-07-01", cents: 999999 },
] } };
const input = { queryId: "31162", queryName: "Tax", columns: { giftId: "System Record ID", amount: "Gift Amount", giftDate: "Gift Date", giftType: "Gift Type" }, projection: "set_aside", confirmed: true };
it("uses tomorrow last year, inclusive through June 30, and rolls at Eastern midnight", () => {
  expect(samePeriodWindow(date)).toMatchObject({ today: "2026-12-07", startsOn: "2025-12-08", endsOn: "2026-06-30", active: true });
  expect(samePeriodWindow(new Date("2026-12-08T04:59:59Z")).startsOn).toBe("2025-12-08");
  expect(samePeriodWindow(new Date("2026-12-08T05:00:00Z")).startsOn).toBe("2025-12-09");
  expect(samePeriodWindow(new Date("2027-03-15T03:59:59Z")).startsOn).toBe("2026-03-15");
  expect(samePeriodWindow(new Date("2027-03-15T04:00:00Z")).startsOn).toBe("2026-03-16");
});
it("sums the daily window, calculates 10% once, and advances without a new query", () => {
  expect(samePeriodEstimate("tax", state, date)).toMatchObject({ ready: true, receivedCents: 60005, cents: 6001 });
  expect(samePeriodEstimate("tax", state, new Date("2026-12-08T15:00:00Z"))).toMatchObject({ receivedCents: 50000, cents: 5000 });
});
it("distinguishes a verified zero, unavailable history, and year rollover", () => {
  expect(samePeriodEstimate("tax", null, date)).toMatchObject({ ready: false, cents: null });
  expect(samePeriodEstimate("tax", { snapshot: { ...state.snapshot, days: [] } }, date)).toMatchObject({ ready: true, cents: 0 });
  expect(samePeriodEstimate("tax", state, new Date("2026-12-06T15:00:00Z"))).toMatchObject({ ready: false });
  expect(samePeriodEstimate("tax", null, new Date("2027-06-30T15:00:00Z"))).toMatchObject({ ready: true, cents: 0 });
  expect(samePeriodEstimate("tax", state, new Date("2027-07-01T15:00:00Z"))).toMatchObject({ ready: false, cents: null });
});
it("requires reconciled fund totals and keeps cash refunds signed", () => {
  const cash = { snapshot: { ...state.snapshot, days: [{ date: "2025-12-08", cents: -5000, funds: [{ name: "Future. Made. Impact Fund", cents: -5000 }] }] } };
  expect(samePeriodEstimate("cash", cash, date)).toMatchObject({ ready: true, cents: -5000, impactCents: -5000 });
  cash.snapshot.days[0].cents = 0;
  expect(samePeriodEstimate("cash", cash, date).ready).toBe(false);
});
it("rejects duplicate saved days, overflow, wrong periods, and incomplete source pairs", () => {
  expect(samePeriodEstimate("tax", { snapshot: { ...state.snapshot, days: [state.snapshot.days[1], state.snapshot.days[1]] } }, date).ready).toBe(false);
  expect(samePeriodEstimate("tax", { snapshot: { ...state.snapshot, days: [{ date: "2025-12-08", cents: Number.MAX_SAFE_INTEGER }, { date: "2025-12-09", cents: 1 }] } }, date).ready).toBe(false);
  expect(samePeriodEstimate("tax", { snapshot: { ...state.snapshot, period: { startsOn: "2024-07-01" } } }, date).ready).toBe(false);
  expect(samePeriodEstimates({ tax: state }, date).ready).toBe(false);
});
it("suggests only unambiguous Gift Date fields and validates source semantics", () => {
  expect(suggestSamePeriodColumns("tax", ["System Record ID", "Gift Amount", "Gift Date", "Date Added"]).giftDate).toBe("Gift Date");
  expect(validateSamePeriodSource("tax", input)).toEqual(input);
  for (const bad of [{ queryId: "31074" }, { projection: "remaining" }, { confirmed: false }, { extra: 1 },
    { columns: { ...input.columns, giftDate: "Last Gift Date" } }, { columns: { ...input.columns, giftId: "Constituent System Record ID" } }]) {
    expect(() => validateSamePeriodSource("tax", { ...input, ...bad })).toThrow();
  }
});
it.each(["Pledge", "Pledge Payment", "Matching Gift Pledge Payment", "Pay-Stock/Property", "Matching Gift Pay-Other", "Planned Gift"])("excludes %s even if NXT query criteria retain it", type => {
  expect(comparisonGiftType(type)).toBe("excluded");
});
it("permits recurring receipts but holds blank or unknown gift types for review", () => {
  expect(comparisonGiftType("Recurring Gift Payment")).toBe("cash");
  expect(() => comparisonGiftType("")).toThrow(); expect(() => comparisonGiftType("Mystery")).toThrow();
});
