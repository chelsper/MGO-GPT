import { revenueError } from "./fyRevenueGoals";
import { normalizeBudgetFundName } from "./fyBudgetCash";
import { installmentDate } from "./fyBudgetPledges";

export const overlapBucketKey = row => JSON.stringify([row.date, normalizeBudgetFundName(row.fundName)]);
export const overlapOpportunityBasis = row => JSON.stringify([row.nxtOpportunityId, row.constituentId, row.opportunityVersion,
  row.cents, row.conservativeCents ?? null, row.highEndCents ?? null]);
const requireValue = (valid, message) => { if (!valid) throw revenueError(message, 409); };
const safe = value => { const result = Number(value); requireValue(Number.isSafeInteger(result), "Overlap amounts exceed the supported range."); return result; };
const text = (value, limit) => typeof value === "string" && value.trim().length > 0 && value.length <= limit;

export function validateForecastOverlaps(entries) {
  requireValue(Array.isArray(entries) && entries.length <= 1000, "Saved overlap adjustments need review.");
  const seen = new Set();
  for (const row of entries) {
    requireValue(row && text(row.key, 64) && !seen.has(row.key) && typeof row.archived === "boolean" &&
      /^[1-9]\d{0,15}$/.test(row.nxtOpportunityId) && text(row.label, 300) && text(row.fundName, 250) &&
      typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && installmentDate(row.date) === row.date &&
      Number.isSafeInteger(row.cents) && row.cents > 0 && Number.isSafeInteger(row.bucketCents) && row.bucketCents >= row.cents &&
      text(row.opportunityBasis, 1500), "Saved overlap adjustments need review.");
    seen.add(row.key);
  }
  return entries;
}

// A dated baseline portion expires with the rolling window. Never subtract a
// permanent lump sum, infer a donor match, or change the opportunity itself.
export function applyForecastOverlaps(config, comparison, opportunities) {
  let rows = [], deductionCents = 0, impactDeductionCents = 0;
  const grossCents = comparison?.cash?.cents ?? null;
  try {
    const entries = validateForecastOverlaps(config?.overlaps?.entries ?? []);
    const active = entries.filter(row => !row.archived);
    if (!active.length) return { comparison, rows: entries.map(row => ({ ...row, status: "Archived", appliedCents: 0 })), ready: true, grossCents, deductionCents, netCents: grossCents };
    rows = entries.map(row => ({ ...row, status: row.archived ? "Archived" : "Needs review", appliedCents: row.archived ? 0 : null }));
    requireValue(comparison?.cash?.ready && comparison.cash.window?.active, "Load the saved cash comparison before reviewing overlaps.");
    requireValue([grossCents, comparison.cash.impactCents].every(Number.isSafeInteger), "Review the saved historical totals before using overlaps.");
    const { window } = comparison.cash;
    const buckets = new Map((comparison.cash.buckets || []).map(row => [overlapBucketKey(row), row]));
    const bucketUsed = new Map(), opportunityUsed = new Map();
    let deduction = 0n, impact = 0n;
    const errors = [];
    rows = entries.map(row => {
      if (row.archived) return { ...row, status: "Archived", appliedCents: 0 };
      if (row.date < window.startsOn || row.date > window.endsOn) return { ...row, status: "Outside remaining period", appliedCents: 0 };
      if (!Array.isArray(opportunities?.entries)) { errors.push("Load saved opportunity forecasts to check overlaps."); return { ...row, status: "Needs review", appliedCents: null }; }
      const opportunity = opportunities.entries.find(item => item.nxtOpportunityId === row.nxtOpportunityId);
      if (!opportunity || opportunity.include === false || opportunity.issue || opportunity.countedCents === 0)
        return { ...row, status: "Opportunity not counted", appliedCents: 0 };
      const bucket = buckets.get(overlapBucketKey(row));
      if (!bucket || bucket.cents !== row.bucketCents || overlapOpportunityBasis(opportunity) !== row.opportunityBasis || !Number.isSafeInteger(opportunity.countedCents)) {
        errors.push("A reviewed opportunity or prior-year amount changed. Review its overlap before using the projection.");
        return { ...row, status: "Needs review", appliedCents: null };
      }
      const used = (bucketUsed.get(overlapBucketKey(row)) || 0n) + BigInt(row.cents);
      const assigned = (opportunityUsed.get(row.nxtOpportunityId) || 0n) + BigInt(row.cents);
      bucketUsed.set(overlapBucketKey(row), used); opportunityUsed.set(row.nxtOpportunityId, assigned);
      if (used > BigInt(bucket.cents) || assigned > BigInt(opportunity.countedCents)) errors.push("Overlaps exceed the reviewed historical amount or opportunity forecast. Review the adjustments.");
      deduction += BigInt(row.cents);
      if (normalizeBudgetFundName(row.fundName) === normalizeBudgetFundName(comparison.cash.impactFundName || config?.salaryGoal?.fundName)) impact += BigInt(row.cents);
      return { ...row, status: "Included", appliedCents: row.cents };
    });
    requireValue(!errors.length, errors[0]);
    deductionCents = safe(deduction); impactDeductionCents = safe(impact);
    const netCents = safe(BigInt(grossCents) - deduction);
    const impactCents = safe(BigInt(comparison.cash.impactCents) - impact);
    // Refunds can make a baseline negative; deduct only reviewed positive portions.
    return { comparison: { ...comparison, cash: { ...comparison.cash, cents: netCents, impactCents,
      grossCents, overlapDeductionCents: deductionCents, impactDeductionCents } }, rows, ready: true, grossCents, deductionCents, netCents };
  } catch (error) {
    const message = error.revenueSafe ? error.message : "Saved overlap adjustments need review.";
    return { comparison: { ...comparison, ready: false, cash: { ...comparison?.cash, ready: false, reason: message, cents: null } },
      rows, ready: false, error: message, grossCents, deductionCents: null, netCents: null };
  }
}

export function editForecastOverlap(entries, operation, input, comparison, opportunities) {
  validateForecastOverlaps(entries);
  const previous = input.key ? entries.find(row => row.key === input.key) : null;
  requireValue(!input.key || previous, "This overlap no longer exists. Reload saved totals.");
  requireValue(["save", "archive"].includes(operation), "Choose an overlap change.");
  requireValue(!previous?.archived, "This overlap is archived. Add a new reviewed adjustment instead.");
  if (operation === "archive") {
    requireValue(previous, "Choose a saved overlap to remove.");
    return { ...previous, archived: true };
  }
  requireValue(previous || entries.length < 1000, "This fiscal year supports up to 1,000 overlap records.");
  requireValue(comparison?.cash?.ready, "Load the saved cash comparison before adding an overlap.");
  const bucket = comparison.cash.buckets?.find(row => overlapBucketKey(row) === overlapBucketKey(input));
  const opportunity = opportunities?.entries?.find(row => row.nxtOpportunityId === input.nxtOpportunityId && row.include !== false && !row.issue && row.countedCents > 0);
  requireValue(bucket && opportunity, "Choose a remaining historical amount and an included opportunity.");
  requireValue(input.bucketCents === bucket.cents && input.opportunityBasis === overlapOpportunityBasis(opportunity), "The selected amounts changed. Re-select them before saving.");
  requireValue(typeof input.amount === "string" && /^\d{1,13}(\.\d{1,2})?$/.test(input.amount.trim()), "Enter an overlap amount with up to two decimal places.");
  const [whole, fraction = ""] = input.amount.trim().split(".");
  const cents = safe(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
  requireValue(cents > 0 && cents <= bucket.cents && cents <= opportunity.countedCents, "The overlap must be positive and no greater than either selected amount.");
  requireValue(!entries.some(row => !row.archived && row.key !== previous?.key && row.nxtOpportunityId === input.nxtOpportunityId && overlapBucketKey(row) === overlapBucketKey(input)), "This opportunity already has an overlap for that date and fund. Edit the existing adjustment.");
  return { key: previous?.key || "preview-only", archived: false, nxtOpportunityId: opportunity.nxtOpportunityId,
    label: `${opportunity.constituentName || "Opportunity"}: ${opportunity.title || "Forecast"}`.slice(0, 300),
    date: bucket.date, fundName: bucket.fundName, bucketCents: bucket.cents, opportunityBasis: overlapOpportunityBasis(opportunity), cents };
}
