export const UNRESTRICTED_PROGRESS_LABELS = {
  campaignSavings: "Salary savings above the Campaign goal",
  cash: "This-Year Cash Received", priorYear: "Prior-Year Funds", otherCurrentYear: "Other Current-Year Revenue", savings: "Operating Savings", pledged: "Pledged", expectedSavings: "Expected Operating Savings", remaining: "Remaining",
};

// Classify by funding source, not the receipt status of a prior-year entry.
export function unrestrictedCountedSources(goal) {
  const cash = [goal?.budgetCashCents, goal?.unrestrictedReinvestmentCents];
  const cashTotal = cash.every(Number.isSafeInteger) ? Number(cash.reduce((sum, cents) => sum + BigInt(cents), 0n)) : null;
  const current = cents => goal?.activeFiscalYear && !goal.overflow && Number.isSafeInteger(cents) ? cents : null;
  return [
    { key: "cash", cents: current(cashTotal) },
    { key: "priorYear", cents: current(goal?.manualSources ? goal.manualSources.prior_year : goal?.fixedTotalCents) },
    { key: "otherCurrentYear", cents: current(goal?.manualSources ? goal.manualSources.other_current_year : 0) },
    { key: "savings", cents: current(goal?.operatingSavingsCents) },
    ...(goal?.salary?.savingsToRevenueCents > 0 ? [{ key: "campaignSavings", cents: current(goal.salary.savingsToRevenueCents) }] : []),
  ];
}

export function unrestrictedGoalProgress(targetCents, goal, coverage, expectedSavingsCents = 0) {
  const parts = unrestrictedCountedSources(goal);
  if (!goal?.activeFiscalYear || goal.overflow || !Number.isSafeInteger(targetCents) || targetCents <= 0
    || !Number.isSafeInteger(goal.totalCents) || !Number.isSafeInteger(goal.remainingCents) || goal.remainingCents < 0
    || parts.some(part => !Number.isSafeInteger(part.cents))
    || parts.slice(1).some(part => part.cents < 0)) return null;
  const total = BigInt(goal.totalCents), target = BigInt(targetCents);
  if (parts.reduce((sum, part) => sum + BigInt(part.cents), 0n) !== total
    || BigInt(goal.remainingCents) !== (total < target ? target - total : 0n)) return null;

  if (coverage !== undefined && (!coverage || !Number.isSafeInteger(coverage.pledgedCents)
    || coverage.pledgedCents < 0 || !Number.isSafeInteger(coverage.totalCents)
    || !Number.isSafeInteger(coverage.remainingCents)
    || BigInt(coverage.totalCents) !== total + BigInt(coverage.pledgedCents)
    || coverage.remainingCents !== Math.max(0, targetCents - coverage.totalCents))) return null;
  if (!Number.isSafeInteger(expectedSavingsCents) || expectedSavingsCents < 0) return null;
  const combined = Number(BigInt(coverage?.totalCents ?? goal.totalCents) + BigInt(expectedSavingsCents));
  if (!Number.isSafeInteger(combined) || !Number.isSafeInteger(targetCents - combined)) return null;
  const netOnly = parts[0].cents < 0;
  const amounts = [...parts, ...(coverage ? [{ key: "pledged", cents: coverage.pledgedCents }] : []),
    ...(expectedSavingsCents > 0 ? [{ key: "expectedSavings", cents: expectedSavingsCents }] : []),
    { key: "remaining", cents: Math.max(0, targetCents - combined) }];
  let available = targetCents;
  // This-year cash fills the goal first. Keep uncapped amounts in the legend.
  // A negative cash balance cannot be represented by additive color segments.
  const drawable = netOnly ? [{ key: "net", cents: combined }, amounts.at(-1)] : amounts;
  const segments = drawable.map(part => {
    const visibleCents = Math.min(available, Math.max(0, part.cents));
    available -= visibleCents;
    return { key: part.key, width: visibleCents / targetCents * 100 };
  });
  return { amounts, segments, netOnly, percent: combined / targetCents * 100,
    progress: Math.min(100, Math.max(0, combined / targetCents * 100)) };
}
