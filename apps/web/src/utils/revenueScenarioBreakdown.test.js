import { expect, it } from "vitest";
import { revenueExportFixture, exportTime } from "../../test/fixtures/revenueExport.mjs";
import { unrestrictedRevenueGoal } from "./unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "./fySamePeriodGoal";
import { samePeriodEstimates } from "./fySamePeriod";
import { revenueScenarioBreakdown, REVENUE_SCENARIOS } from "./revenueScenarioBreakdown";
function breakdown(input) {
  const config = input.data.goal;
  const goal = unrestrictedRevenueGoal(config, input.data.snapshot, input.cashData?.snapshot, exportTime, input.cashData?.source?.fundNames, input.data.savings);
  const expected = projectedRevenueGoal(config, goal, input.pledgeData?.snapshot, input.opportunityForecast, samePeriodEstimates(input.samePeriodData, exportTime, config.salaryGoal.fundName));
  return revenueScenarioBreakdown(config, goal, expected);
}
it("reconciles all categories to each scenario without counting any allocation twice", () => {
  for (const group of breakdown(revenueExportFixture())) for (const key of REVENUE_SCENARIOS) {
    const row = group.scenarios[key]; expect(row.counted + row.pledged + row.projected).toBe(row.total);
    expect(row.remaining).toBe(Math.max(0, group.targetCents - row.total));
  }
});
it("uses revised goals and explicit zero conservative manual funds", () => {
  const input = revenueExportFixture(); input.data.goal.cents = 700000000;
  input.data.goal.fixedContributions[0].conservativeCents = 0;
  const groups = breakdown(input); expect(groups[0].targetCents).toBe(700000000);
  expect(groups[0].scenarios.conservative.counted).toBe(71000000);
  expect(groups[0].scenarios.expected.counted).toBe(81000000);
});
it("keeps missing cash and year-end totals unknown instead of reporting zero", () => {
  const input = revenueExportFixture(); input.cashData = null;
  for (const group of breakdown(input)) for (const key of REVENUE_SCENARIOS) expect(group.scenarios[key].total).toBeNull();
});
