import { randomUUID } from "node:crypto";
import sql from "./sql";
import { readManualGoalState, manualGoalConfig, MANUAL_GOAL_CACHE_KEY, adjustmentReason, adjustmentAudit } from "./fyRevenueAdjustments";
import { publishRevenueState } from "./fyRevenueGoals";
import { readSamePeriodStates } from "./fySamePeriod";
import { readOpportunityInstallments } from "./opportunityInstallments";
import { readBudgetCashState } from "./fyBudgetCash";
import { samePeriodEstimates } from "@/utils/fySamePeriod";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { editForecastOverlap, applyForecastOverlaps } from "@/utils/revenueForecastOverlaps";
import { revenueError } from "@/utils/fyRevenueGoals";

export async function saveForecastOverlap({ operation, input, revision, user, db = sql, now = new Date() }) {
  const state = await readManualGoalState(db), config = manualGoalConfig(state);
  if (revision !== state.revision) throw revenueError("Saved goals or entries changed. Reload before saving this overlap.", 409);
  if (getStandingsPeriods(now).fiscalYear.startsOn !== config.startsOn) throw revenueError("Update the fiscal-year settings before saving overlaps.", 409);
  if (!input || Array.isArray(input) || Object.keys(input).some(key => !["key", "nxtOpportunityId", "date", "fundName", "bucketCents", "opportunityBasis", "amount", "reason", "confirmed"].includes(key)) || input.confirmed !== true)
    throw revenueError("Confirm the reviewed overlap before saving.");
  const reason = adjustmentReason(input.reason);
  const entries = structuredClone(config.overlaps.entries), before = entries.find(row => row.key === input.key) || null;
  let comparison, opportunities;
  if (operation !== "archive") {
    const cash = await readBudgetCashState(db);
    comparison = samePeriodEstimates(await readSamePeriodStates(db), now, cash.source?.fundNames?.impact || config.salaryGoal.fundName);
    opportunities = await readOpportunityInstallments({ db, now });
  }
  const after = { ...editForecastOverlap(entries, operation, input, comparison, opportunities), reason,
    updatedAt: now.toISOString(), updatedBy: String(user.name || `User ${user.id}`).slice(0, 200) };
  if (!before) after.key = randomUUID();
  const nextEntries = before ? entries.map(row => row.key === before.key ? after : row) : [...entries, after];
  if (operation !== "archive") {
    const checked = applyForecastOverlaps({ ...config, overlaps: { entries: nextEntries } }, comparison, opportunities);
    if (!checked.ready) throw revenueError(checked.error, 409);
  }
  const next = { ...state, revision: randomUUID(), period: config.startsOn, forecastOverlaps: nextEntries,
    overlapHistory: adjustmentAudit(state.overlapHistory, { operation, before, after, reason, user, now }) };
  const result = manualGoalConfig(next);
  await publishRevenueState(revision, next, db, MANUAL_GOAL_CACHE_KEY);
  return result;
}
