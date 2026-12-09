import { unrestrictedExpectedGoal } from "./fyBudgetPledges";
import { opportunityProjectionScenarios } from "./opportunityScenarios";
import { manualScenarioTotal } from "./manualRevenueContributions";
import { applyForecastOverlaps } from "./revenueForecastOverlaps";

const safe = value => Number.isSafeInteger(Number(value)) ? Number(value) : null;
export const conservativeComparisonCents = value => Number.isSafeInteger(value)
  ? Number((BigInt(Math.abs(value)) * 4n + 2n) / 5n) * (value < 0 ? -1 : 1) : null;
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
    const opportunityAmount = opportunities?.[`${key}TotalCents`] ?? projected.opportunityExpectedCents;
    const scenarioOpportunities = opportunities === undefined ? undefined : { ...opportunities, totalCents: opportunityAmount };
    const scenarioComparison = key === "conservative" && comparison ? { ...comparison,
      tax: { ...comparison.tax, cents: conservativeComparisonCents(comparison.tax?.cents) },
      cash: { ...comparison.cash, cents: conservativeComparisonCents(comparison.cash?.cents), impactCents: conservativeComparisonCents(comparison.cash?.impactCents) } } : comparison;
    const next = calculateProjectedRevenueGoal(config, { ...goal, totalCents: counted }, pledges, scenarioOpportunities, scenarioComparison);
    // Invalid or unavailable scenario inputs never silently become a zero forecast.
    scenarios[key] = opportunityCases[`${key}TotalCents`] === null ? { ...next, totalCents: null, remainingCents: null, aboveGoalCents: null } : next;
  }
  return { ...projected, conservativeTotalCents: scenarios.conservative.totalCents,
    highEndTotalCents: scenarios.highEnd.totalCents, scenarios, countedScenarios, overlap };
}

function calculateProjectedRevenueGoal(config, goal, pledges, opportunities, comparison) {
  const base = unrestrictedExpectedGoal(config, goal, pledges, opportunities);
  if (comparison === undefined) return base;
  const waiting = { ...base, totalCents: null, remainingCents: null, aboveGoalCents: null, salaryExpectedCents: null,
    salarySamePeriodCents: null, samePeriodCashCents: null, samePeriodTaxCents: null, samePeriodIncluded: false };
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
    salaryCash = allocated - automaticSalary;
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
    samePeriodCashCents, samePeriodTaxCents, samePeriodIncluded: true, totalCents, remainingCents, aboveGoalCents };
}
