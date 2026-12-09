import { projectionCents } from "./fyRevenueGoals";
import { getStandingsPeriods } from "./standingsPeriods";
import { manualContributionTotals, manualFundingSourceTotals } from "./manualRevenueContributions";
import { goalSavings } from "./manualRevenueSavings";

export function salaryCashAllocation(config, cashSnapshot, fundNames, reinvestmentSnapshot, savings) {
  if (!config.salaryGoal) return null;
  const rule = config.salaryGoal;
  const groups = Array.isArray(cashSnapshot?.groups) ? cashSnapshot.groups.filter(group => group?.key === rule.fundGroup) : [];
  const impact = groups.length === 1 ? groups[0].receivedCents : null;
  const reinvestmentCents = rule.includeReinvestment
    ? Number.isSafeInteger(reinvestmentSnapshot?.receivedCents) ? projectionCents(reinvestmentSnapshot.receivedCents, "set_aside") : null
    : 0;
  const savedSavings = goalSavings(config, savings);
  const savingsCents = savedSavings.available ? savedSavings.salary.realizedCents : null;
  const ready = savedSavings.available && Number.isSafeInteger(rule.cents) && rule.cents > 0 &&
    Number.isSafeInteger(cashSnapshot?.receivedCents) && Number.isSafeInteger(impact) && Number.isSafeInteger(reinvestmentCents);
  // Only realized savings release Impact cash. Expected savings affect projections only.
  const impactAllocatedCents = ready ? Math.min(Math.max(0, rule.cents - savingsCents - reinvestmentCents), Math.max(0, impact)) : null;
  const allocatedCents = ready ? impactAllocatedCents + reinvestmentCents : null;
  const counted = ready ? BigInt(allocatedCents) + BigInt(savingsCents) : null;
  const countedCents = counted !== null && Number.isSafeInteger(Number(counted)) ? Number(counted) : null;
  const budgetCash = ready ? cashSnapshot.receivedCents - impactAllocatedCents : null;
  return { targetCents: rule.cents, fundName: fundNames?.[rule.fundGroup] || rule.fundName,
    receivedCents: ready ? impact : null, allocatedCents, impactAllocatedCents, reinvestmentCents, countedCents, savingsCents,
    expectedSavingsCents: savedSavings.available ? savedSavings.salary.expectedCents : null,
    remainingCents: countedCents !== null ? Math.max(0, rule.cents - countedCents) : null,
    aboveGoalCents: countedCents !== null ? Math.max(0, countedCents - rule.cents) : null,
    overflow: ready && countedCents === null,
    excessCents: ready ? Math.max(0, impact - impactAllocatedCents) : null,
    budgetCashCents: Number.isSafeInteger(budgetCash) ? budgetCash : null };
}

export function unrestrictedRevenueGoal(config, reinvestmentSnapshot, cashSnapshot, now = new Date(), fundNames, savings) {
  const period = getStandingsPeriods(now).fiscalYear;
  const activeFiscalYear = period.startsOn === config.startsOn && period.endsOn === config.endsOn;
  const manual = manualContributionTotals(config.fixedContributions);
  const fixedTotalCents = manual.totalCents;
  const eligible = reinvestmentSnapshot?.receivedCents;
  const cash = cashSnapshot?.receivedCents;
  // Always take the 10% set-aside, even if the detail panel displays the optional 90% remainder.
  const reinvestmentCents = Number.isSafeInteger(eligible) ? projectionCents(eligible, "set_aside") : null;
  const savedSavings = goalSavings(config, savings);
  const operatingSavingsCents = savedSavings.available ? savedSavings.operating.realizedCents : null;
  const salary = salaryCashAllocation(config, cashSnapshot, fundNames, reinvestmentSnapshot, savings);
  const unrestrictedReinvestmentCents = reinvestmentCents === null ? null : config.salaryGoal?.includeReinvestment ? 0 : reinvestmentCents;
  const budgetCashCents = salary ? salary.budgetCashCents : Number.isSafeInteger(cash) ? cash : null;
  const missing = [!savedSavings.available && "savings", reinvestmentCents === null && "gift re-investment", budgetCashCents === null &&
    (Number.isSafeInteger(cash) && salary ? "Impact Fund allocation" : "budget-relieving cash")].filter(Boolean);
  let totalCents = null, receivedCents = null, remainingCents = null, aboveGoalCents = null, percent = null, overflow = manual.overflow || Boolean(salary?.overflow);
  if (activeFiscalYear && !missing.length && !overflow) {
    const total = BigInt(fixedTotalCents) + BigInt(unrestrictedReinvestmentCents) + BigInt(budgetCashCents) + BigInt(operatingSavingsCents);
    const received = BigInt(manual.receivedCents) + BigInt(unrestrictedReinvestmentCents) + BigInt(budgetCashCents);
    const remaining = BigInt(config.cents) - total;
    overflow = !Number.isSafeInteger(Number(total)) || !Number.isSafeInteger(Number(remaining)) || !Number.isSafeInteger(Number(received));
    if (!overflow) {
      totalCents = Number(total);
      receivedCents = Number(received);
      remainingCents = Number(remaining > 0n ? remaining : 0n);
      aboveGoalCents = Number(remaining < 0n ? -remaining : 0n);
      percent = totalCents / config.cents * 100;
    }
  }
  return { activeFiscalYear, fixedTotalCents, manual, manualSources: manualFundingSourceTotals(config.fixedContributions), receivedCents, reinvestmentCents, unrestrictedReinvestmentCents, budgetCashCents, salary,
    savings: savedSavings, operatingSavingsCents, missing, overflow, totalCents, remainingCents, aboveGoalCents, percent };
}
