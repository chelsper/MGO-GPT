export function unrestrictedGoalProgress(targetCents, goal) {
  const parts = [
    { key: "received", cents: goal?.receivedCents },
    ...(goal?.operatingSavingsCents ? [{ key: "savings", cents: goal.operatingSavingsCents }] : []),
    { key: "expected", cents: goal?.manual?.expectedCents },
    { key: "unclassified", cents: goal?.manual?.unclassifiedCents },
  ];
  if (!goal?.activeFiscalYear || goal.overflow || !Number.isSafeInteger(targetCents) || targetCents <= 0
    || !Number.isSafeInteger(goal.totalCents) || !Number.isSafeInteger(goal.remainingCents) || goal.remainingCents < 0
    || parts.some(part => !Number.isSafeInteger(part.cents))
    || parts.slice(1).some(part => part.cents < 0)) return null;
  const total = BigInt(goal.totalCents), target = BigInt(targetCents);
  if (parts.reduce((sum, part) => sum + BigInt(part.cents), 0n) !== total
    || BigInt(goal.remainingCents) !== (total < target ? target - total : 0n)) return null;

  const netOnly = goal.receivedCents < 0;
  const amounts = [...parts, { key: "remaining", cents: goal.remainingCents }];
  let available = targetCents;
  // Received cash fills the goal first. Keep uncapped amounts in the legend.
  // A negative received balance cannot be represented by additive color segments.
  const drawable = netOnly ? [{ key: "net", cents: goal.totalCents }, amounts.at(-1)] : amounts;
  const segments = drawable.map(part => {
    const visibleCents = Math.min(available, Math.max(0, part.cents));
    available -= visibleCents;
    return { key: part.key, width: visibleCents / targetCents * 100 };
  });
  return { amounts, segments, netOnly, percent: goal.totalCents / targetCents * 100,
    progress: Math.min(100, Math.max(0, goal.totalCents / targetCents * 100)) };
}
