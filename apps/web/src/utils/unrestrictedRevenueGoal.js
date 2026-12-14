import { projectionCents } from "./fyRevenueGoals";
import { getStandingsPeriods } from "./standingsPeriods";
import { manualContributionTotals, manualFundingSourceTotals } from "./manualRevenueContributions";
import { goalSavings } from "./manualRevenueSavings";

export function salaryCashAllocation(config, cashSnapshot, fundNames, reinvestmentSnapshot, savings) {
  if (!config.salaryGoal) return null;
  const rule = config.salaryGoal;
  const groups = Array.isArray(cashSnapshot?.groups) ? cashSnapshot.groups.filter(group => group?.key === rule.fundGroup) : [];
  const impact = groups.length === 1 ? groups[0].receivedCents : null;
  const reinvestment = rule.includeReinvestment
    ? Number.isSafeInteger(reinvestmentSnapshot?.receivedCents) ? projectionCents(reinvestmentSnapshot.receivedCents, "set_aside") : null
    : 0;
  const savedSavings = goalSavings(config, savings);
  const realized = savedSavings.available ? savedSavings.salary.realizedCents : null;
  const plan = cashSnapshot?.impactPlan;
  const fixed = plan?.manualCents ?? 0, campaign = plan?.campaignCents ?? 0, excluded = plan?.excludedCents ?? 0;
  const automatic = Number.isSafeInteger(impact) ? impact - fixed : null;
  const ready = (!plan || (cashSnapshot.impactPeriod === config.startsOn && rule.fundGroup === "impact" &&
    [plan.manualCents, plan.revenueCents, plan.campaignCents, plan.excludedCents].every(value => Number.isSafeInteger(value) && value >= 0) &&
    campaign + plan.revenueCents + excluded === fixed && Number.isSafeInteger(automatic))) &&
    savedSavings.available && Number.isSafeInteger(rule.cents) && rule.cents > 0 &&
    Number.isSafeInteger(cashSnapshot?.receivedCents) && Number.isSafeInteger(impact) && Number.isSafeInteger(reinvestment);
  // Apply the cap to report totals, never to the saved split or the excluded portion.
  // A credit keeps its sign. Savings released to P&L are not cash receipts.
  const savingsCents = ready ? Math.min(realized, rule.cents - Math.min(0, reinvestment)) : null;
  const reinvestmentCents = ready ? Math.min(reinvestment, rule.cents - savingsCents) : null;
  const impactAllocatedCents = ready ? Math.min(campaign + Math.max(0, automatic),
    Math.max(0, rule.cents - savingsCents - reinvestmentCents)) : null;
  const allocatedCents = ready ? impactAllocatedCents + reinvestmentCents : null;
  const counted = ready ? BigInt(allocatedCents) + BigInt(savingsCents) : null;
  const gross = ready ? BigInt(realized) + BigInt(reinvestment) + BigInt(campaign) : null;
  const countedCents = counted !== null && Number.isSafeInteger(Number(gross)) && Number.isSafeInteger(Number(counted)) ? Number(counted) : null;
  const budgetCash = ready ? cashSnapshot.receivedCents - impactAllocatedCents - excluded : null;
  return { targetCents: rule.cents, fundName: fundNames?.[rule.fundGroup] || rule.fundName,
    receivedCents: ready ? impact : null, allocatedCents, impactAllocatedCents, reinvestmentCents, countedCents, savingsCents,
    savingsToRevenueCents: ready ? realized - savingsCents : null,
    manualImpactToRevenueCents: ready ? Math.max(0, campaign - impactAllocatedCents) : null,
    expectedSavingsCents: savedSavings.available ? savedSavings.salary.expectedCents : null,
    remainingCents: countedCents !== null ? Math.max(0, rule.cents - countedCents) : null,
    aboveGoalCents: countedCents !== null ? Math.max(0, countedCents - rule.cents) : null,
    overflow: ready && countedCents === null,
    impactExcludedCents: ready ? excluded : null,
    excessCents: ready ? Math.max(0, impact - impactAllocatedCents - excluded) : null,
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
  const unrestrictedReinvestmentCents = reinvestmentCents === null || (salary && salary.reinvestmentCents === null)
    ? null : reinvestmentCents - (salary?.reinvestmentCents ?? 0);
  const budgetCashCents = salary ? salary.budgetCashCents : Number.isSafeInteger(cash) ? cash : null;
  const missing = [!savedSavings.available && "savings", reinvestmentCents === null && "gift re-investment", budgetCashCents === null &&
    (Number.isSafeInteger(cash) && salary ? "Impact Fund allocation" : "budget-relieving cash")].filter(Boolean);
  let totalCents = null, receivedCents = null, remainingCents = null, aboveGoalCents = null, percent = null, overflow = manual.overflow || Boolean(salary?.overflow);
  if (activeFiscalYear && !missing.length && !overflow) {
    const total = BigInt(fixedTotalCents) + BigInt(unrestrictedReinvestmentCents) + BigInt(budgetCashCents) +
      BigInt(operatingSavingsCents) + BigInt(salary?.savingsToRevenueCents ?? 0);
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
