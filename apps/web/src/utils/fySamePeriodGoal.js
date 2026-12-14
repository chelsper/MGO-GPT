import { unrestrictedExpectedGoal } from "./fyBudgetPledges";
import { opportunityProjectionScenarios } from "./opportunityScenarios";
import { manualScenarioTotal } from "./manualRevenueContributions";
import { applyForecastOverlaps } from "./revenueForecastOverlaps";
import { comparisonForScenario, scaleComparisonCents } from "./comparisonPercentages";
import { pledgeScenarioSnapshot } from "./pledgePlanning";

const safe = value => Number.isSafeInteger(Number(value)) ? Number(value) : null;
export const conservativeComparisonCents = value => scaleComparisonCents(value, 8000);
export function projectedRevenueGoal(config, goal, pledges, opportunities, comparison) {
  const overlap = applyForecastOverlaps(config, comparison, opportunities);
  comparison = overlap.comparison;
  const projected = calculateProjectedRevenueGoal(config, goal, pledges, opportunities, comparison);
  const opportunityCases = opportunityProjectionScenarios(projected, opportunities);
  const expectedManual = manualScenarioTotal(config.fixedContributions);
  const countedScenarios = { expected: goal.totalCents };
  const scenarios = { expected: projected };
  for (const key of ["conservative", "highEnd"]) {
    const manual = manualScenarioTotal(config.fixedContributions, key);
    const counted = Number.isSafeInteger(goal.totalCents) && manual !== null && expectedManual !== null
      ? safe(BigInt(goal.totalCents) - BigInt(expectedManual) + BigInt(manual)) : null;
    countedScenarios[key] = counted;
    const scenarioComparison = comparisonForScenario(comparison, config, key);
    const next = calculateProjectedRevenueGoal(config, { ...goal, totalCents: counted }, pledgeScenarioSnapshot(pledges, key), opportunities, scenarioComparison, key);
    // Invalid or unavailable scenario inputs never silently become a zero forecast.
    scenarios[key] = opportunityCases[`${key}TotalCents`] === null ? { ...next, totalCents: null, remainingCents: null, aboveGoalCents: null, salaryOpportunityCents: null } : next;
  }
  return { ...projected, conservativeTotalCents: scenarios.conservative.totalCents,
    highEndTotalCents: scenarios.highEnd.totalCents, scenarios, countedScenarios, overlap };
}

function calculateProjectedRevenueGoal(config, goal, pledges, opportunities, comparison, scenario) {
  const base = unrestrictedExpectedGoal(config, goal, pledges, opportunities, scenario);
  if (comparison === undefined) return base;
  const waiting = { ...base, totalCents: null, remainingCents: null, aboveGoalCents: null, salaryExpectedCents: null,
    salarySamePeriodCents: null, salarySamePeriodReinvestmentCents: null, salarySamePeriodImpactCents: null,
    samePeriodCashCents: null, samePeriodTaxCents: null, samePeriodIncluded: false };
  if (!comparison.ready || comparison.period?.startsOn !== config.startsOn || comparison.period?.endsOn !== config.endsOn ||
      ![comparison.tax.cents, comparison.cash.cents, comparison.cash.impactCents].every(Number.isSafeInteger)) return waiting;
  const tax = comparison.tax.cents, cash = comparison.cash.cents;
  let salaryExpectedCents = base.salaryExpectedCents, salarySavingsExpectedCents = base.salarySavingsExpectedCents;
  let salaryTax = 0, salaryCash = 0, expectedCents = base.expectedCents;
  if (config.salaryGoal) {
    const salary = goal.salary;
    if (base.salaryExpectedCents === null || !Number.isSafeInteger(salary?.remainingCents)) return waiting;
    salaryTax = config.salaryGoal.includeReinvestment ? tax : 0;
    const manualSalary = base.allocation.manualSalaryCents;
    const remaining = safe(BigInt(salary.targetCents) - BigInt(salary.countedCents ?? salary.allocatedCents) - BigInt(salaryTax) - BigInt(manualSalary));
    if (remaining === null) return waiting;
    salarySavingsExpectedCents = Math.min(Math.max(0, remaining), salary.expectedSavingsCents || 0);
    const need = Math.max(0, remaining - salarySavingsExpectedCents);
    const pledgeImpact = BigInt(base.allocation.automaticImpactCents);
    const available = safe(pledgeImpact + BigInt(comparison.cash.impactCents) + BigInt(Math.min(0, salary.receivedCents)));
    if (available === null) return waiting;
    const allocated = Math.min(need, Math.max(0, available));
    // Expected installments fill the remaining need first; only then use the
    // historical cash estimate. Received allocations never move on a forecast.
    const automaticSalary = Math.min(allocated, Math.max(0, Number(pledgeImpact)));
    salaryExpectedCents = manualSalary + automaticSalary;
    // Explicit opportunity splits affect forecasts only. They can displace
    // estimated Impact cash, not actual cash or the allocation of pledges.
    salaryCash = Math.min(allocated - automaticSalary, Math.max(0, need - automaticSalary - (base.salaryOpportunityCents ?? 0)));
    expectedCents = base.countableCents - salaryExpectedCents;
  }
  const samePeriodCashCents = safe(BigInt(cash) - BigInt(salaryCash));
  const samePeriodTaxCents = safe(BigInt(tax) - BigInt(salaryTax));
  const salarySamePeriodCents = safe(BigInt(salaryTax) + BigInt(salaryCash));
  if ([samePeriodCashCents, samePeriodTaxCents, salarySamePeriodCents].some(value => value === null)) return waiting;
  let totalCents = null, remainingCents = null, aboveGoalCents = null;
  if (base.totalCents !== null && expectedCents !== null) {
    const total = BigInt(goal.totalCents) + BigInt(expectedCents) + BigInt(base.operatingSavingsExpectedCents) +
      BigInt(base.opportunityExpectedCents) + BigInt(samePeriodCashCents) + BigInt(samePeriodTaxCents);
    const remaining = BigInt(config.cents) - total;
    if (safe(total) !== null && safe(remaining) !== null) {
      totalCents = Number(total); remainingCents = Number(remaining > 0n ? remaining : 0n); aboveGoalCents = Number(remaining < 0n ? -remaining : 0n);
    }
  }
  return { ...base, expectedCents, salaryExpectedCents, salarySavingsExpectedCents, salarySamePeriodCents,
    salarySamePeriodReinvestmentCents: salaryTax, salarySamePeriodImpactCents: salaryCash,
    samePeriodCashCents, samePeriodTaxCents, samePeriodIncluded: true, totalCents, remainingCents, aboveGoalCents };
}
