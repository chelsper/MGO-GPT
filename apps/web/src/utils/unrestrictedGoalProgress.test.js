import { describe, expect, it } from "vitest";
import { unrestrictedCountedSources, unrestrictedGoalProgress } from "./unrestrictedGoalProgress";
import { unrestrictedRevenueGoal } from "./unrestrictedRevenueGoal";

const goal = (cash = 3000, priorYear = 2000, savings = 1000, target = 10000) => ({
  activeFiscalYear: true, overflow: false, budgetCashCents: cash, unrestrictedReinvestmentCents: 0,
  fixedTotalCents: priorYear, operatingSavingsCents: savings,
  totalCents: cash + priorYear + savings,
  remainingCents: Math.max(0, target - cash - priorYear - savings),
});
describe("unrestricted goal progress display", () => {
  it("adds expected savings only to the bar, keeps exact source totals and bounds surplus", () => {
    const input = goal(), coverage = { totalCents: 7000, pledgedCents: 1000, remainingCents: 3000 };
    const before = structuredClone({ input, coverage });
    const view = unrestrictedGoalProgress(10000, input, coverage, 500);
    expect(view.percent).toBe(75); expect(view.amounts.slice(-2)).toEqual([{ key: "expectedSavings", cents: 500 }, { key: "remaining", cents: 2500 }]);
    expect(view.segments.at(-2)).toEqual({ key: "expectedSavings", width: 5 });
    expect(unrestrictedGoalProgress(10000, input, coverage, 10000).progress).toBe(100);
    expect({ input, coverage }).toEqual(before);
    for (const invalid of [null, -1, 0.5, Number.MAX_SAFE_INTEGER]) expect(unrestrictedGoalProgress(10000, input, coverage, invalid)).toBeNull();
  });
  it("splits the counted total by funding source without changing it", () => {
    const input = goal(), before = structuredClone(input);
    expect(unrestrictedGoalProgress(10000, input)).toEqual({ netOnly: false, percent: 60, progress: 60,
      amounts: [{ key: "cash", cents: 3000 }, { key: "priorYear", cents: 2000 }, { key: "otherCurrentYear", cents: 0 }, { key: "savings", cents: 1000 }, { key: "remaining", cents: 4000 }],
      segments: [{ key: "cash", width: 30 }, { key: "priorYear", width: 20 }, { key: "otherCurrentYear", width: 0 }, { key: "savings", width: 10 }, { key: "remaining", width: 40 }],
    });
    expect(input).toEqual(before);
  });
  it("keeps received, expected and unclassified prior-year funds together and excludes archived entries", () => {
    const period = { startsOn: "2026-07-01", endsOn: "2027-06-30" };
    const views = [undefined, "expected", "received"].map(status => {
      const config = { ...period, cents: 10000, fixedContributions: [
        { cents: 2000, status }, { cents: 1000, status: "received" },
        { cents: 9000, status: "received", archived: true },
      ] };
      const result = unrestrictedRevenueGoal(config, { receivedCents: 10000 }, { receivedCents: 2000 }, new Date("2026-12-08T12:00:00Z"));
      expect(result.totalCents).toBe(6000);
      return unrestrictedGoalProgress(10000, result);
    });
    expect(views[0]).toEqual(views[1]);
    expect(views[1]).toEqual(views[2]);
    expect(views[0].amounts).toEqual([{ key: "cash", cents: 3000 }, { key: "priorYear", cents: 3000 },
      { key: "otherCurrentYear", cents: 0 }, { key: "savings", cents: 0 }, { key: "remaining", cents: 4000 }]);
  });
  it("shows zero sources without implying missing data", () => {
    const view = unrestrictedGoalProgress(10000, goal(0, 0, 0));
    expect(view.progress).toBe(0);
    expect(view.segments.map(item => item.width)).toEqual([0, 0, 0, 0, 100]);
    expect(view.amounts.map(item => item.cents)).toEqual([0, 0, 0, 0, 10000]);
  });
  it.each([[10000, 0, 0], [12000, 2000, 1000], [6000, 8000, 3000]])("caps the bar, preserving uncapped source amounts (%s, %s, %s)", (cash, priorYear, savings) => {
    const view = unrestrictedGoalProgress(10000, goal(cash, priorYear, savings));
    expect(view.progress).toBe(100);
    expect(view.percent).toBe((cash + priorYear + savings) / 100);
    expect(view.amounts.map(item => item.cents)).toEqual([cash, priorYear, 0, savings, 0]);
    expect(view.segments.reduce((sum, item) => sum + item.width, 0)).toBe(100);
    expect(view.segments[0].width).toBe(Math.min(100, cash / 100));
    expect(view.segments[1].width).toBe(Math.min(priorYear / 100, 100 - view.segments[0].width));
  });
  it.each([[-500, 2000, 0, 15], [-500, 200, 0, 0]])("uses a neutral net bar for negative cash %s and prior-year funds %s", (cash, priorYear, savings, progress) => {
    const view = unrestrictedGoalProgress(10000, { ...goal(cash, priorYear, savings), receivedCents: 5000 });
    expect(view.netOnly).toBe(true); expect(view.progress).toBe(progress);
    expect(view.amounts[0].cents).toBe(cash);
    expect(view.segments).toEqual([{ key: "net", width: progress }, { key: "remaining", width: 100 - progress }]);
  });
  it.each([null, { ...goal(), activeFiscalYear: false }, { ...goal(), overflow: true }, { ...goal(), budgetCashCents: null },
    { ...goal(), unrestrictedReinvestmentCents: null }, { ...goal(), operatingSavingsCents: null },
    { ...goal(), totalCents: null }, { ...goal(), totalCents: 6001 }, { ...goal(), remainingCents: 3999 },
    { ...goal(), fixedTotalCents: -2000 }, { ...goal(), operatingSavingsCents: -1 },
    { ...goal(), budgetCashCents: Number.MAX_SAFE_INTEGER + 1 },
    { ...goal(), budgetCashCents: Number.MAX_SAFE_INTEGER, unrestrictedReinvestmentCents: 1 },
  ])("does not draw unavailable or inconsistent totals: %j", value => {
    expect(unrestrictedGoalProgress(10000, value)).toBeNull();
  });
  it.each([0, -1, 100.5, null, Infinity, Number.MAX_SAFE_INTEGER + 1])("rejects an invalid goal %s", target => {
    expect(unrestrictedGoalProgress(target, goal())).toBeNull();
  });
  it("keeps fractional percentages bounded while retaining exact cent amounts", () => {
    const view = unrestrictedGoalProgress(9999, goal(1, 2, 3, 9999));
    expect(view.segments.every(item => item.width >= 0 && item.width <= 100)).toBe(true);
    expect(view.segments.reduce((sum, item) => sum + item.width, 0)).toBeCloseTo(100, 10);
    expect(view.amounts.map(item => item.cents)).toEqual([1, 2, 0, 3, 9993]);
  });
  it("keeps unknown cash separate from known prior-year funds in the shared breakdown", () => {
    expect(unrestrictedCountedSources({ ...goal(), budgetCashCents: null })).toEqual([
      { key: "cash", cents: null }, { key: "priorYear", cents: 2000 }, { key: "otherCurrentYear", cents: 0 }, { key: "savings", cents: 1000 },
    ]);
  });
});
