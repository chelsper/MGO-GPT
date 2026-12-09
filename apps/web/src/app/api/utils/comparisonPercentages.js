import { randomUUID } from "node:crypto";
import sql from "./sql";
import { readManualGoalState, manualGoalConfig, MANUAL_GOAL_CACHE_KEY, adjustmentReason, adjustmentAudit } from "./fyRevenueAdjustments";
import { publishRevenueState } from "./fyRevenueGoals";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { revenueError } from "@/utils/fyRevenueGoals";
import { parseComparisonPercentages, COMPARISON_PERCENTAGE_FIELDS } from "@/utils/comparisonPercentages";

export async function saveComparisonPercentages({ operation, input, revision, user, db = sql, now = new Date() }) {
  const state = await readManualGoalState(db), config = manualGoalConfig(state);
  if (revision !== state.revision) throw revenueError("Goals or entries changed. Reload saved totals before saving these percentages.", 409);
  if (getStandingsPeriods(now).fiscalYear.startsOn !== config.startsOn)
    throw revenueError("Update the fiscal-year settings before changing projection percentages.", 409);
  const fields = [...COMPARISON_PERCENTAGE_FIELDS.map(([field]) => field), "reason", "confirmed"];
  if (operation !== "save" || !input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !fields.includes(key)) || input.confirmed !== true)
    throw revenueError("Confirm the projection percentages before saving.");
  const reason = adjustmentReason(input.reason), rates = parseComparisonPercentages(input);
  const before = { rates: config.comparisonPercentages.rates };
  const after = { rates, reason, updatedAt: now.toISOString(), updatedBy: String(user.name || `User ${user.id}`).slice(0, 200) };
  const next = { ...state, revision: randomUUID(), period: config.startsOn, comparisonPercentages: after,
    comparisonPercentageHistory: adjustmentAudit(state.comparisonPercentageHistory, { operation, before, after, reason, user, now }) };
  const result = manualGoalConfig(next);
  await publishRevenueState(revision, next, db, MANUAL_GOAL_CACHE_KEY);
  return result;
}
