import { unrestrictedRevenueGoal } from "./unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "./fySamePeriodGoal";
import { revenuePledgedCoverage, salaryGoalDisplay, coverageWithExpectedSavings } from "./revenueGoalDisplay";
import { contributionFundingSource, MANUAL_FUNDING_SOURCES, manualContributionTotals, manualScenarioTotal } from "./manualRevenueContributions";
import { manualSavingsTotals } from "./manualRevenueSavings";
import { allocatedInstallment, countableInstallment } from "./pledgeGoalAllocation";
import { normalizeBudgetFundName } from "./fyBudgetCash";
import { editForecastOverlap, applyForecastOverlaps } from "./revenueForecastOverlaps";
import { parseComparisonPercentages } from "./comparisonPercentages";

const requireValue = (valid, message) => { if (!valid) throw Object.assign(new Error(message), { previewSafe: true }); };
const safe = value => {
  const number = Number(value);
  requireValue(Number.isSafeInteger(number), "This amount is too large to preview safely.");
  return number;
};
export function previewAmount(value) {
  const text = String(value ?? "").trim();
  requireValue(/^\d{1,13}(\.\d{1,2})?$/.test(text), "Enter an amount with no more than two decimal places to see the preview.");
  const [dollars, cents = ""] = text.split(".");
  return safe(BigInt(dollars) * 100n + BigInt(cents.padEnd(2, "0")));
}
function sameRevision(saved, revision) {
  requireValue(saved && saved.revision === revision, "Saved details changed or are still loading. Reload saved details and review this edit before saving.");
}
function editEntry(entries, change, update) {
  const { draft, operation } = change, previous = entries.find(item => item.key === draft.key);
  requireValue(["save", "archive", "restore"].includes(operation), "Choose an entry change to preview.");
  requireValue(!draft.key || previous, "This entry is no longer available. Reload saved details.");
  requireValue(operation === "save" || previous, "Choose a saved entry first.");
  requireValue(operation !== "restore" || previous.archived, "This entry is already active.");
  requireValue(operation === "restore" || !previous?.archived, "Restore this entry before editing it.");
  const next = operation === "save" ? update({ ...previous, key: draft.key || "preview-only", archived: false })
    : { ...previous, archived: operation === "archive" };
  if (operation !== "archive") next.status = draft.status;
  return previous ? entries.map(item => item.key === previous.key ? next : item) : [...entries, next];
}

// Replace only this installment's contribution to the complete snapshot. The
// visible page/search is not the total list, so never aggregate visible rows.
function editPledge(data, change) {
  sameRevision(data, change.revision);
  requireValue(!data.job, "Finish the pledge refresh before previewing a split.");
  const row = data.rows?.find(item => item.key === change.key), snapshot = data.snapshot;
  requireValue(row && snapshot && Array.isArray(snapshot.fundTotals), "Reload saved installments to preview this change.");
  let adjustment = row.adjustment, allocation = row.allocation;
  const identity = { dueDate: row.dueDate, fundName: row.fundName, scheduledCents: row.scheduledCents };
  if (change.operation === "adjust") {
    const approvedCents = previewAmount(change.amount);
    requireValue(approvedCents <= row.outstandingCents, "The counted amount cannot exceed the unpaid balance.");
    adjustment = { ...identity, approvedCents, excludedCents: row.outstandingCents - approvedCents };
  } else if (change.operation === "reset-adjustment") {
    requireValue(adjustment, "This installment already uses its full unpaid balance.");
    adjustment = null;
  } else requireValue(["allocate", "reset-allocation"].includes(change.operation), "Choose a pledge change to preview.");
  const raw = { ...row };
  delete raw.salaryAllocationCents; delete raw.revenueAllocationCents; delete raw.eligibleBeforeAllocationCents;
  const eligible = countableInstallment(raw, adjustment);
  if (change.operation === "allocate") {
    requireValue(!eligible.adjustment?.needsReview && eligible.countableCents > 0, "Review the eligible unpaid amount before splitting it.");
    const salaryCents = previewAmount(change.amount);
    requireValue(salaryCents <= eligible.countableCents, "The campaign funding portion cannot exceed the eligible unpaid amount.");
    allocation = { ...identity, salaryCents, eligibleCents: eligible.countableCents, adjustmentApprovedCents: eligible.adjustment?.approvedCents ?? null };
  } else if (change.operation === "reset-allocation") {
    requireValue(allocation, "This installment already uses automatic allocation.");
    allocation = null;
  }
  const next = allocatedInstallment(eligible, allocation);
  const groupKey = normalizeBudgetFundName(row.fundName);
  requireValue(snapshot.fundTotals.filter(fund => normalizeBudgetFundName(fund.fundName) === groupKey).length === 1,
    "Reload saved pledge totals before previewing this change.");
  const delta = (before, after) => BigInt(after || 0) - BigInt(before || 0);
  const count = delta(row.countableCents, next.countableCents);
  const salary = delta(row.salaryAllocationCents, next.salaryAllocationCents);
  const revenue = delta(row.revenueAllocationCents, next.revenueAllocationCents);
  const fundTotals = snapshot.fundTotals.map(fund => {
    if (normalizeBudgetFundName(fund.fundName) !== groupKey) return fund;
    const explicit = ["manualSalaryCents", "manualRevenueCents", "automaticCents"].some(key => Object.hasOwn(fund, key));
    const values = explicit ? [fund.manualSalaryCents, fund.manualRevenueCents, fund.automaticCents] : [0, 0, fund.countableCents];
    requireValue(values.every(Number.isSafeInteger), "Reload saved pledge totals before previewing this change.");
    const result = { ...fund, countableCents: safe(BigInt(fund.countableCents) + count),
      manualSalaryCents: safe(BigInt(values[0]) + salary), manualRevenueCents: safe(BigInt(values[1]) + revenue),
      automaticCents: safe(BigInt(values[2]) + count - salary - revenue) };
    requireValue([result.countableCents, result.manualSalaryCents, result.manualRevenueCents, result.automaticCents].every(value => value >= 0),
      "Reload saved pledge totals before previewing this change.");
    return result;
  });
  return { snapshot: { ...snapshot, countableCents: safe(BigInt(snapshot.countableCents) + count), fundTotals },
    warning: next.allocation?.needsReview ? "This change puts the existing goal split on hold. The installment will count as $0 in both goals until its split is reviewed or automatic allocation is restored." : "" };
}

export function previewGoalTotals(sources) {
  const { config, savings, reinvestmentSnapshot, cashSnapshot, cashFundNames, pledgeData, opportunityForecast, comparison, now } = sources;
  const goal = unrestrictedRevenueGoal(config, reinvestmentSnapshot, cashSnapshot, now, cashFundNames, savings);
  const expected = projectedRevenueGoal(config, goal, pledgeData?.snapshot, opportunityForecast, comparison);
  const coverage = revenuePledgedCoverage(config, goal, expected), salary = salaryGoalDisplay(goal, expected);
  const totals = (targetCents, countedCents, covered, expectedSavings, projectedCents, conservativeCents, highEndCents) => ({
    targetCents, countedCents, coveredCents: covered?.totalCents ?? null,
    remainingCents: covered?.remainingCents ?? null, aboveGoalCents: covered?.aboveGoalCents ?? null,
    barCents: coverageWithExpectedSavings(targetCents, covered, expectedSavings)?.totalCents ?? null,
    projectedCents, conservativeCents, highEndCents,
    operatingSupportCents: Number.isSafeInteger(projectedCents) && Number.isSafeInteger(targetCents)
      ? safe(BigInt(targetCents) > BigInt(projectedCents) ? BigInt(targetCents) - BigInt(projectedCents) : 0n) : null,
  });
  return {
    unrestricted: totals(config.cents, goal.totalCents, coverage.unrestricted, expected.operatingSavingsExpectedCents, expected.totalCents,
      expected.conservativeTotalCents, expected.highEndTotalCents),
    salary: totals(config.salaryGoal?.cents, salary.ready ? salary.counted : null, coverage.salary, expected.salarySavingsExpectedCents, salary.projected,
      salaryGoalDisplay(goal, expected.scenarios.conservative).projected, salaryGoalDisplay(goal, expected.scenarios.highEnd).projected),
  };
}

export function revenueChangePreview(sources, change) {
  try {
    requireValue(sources?.config && change, "Saved report details are still loading.");
    const next = { ...sources };
    let warning = "";
    if (change.kind === "goals" || change.kind === "cash") {
      sameRevision(sources.config.manual, change.revision);
      if (change.kind === "goals") {
        const cents = previewAmount(change.draft.unrestrictedAmount), salary = previewAmount(change.draft.salaryAmount);
        requireValue(cents > 0 && salary > 0, "Both annual goals must be greater than zero.");
        next.config = { ...sources.config, cents, salaryGoal: { ...sources.config.salaryGoal, cents: salary } };
      } else {
        const entries = editEntry(sources.config.manual.entries, change, previous => {
          const cents = previewAmount(change.draft.amount);
          requireValue(cents > 0, "Enter a contribution greater than zero.");
          const scenario = value => String(value ?? "").trim() === "" ? null : previewAmount(value);
          const conservativeCents = scenario(change.draft.conservativeAmount), highEndCents = scenario(change.draft.highEndAmount);
          requireValue((conservativeCents ?? cents) <= cents && (highEndCents ?? cents) >= cents,
            "Conservative cannot exceed Expected; High-end cannot be lower than Expected.");
          const fundingSource = change.draft.fundingSource ?? contributionFundingSource(previous);
          requireValue(Object.hasOwn(MANUAL_FUNDING_SOURCES, fundingSource), "Choose the funding source.");
          return { ...previous, cents, conservativeCents, highEndCents, fundingSource, status: change.draft.status };
        });
        requireValue(!manualContributionTotals(entries).overflow && ["expected", "conservative", "highEnd"].every(key => manualScenarioTotal(entries, key) !== null), "These entries exceed the supported reporting range.");
        next.config = { ...sources.config, fixedContributions: entries.filter(item => !item.archived) };
      }
    } else if (change.kind === "percentages") {
      sameRevision(sources.config.manual, change.revision);
      next.config = { ...sources.config, comparisonPercentages: { rates: parseComparisonPercentages(change.draft) } };
    } else if (change.kind === "overlap") {
      sameRevision(sources.config.manual, change.revision);
      const entries = sources.config.overlaps?.entries ?? [];
      const after = editForecastOverlap(entries, change.operation, change.draft, sources.comparison, sources.opportunityForecast);
      next.config = { ...sources.config, overlaps: { entries: change.draft.key
        ? entries.map(row => row.key === change.draft.key ? after : row) : [...entries, after] } };
      const checked = applyForecastOverlaps(next.config, sources.comparison, sources.opportunityForecast);
      if (change.operation === "save") requireValue(checked.ready, checked.error);
    } else if (change.kind === "savings") {
      sameRevision(sources.savings, change.revision);
      requireValue(change.operation === "archive" || ["realized", "expected"].includes(change.draft.status), "Choose the savings status to see the preview.");
      const entries = editEntry(sources.savings.entries, change, previous => {
        const cents = previewAmount(change.draft.amount);
        requireValue(cents > 0 && ["operating", "salary"].includes(change.draft.category) && ["realized", "expected"].includes(change.draft.status),
          "Enter a positive savings amount and choose its type and status to see the preview.");
        return { ...previous, cents, category: change.draft.category, status: change.draft.status };
      });
      next.savings = { ...sources.savings, entries, totals: manualSavingsTotals(entries) };
    } else if (change.kind === "pledge") {
      const proposed = editPledge(sources.pledgeData, change);
      next.pledgeData = { ...sources.pledgeData, snapshot: proposed.snapshot }; warning = proposed.warning;
    } else requireValue(false, "This change does not have a goal preview.");
    return { current: previewGoalTotals(sources), proposed: previewGoalTotals(next), warning };
  } catch (error) {
    return { error: error.previewSafe || error.revenueSafe ? error.message : "The preview is unavailable. Reload saved details; saved totals have not changed." };
  }
}
