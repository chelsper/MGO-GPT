import { revenueError } from "./fyRevenueGoals";

// Both the preview and the saved snapshot use the same fixed portions. The
// remainder still follows the live goal, savings and re-investment settings.
export function impactSnapshot(snapshot, impactGifts) {
  let manualCents = 0, campaignCents = 0, revenueCents = 0, excludedCents = 0, reviewCount = 0, adjustedCount = 0;
  for (const row of impactGifts) {
    if (row.needsReview) reviewCount++;
    if (!row.allocation) continue;
    const split = row.allocation;
    const parts = [split.campaignCents, split.revenueCents, split.excludedCents];
    if (row.needsReview || !Number.isSafeInteger(row.cents) || row.cents <= 0 ||
        !parts.every(amount => Number.isSafeInteger(amount) && amount >= 0) ||
        parts.reduce((total, amount) => total + amount, 0) !== row.cents)
      throw revenueError("P&L, campaign and excluded amounts must add up to the payment received.");
    manualCents += row.cents; campaignCents += split.campaignCents; revenueCents += split.revenueCents;
    excludedCents += split.excludedCents; adjustedCount++;
    if (!Number.isSafeInteger(manualCents)) throw revenueError("The allocated gifts exceed the reporting range.");
  }
  return { ...snapshot, impactGifts, impactPlan: { manualCents, revenueCents, campaignCents, excludedCents, adjustedCount, reviewCount } };
}

export function setImpactSplit(snapshot, key, allocation) {
  const gift = snapshot?.impactGifts?.find(row => row.key === key);
  if (!gift) throw revenueError("This gift is no longer in the Impact Fund. Reload saved totals.", 409);
  if (allocation && gift.cents <= 0) throw revenueError("Only positive payments can be split.");
  if (!allocation && !gift.allocation && !gift.needsReview) throw revenueError("This gift already uses automatic allocation.", 409);
  return impactSnapshot(snapshot, snapshot.impactGifts.map(row => row !== gift ? row : { ...row, allocation, needsReview: false, pendingPledge: false }));
}

// Deterministic ordering only explains how much of the auto pool each gift
// covers. This cannot change the allocation used in the two goal totals.
export function impactReceiptRows(snapshot, salary) {
  const gifts = snapshot?.impactGifts || [];
  let left = Number.isSafeInteger(salary?.impactAllocatedCents)
    ? Math.max(0, salary.impactAllocatedCents - (snapshot.impactPlan?.campaignCents ?? 0)) : null;
  return gifts.slice().reverse().map(row => {
    const campaignCents = row.allocation ? row.allocation.campaignCents
      : left === null ? null : Math.min(left, Math.max(0, row.cents));
    if (!row.allocation && left !== null) left -= campaignCents;
    return { ...row, campaignCents, excludedCents: row.allocation?.excludedCents ?? 0,
      revenueCents: row.allocation ? row.allocation.revenueCents : campaignCents === null ? null : row.cents - campaignCents };
  }).reverse();
}
