import { expect, it } from "vitest";
import { manualSavingsTotals, goalSavings } from "./manualRevenueSavings";
import { unrestrictedRevenueGoal } from "./unrestrictedRevenueGoal";
import { unrestrictedExpectedGoal } from "./fyBudgetPledges";
import { unrestrictedGoalProgress } from "./unrestrictedGoalProgress";

const config = { startsOn: "2026-07-01", endsOn: "2027-06-30", cents: 650000000, fixedContributions: [],
  salaryGoal: { cents: 85000000, fundGroup: "impact", fundName: "Impact", includeReinvestment: true } };
const now = new Date("2026-12-02T15:00:00Z");
const entry = (category, status, cents) => ({ category, status, cents });
const savings = entries => ({ period: config, entries });
const goal = (entries, impact = 80000000) => unrestrictedRevenueGoal(config, { receivedCents: 100000000 },
  { receivedCents: impact + 20000000, groups: [{ key: "impact", receivedCents: impact }] }, now, undefined, savings(entries));
const pledges = (impact = 50000000) => ({ period: config, outstandingCents: impact + 10000000,
  fundTotals: [{ fundName: "Impact", countableCents: impact }, { fundName: "Other", countableCents: 10000000 }] });
it("totals operating and salary savings separately and excludes archived entries", () => {
  expect(manualSavingsTotals([entry("operating", "realized", 101), entry("operating", "expected", 202), entry("salary", "realized", 303),
    { ...entry("salary", "expected", 404), archived: true }])).toEqual({ operating: { realizedCents: 101, expectedCents: 202, totalCents: 303 },
    salary: { realizedCents: 303, expectedCents: 0, totalCents: 303 } });
});
it.each([entry("other", "realized", 1), entry("salary", "received", 1), entry("salary", "expected", -1), entry("salary", "expected", 1.01),
  entry("salary", "expected", "100"), entry("__proto__", "expected", 1)])("rejects invalid active savings %j", invalid => {
  expect(() => manualSavingsTotals([invalid])).toThrow();
});
it("guards overflow across categories, not only within each subtotal", () => {
  expect(() => manualSavingsTotals([entry("salary", "realized", Number.MAX_SAFE_INTEGER), entry("operating", "expected", 1)])).toThrow();
});
it("counts realized operating savings without calling them cash and reconciles the progress bar", () => {
  const original = goal([]), result = goal([entry("operating", "realized", 1000000)]);
  expect(result.totalCents).toBe(original.totalCents + 1000000);
  expect(result.receivedCents).toBe(original.receivedCents);
  expect(result.salary).toEqual(original.salary);
  expect(unrestrictedGoalProgress(config.cents, result).amounts).toContainEqual({ key: "savings", cents: 1000000 });
});
it("counts realized salary savings once and releases only the freed Impact cash", () => {
  const original = goal([]), result = goal([entry("salary", "realized", 20000000)]);
  expect(result.salary).toMatchObject({ savingsCents: 20000000, allocatedCents: 65000000, countedCents: 85000000, impactAllocatedCents: 55000000, remainingCents: 0 });
  expect(result.totalCents).toBe(original.totalCents + 20000000);
  expect(result.salary.allocatedCents + result.budgetCashCents).toBe(original.salary.allocatedCents + original.budgetCashCents);
  expect(result.operatingSavingsCents).toBe(0);
});
it("keeps expected savings out of both current totals, but includes them in the corresponding projections", () => {
  const original = goal([], 30000000), result = goal([entry("salary", "expected", 20000000), entry("operating", "expected", 5000000)], 30000000);
  expect(result.totalCents).toBe(original.totalCents);
  expect(result.salary.allocatedCents).toBe(original.salary.allocatedCents);
  expect(result.salary.remainingCents).toBe(original.salary.remainingCents);
  const projected = unrestrictedExpectedGoal(config, result, pledges());
  expect(projected).toMatchObject({ salarySavingsExpectedCents: 20000000, salaryExpectedCents: 25000000,
    expectedCents: 35000000, operatingSavingsExpectedCents: 5000000, totalCents: 60000000 });
  expect(projected.expectedCents + projected.salaryExpectedCents).toBe(60000000);
});
it("does not double-count expected savings when reclassified as realized", () => {
  const planned = [entry("operating", "expected", 5000000), entry("salary", "expected", 20000000)];
  const actual = planned.map(item => ({ ...item, status: "realized" }));
  const before = goal(planned, 30000000), after = goal(actual, 30000000);
  expect(unrestrictedExpectedGoal(config, before, pledges()).totalCents).toBe(unrestrictedExpectedGoal(config, after, pledges()).totalCents);
  expect(after.totalCents).toBe(before.totalCents + 5000000);
});
it("releases existing Impact cash only after expected salary savings become realized", () => {
  const planned = [entry("salary", "expected", 20000000)];
  const before = goal(planned, 60000000), after = goal(planned.map(item => ({ ...item, status: "realized" })), 60000000);
  expect(before.salary.impactAllocatedCents).toBe(60000000);
  expect(unrestrictedExpectedGoal(config, before, pledges()).salarySavingsExpectedCents).toBe(15000000);
  expect(after.salary.impactAllocatedCents).toBe(55000000);
  expect(after.totalCents).toBe(before.totalCents + 5000000);
  expect(unrestrictedExpectedGoal(config, after, pledges()).totalCents).toBe(unrestrictedExpectedGoal(config, before, pledges()).totalCents);
});
it("moves excess realized savings to P&L without reporting them as cash", () => {
  const result = goal([entry("salary", "realized", 90000000), entry("salary", "expected", 1000000)]);
  expect(result.salary).toMatchObject({ impactAllocatedCents: 0, countedCents: 85000000, savingsToRevenueCents: 5000000, aboveGoalCents: 0, remainingCents: 0 });
  expect(result.totalCents).toBe(115000000);
  expect(result.receivedCents).toBe(110000000);
  expect(unrestrictedGoalProgress(config.cents, result).amounts).toContainEqual({ key: "campaignSavings", cents: 5000000 });
  expect(unrestrictedExpectedGoal(config, result, pledges()).salarySavingsExpectedCents).toBe(0);
});
it("moves unused forecast savings to P&L projections only", () => {
  const result = goal([entry("salary", "expected", 100000000)], 30000000);
  expect(unrestrictedExpectedGoal(config, result, pledges())).toMatchObject({ salarySavingsExpectedCents: 45000000, campaignTransferCents: 55000000, salaryExpectedCents: 0, expectedCents: 60000000 });
  expect(result.totalCents).toBe(20000000);
});
it.each([null, { period: { startsOn: "2025-07-01" }, entries: [] }, savings([entry("salary", "received", 100)])])("does not silently treat unavailable or wrong-period savings as zero: %j", value => {
  expect(goalSavings(config, value).available).toBe(false);
  const result = unrestrictedRevenueGoal(config, { receivedCents: 0 }, { receivedCents: 100, groups: [{ key: "impact", receivedCents: 0 }] }, now, undefined, value);
  expect(result.totalCents).toBeNull(); expect(result.missing).toContain("savings");
  expect(unrestrictedExpectedGoal(config, result, pledges()).totalCents).toBeNull();
});
it("holds combined salary overflow and keeps projection unavailable", () => {
  const result = unrestrictedRevenueGoal(config, { receivedCents: 10000 },
    { receivedCents: 0, groups: [{ key: "impact", receivedCents: 0 }] }, now, undefined,
    savings([entry("salary", "realized", Number.MAX_SAFE_INTEGER)]));
  expect(result.overflow).toBe(true); expect(result.totalCents).toBeNull(); expect(result.salary.countedCents).toBeNull();
});
it("archiving a saving restores the previous allocation", () => {
  expect(goal([{ ...entry("salary", "realized", 20000000), archived: true }])).toEqual(goal([]));
});
