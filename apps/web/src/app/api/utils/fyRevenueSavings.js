import { randomUUID } from "node:crypto";
import sql from "./sql";
import { readRevenueState, publishRevenueState } from "./fyRevenueGoals";
import { adjustmentAmount, adjustmentReason, adjustmentAudit } from "./fyRevenueAdjustments";
import { UNRESTRICTED_GOAL_CONFIG } from "./fyUnrestrictedGoal";
import { revenueError } from "@/utils/fyRevenueGoals";
import { installmentDate } from "@/utils/fyBudgetPledges";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { manualSavingsTotals, SAVINGS_CATEGORIES, SAVINGS_STATUSES } from "@/utils/manualRevenueSavings";

export const MANUAL_SAVINGS_KEY = "report:fy-revenue-goals:manual-savings:v1";
export const readSavingsState = (db = sql) => readRevenueState(db, MANUAL_SAVINGS_KEY);
const period = () => {
  const { label, startsOn, endsOn } = UNRESTRICTED_GOAL_CONFIG;
  return { label, startsOn, endsOn };
};
export function publicSavingsState(state, now = new Date()) {
  const fiscalYear = period();
  if (state.entries !== undefined && (state.period !== fiscalYear.startsOn || !Array.isArray(state.entries)))
    throw revenueError("Saved savings belong to another fiscal year or need review. No amounts have been changed.", 409);
  const entries = state.entries || [];
  let totals;
  try { totals = manualSavingsTotals(entries); }
  catch { throw revenueError("Saved savings need review before totals can be shown. No amounts have been changed.", 422); }
  return { revision: state.revision, period: fiscalYear, entries, totals,
    activeFiscalYear: getStandingsPeriods(now).fiscalYear.startsOn === fiscalYear.startsOn,
    history: (state.history || []).slice(-25).reverse(), historyCount: state.history?.length || 0 };
}
export const readManualSavings = async (db = sql, now = new Date()) => publicSavingsState(await readSavingsState(db), now);

// Raw source figures stay available, but combined goals must wait for savings.
export async function readDashboardSavings() {
  try { return { savings: await readManualSavings(), savingsError: "" }; }
  catch { return { savings: null, savingsError: "Savings are temporarily unavailable. Reload saved savings; source figures remain available, but combined goals wait for savings." }; }
}

export async function saveManualSavings({ operation, input, revision, user, db = sql, now = new Date() }) {
  const previous = await readSavingsState(db);
  if (previous.revision !== revision) throw revenueError("Savings changed. Reload saved savings and review your entry before saving.", 409);
  const current = publicSavingsState(previous, now);
  if (!current.activeFiscalYear) throw revenueError("Update the dashboard's fiscal-year configuration before changing savings.", 409);
  if (!["save", "archive", "restore"].includes(operation)) throw revenueError("Choose a valid savings operation.");
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key =>
    !["key", "label", "category", "amount", "status", "date", "reason", "confirmed"].includes(key))) throw revenueError("Invalid savings entry.");
  if (input.key != null && (typeof input.key !== "string" || !input.key || input.key.length > 100)) throw revenueError("Invalid savings entry reference.");
  if (input.date != null && typeof input.date !== "string") throw revenueError("Choose a valid savings date.");
  const entries = structuredClone(current.entries);
  const index = input.key ? entries.findIndex(item => item.key === input.key) : -1;
  if ((input.key && index < 0) || (operation !== "save" && index < 0)) throw revenueError("This savings entry was not found. Reload saved savings.", 409);
  const before = index >= 0 ? entries[index] : null;
  const reason = adjustmentReason(input.reason);
  let after;
  if (operation === "save") {
    if (before?.archived) throw revenueError("Restore this savings entry before editing it.", 409);
    if (!before && entries.length >= 1000) throw revenueError("This fiscal year supports up to 1,000 savings entries.", 422);
    if (typeof input.label !== "string" || !input.label.trim() || input.label.trim().length > 150) throw revenueError("Enter a savings description of up to 150 characters.");
    if (!Object.hasOwn(SAVINGS_CATEGORIES, input.category)) throw revenueError("Choose Operating savings or Salary savings.");
    const cents = adjustmentAmount(input.amount);
    if (cents <= 0) throw revenueError("Savings must be greater than zero. Archive an entry to remove it from the totals.");
    after = { key: before?.key || randomUUID(), label: input.label.trim(), category: input.category, cents, archived: false };
  } else {
    if (before.archived === (operation === "archive")) throw revenueError("That entry already has this status. Reload saved savings.", 409);
    after = { ...before, archived: operation === "archive" };
  }
  if (operation !== "archive") {
    if (input.confirmed !== true) throw revenueError("Confirm these savings are not already entered elsewhere on this dashboard.");
    if (!Object.hasOwn(SAVINGS_STATUSES, input.status)) throw revenueError("Choose Realized or Expected savings.");
    const date = input.date === "" || input.date == null ? null : installmentDate(input.date);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    if ((input.date && !date) || (date && (date < current.period.startsOn || date > current.period.endsOn)))
      throw revenueError("Choose a date within this fiscal year.");
    if (input.status === "realized" && (!date || date > today)) throw revenueError("Realized savings need an actual date no later than today.");
    after = { ...after, status: input.status, date };
  }
  const normalize = value => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (!after.archived && entries.some(item => !item.archived && item.key !== after.key && normalize(item.label) === normalize(after.label)))
    throw revenueError("An active savings entry already uses that description. Edit it instead of counting it again.", 409);
  after = { ...after, reason, updatedAt: now.toISOString(), updatedBy: String(user.name || `User ${user.id}`).slice(0, 200) };
  if (index < 0) entries.push(after); else entries[index] = after;
  const state = { revision: randomUUID(), period: current.period.startsOn, entries,
    history: adjustmentAudit(previous.history, { operation, before, after, reason, user, now }) };
  const result = publicSavingsState(state, now);
  try { await publishRevenueState(revision, state, db, MANUAL_SAVINGS_KEY); }
  catch (error) {
    if (error.status === 409) throw revenueError("Another person saved savings first. Reload saved savings and review your entry before saving.", 409);
    throw error;
  }
  return result;
}
