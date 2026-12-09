// Shared by saved installment totals and unsaved goal previews.
export function countableInstallment(row, adjustment) {
  if (!adjustment) return { ...row, countableCents: row.outstandingCents, adjustment: null };
  const needsReview = adjustment.dueDate !== row.dueDate || adjustment.fundName !== row.fundName || adjustment.scheduledCents !== row.scheduledCents;
  // Preserve the excluded dollars after payments, and never raise the approved cap.
  const countableCents = needsReview ? 0 : Math.min(adjustment.approvedCents, Math.max(0, row.outstandingCents - adjustment.excludedCents));
  return { ...row, countableCents, adjustment: { ...adjustment, needsReview } };
}

export function allocatedInstallment(row, allocation) {
  if (!allocation) return { ...row, allocation: null };
  const needsReview = row.adjustment?.needsReview || allocation.dueDate !== row.dueDate || allocation.fundName !== row.fundName ||
    allocation.scheduledCents !== row.scheduledCents || allocation.adjustmentApprovedCents !== (row.adjustment?.approvedCents ?? null) ||
    !Number.isSafeInteger(allocation.eligibleCents) || allocation.eligibleCents <= 0 || !Number.isSafeInteger(allocation.salaryCents) ||
    allocation.salaryCents < 0 || allocation.salaryCents > allocation.eligibleCents || row.countableCents > allocation.eligibleCents;
  const countableCents = needsReview ? 0 : row.countableCents;
  // Round salaries to the nearest cent; the remainder guarantees exact reconciliation.
  const salaryAllocationCents = needsReview ? 0 : Number((BigInt(countableCents) * BigInt(allocation.salaryCents) + BigInt(allocation.eligibleCents) / 2n) / BigInt(allocation.eligibleCents));
  return { ...row, eligibleBeforeAllocationCents: row.countableCents, countableCents, salaryAllocationCents, revenueAllocationCents: countableCents - salaryAllocationCents,
    allocation: { ...allocation, needsReview: Boolean(needsReview) } };
}
