import { randomUUID } from "node:crypto";
import sql from "./sql";
import { readRevenueState, publishRevenueState } from "./fyRevenueGoals";
import { adjustmentReason, adjustmentAudit } from "./fyRevenueAdjustments";
import { UNRESTRICTED_GOAL_CONFIG } from "./fyUnrestrictedGoal";
import { revenueError } from "@/utils/fyRevenueGoals";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { contingencyDraftValues, contingencyFundingTotals } from "@/utils/contingencyFunding";

export const CONTINGENCY_KEY = "report:fy-revenue-goals:contingency:v1";
export function publicContingencyState(state, now = new Date()) {
  const { label, startsOn, endsOn } = UNRESTRICTED_GOAL_CONFIG;
  if (state.entries !== undefined && (state.period !== startsOn || !Array.isArray(state.entries)))
    throw revenueError("Saved contingency funding belongs to another fiscal year or needs review.", 409);
  const entries = state.entries || [];
  return { revision: state.revision, period: { label, startsOn, endsOn }, entries, totals: contingencyFundingTotals(entries),
    activeFiscalYear: getStandingsPeriods(now).fiscalYear.startsOn === startsOn,
    history: (state.history || []).slice(-25).reverse(), historyCount: state.history?.length || 0 };
}
export const readContingencyFunding = async (db = sql, now = new Date()) => publicContingencyState(await readRevenueState(db, CONTINGENCY_KEY), now);
export async function readDashboardContingency() {
  try { return { contingency: await readContingencyFunding(), contingencyError: "" }; }
  catch { return { contingency: null, contingencyError: "Contingency funding is unavailable. Reload saved entries to check it. The main totals do not include contingency funding and are unaffected." }; }
}
export async function saveContingencyFunding({ operation, input, revision, user, db = sql, now = new Date() }) {
  const previous = await readRevenueState(db, CONTINGENCY_KEY);
  if (previous.revision !== revision) throw revenueError("Contingency funding changed. Reload saved entries and review before saving.", 409);
  const current = publicContingencyState(previous, now);
  if (!current.activeFiscalYear) throw revenueError("Update the report's fiscal-year configuration before changing contingency funding.", 409);
  if (!["save", "archive", "restore"].includes(operation)) throw revenueError("Choose a valid contingency operation.");
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key =>
    !["key", "label", "goal", "amount", "conservativeAmount", "highEndAmount", "conditions", "reason", "confirmed"].includes(key))) throw revenueError("Invalid contingency entry.");
  if (input.key != null && (typeof input.key !== "string" || !input.key || input.key.length > 100)) throw revenueError("Invalid entry reference.");
  const entries = structuredClone(current.entries), index = input.key ? entries.findIndex(entry => entry.key === input.key) : -1;
  if ((input.key && index < 0) || (operation !== "save" && index < 0)) throw revenueError("Entry not found. Reload saved entries.", 409);
  const before = index >= 0 ? entries[index] : null, reason = adjustmentReason(input.reason);
  if (operation !== "archive" && input.confirmed !== true) throw revenueError("Confirm these fallback funds are eligible for the selected goal and are not already included elsewhere.");
  let after;
  if (operation === "save") {
    if (before?.archived) throw revenueError("Restore this entry before editing it.", 409);
    if (!before && entries.length >= 1000) throw revenueError("This fiscal year supports up to 1,000 contingency entries.", 422);
    after = { ...contingencyDraftValues(input), key: before?.key || randomUUID(), archived: false };
  } else {
    if (before.archived === (operation === "archive")) throw revenueError("That entry already has this status. Reload saved entries.", 409);
    after = { ...before, archived: operation === "archive" };
  }
  const normalized = value => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (!after.archived && entries.some(entry => !entry.archived && entry.key !== after.key && normalized(entry.label) === normalized(after.label)))
    throw revenueError("An active contingency entry already uses that description. Edit it rather than entering the same funds twice.", 409);
  after = { ...after, reason, updatedAt: now.toISOString(), updatedBy: String(user.name || `User ${user.id}`).slice(0, 200) };
  if (index < 0) entries.push(after); else entries[index] = after;
  const state = { revision: randomUUID(), period: current.period.startsOn, entries,
    history: adjustmentAudit(previous.history, { operation, before, after, reason, user, now }) };
  const result = publicContingencyState(state, now);
  await publishRevenueState(revision, state, db, CONTINGENCY_KEY);
  return result;
}
