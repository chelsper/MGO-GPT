import { expect, it } from "vitest";
import { revenueMonthlyOutlook } from "./revenueMonthlyOutlook";
import { revenueExportFixture, exportTime } from "../../test/fixtures/revenueExport.mjs";
function fixture() {
  const f = revenueExportFixture();
  f.data.goal.manual = { entries: structuredClone(f.data.goal.fixedContributions) };
  f.data.goal.manual.entries[1].expectedDate = "2027-01-15";
  f.data.savings.entries[1].date = "2027-01-20";
  f.pledgeData.snapshot.monthlyTotals = [{ month: "2027-01", countableCents: 30000000 }];
  return f;
}
const result = f => revenueMonthlyOutlook(f, exportTime);
it("groups the complete expected amounts without repeating received cash or realized savings", () => {
  const f = fixture(), saved = JSON.stringify(f), r = result(f);
  expect(r.pending).toEqual([]);
  expect(r.months.map(m => [m.key, m.cashCents, m.savingsCents])).toEqual([
    ["2026-12", 40000000, 0], ["2027-01", 50000000, 2000000], ["undated", 5000000, 0],
  ]);
  expect(JSON.stringify(f)).toBe(saved);
});
it("keeps undated, invalid and out-of-year dates separate rather than guessing a month", () => {
  const f = fixture();
  for (const date of [null, "", "2027-02-30", "2028-01-01", "2026-01-01"]) {
    f.data.goal.manual.entries[1].expectedDate = date;
    expect(result(f).months.find(m => m.key === "undated").cashCents).toBe(25000000);
  }
});
it("excludes archived and received entries, but keeps past expected months visible", () => {
  const f = fixture(); f.data.goal.manual.entries[1].expectedDate = "2026-11-01";
  expect(result(f).months.find(m => m.key === "2026-11").past).toBe(true);
  f.data.goal.manual.entries[1].archived = true; f.data.savings.entries[1].status = "realized";
  expect(result(f).months.some(m => m.key === "2026-11")).toBe(false);
  expect(result(f).months.every(m => m.savingsCents === 0)).toBe(true);
});
it("requires complete reconciled monthly pledge totals, independent of visible rows", () => {
  const f = fixture(); f.pledgeData.rows = [{ dueDate: "2027-06-01", countableCents: 1 }];
  expect(result(f).months.find(m => m.key === "2027-01").cashCents).toBe(50000000);
  delete f.pledgeData.snapshot.monthlyTotals;
  expect(result(f).pending).toHaveLength(2);
  expect(result(f).months.flatMap(m => m.lines).some(line => line.kind === "pledges")).toBe(false);
  f.pledgeData.snapshot.monthlyTotals = [{ month: "2027-01", countableCents: 1 }];
  expect(result(f).pending).toHaveLength(2);
});
it("does not count held opportunity entries beyond the verified forecast aggregate", () => {
  const f = fixture(); f.opportunityForecast.entries = [{ cents: 99999999, issue: "Held", countedCents: 0 }];
  expect(result(f).months.find(m => m.key === "undated").cashCents).toBe(5000000);
  f.opportunityForecast.pledgeRefreshedAt = "old";
  expect(result(f).pending).toEqual(["Opportunity forecasts need the current pledge check."]);
});
it("reconciles monthly tax rounding and preserves signed corrections", () => {
  const f = fixture();
  f.samePeriodData.tax.snapshot.days = [{ date: "2025-12-08", cents: 5 }, { date: "2026-01-01", cents: 5 }, { date: "2026-02-01", cents: -1 }];
  const amounts = result(f).months.flatMap(m => m.lines).filter(l => l.kind === "tax").map(l => l.cents);
  expect(amounts.reduce((a, b) => a + b, 0)).toBe(1);
});
it("moves the historical window daily without moving manual dates or running queries", () => {
  const f = fixture();
  const next = revenueMonthlyOutlook(f, new Date("2026-12-08T05:00:00Z"));
  expect(next.months.some(m => m.key === "2026-12")).toBe(false);
  expect(next.months.find(m => m.key === "2027-01").cashCents).toBe(50000000);
});
it("treats missing sources and status as partial, not a complete zero outlook", () => {
  const f = fixture(); f.data.goal.manual.entries[0].status = ""; f.data.savings = null; f.samePeriodData.cash.snapshot = null;
  expect(result(f).pending).toHaveLength(3);
  expect(revenueMonthlyOutlook(f, new Date("2027-07-01T15:00:00Z")).available).toBe(false);
});
