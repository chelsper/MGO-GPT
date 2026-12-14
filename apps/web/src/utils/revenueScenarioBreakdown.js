import { salaryGoalDisplay } from "./revenueGoalDisplay";
import { REVENUE_GOAL_LABELS } from "./fyRevenueGoals";

export const REVENUE_SCENARIOS = ["conservative", "expected", "highEnd"];
export const SCENARIO_LABELS = { conservative: "Conservative", expected: "Expected", highEnd: "High-end" };
const sum = values => values.every(Number.isSafeInteger) && Number.isSafeInteger(Number(values.reduce((total, value) => total + BigInt(value), 0n)))
  ? Number(values.reduce((total, value) => total + BigInt(value), 0n)) : null;

export function revenueScenarioBreakdown(config, goal, expected) {
  const groups = [{ key: "unrestricted", label: REVENUE_GOAL_LABELS.unrestricted, targetCents: config.cents, scenarios: {} }];
  if (goal.salary) groups.push({ key: "salary", label: REVENUE_GOAL_LABELS.salary, targetCents: goal.salary.targetCents, scenarios: {} });
  for (const key of REVENUE_SCENARIOS) {
    const forecast = expected.scenarios?.[key] || expected;
    const counted = expected.countedScenarios?.[key] ?? (key === "expected" ? goal.totalCents : null);
    const valid = goal.activeFiscalYear;
    const transfer = forecast.campaignTransferCents === undefined ? 0 : forecast.campaignTransferCents;
    const projected = valid ? sum([forecast.opportunityExpectedCents, forecast.operatingSavingsExpectedCents, transfer,
      forecast.samePeriodCashCents === undefined ? 0 : forecast.samePeriodCashCents,
      forecast.samePeriodTaxCents === undefined ? 0 : forecast.samePeriodTaxCents]) : null;
    groups[0].scenarios[key] = { counted, pledged: valid ? forecast.expectedCents : null, projected,
      total: forecast.totalCents, remaining: forecast.remainingCents };
    if (goal.salary) {
      const salary = salaryGoalDisplay(goal, forecast);
      groups[1].scenarios[key] = { counted: salary.ready ? salary.counted : null,
        pledged: valid ? forecast.salaryExpectedCents : null,
        projected: valid ? sum([forecast.salarySavingsProjectedCents ?? forecast.salarySavingsExpectedCents, transfer === null ? null : -transfer,
          forecast.salarySamePeriodCents === undefined ? 0 : forecast.salarySamePeriodCents,
          forecast.salaryOpportunityCents === undefined ? 0 : forecast.salaryOpportunityCents]) : null,
        total: salary.projected, remaining: salary.projected === null ? null : Math.max(0, goal.salary.targetCents - salary.projected) };
    }
  }
  return groups;
}
