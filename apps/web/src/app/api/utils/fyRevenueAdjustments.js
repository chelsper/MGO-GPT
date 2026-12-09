import { randomUUID } from "node:crypto";
import sql from "./sql";
import { publishRevenueState, readRevenueState } from "./fyRevenueGoals";
import { UNRESTRICTED_GOAL_CONFIG } from "./fyUnrestrictedGoal";
import { revenueError } from "@/utils/fyRevenueGoals";
import { installmentDate } from "@/utils/fyBudgetPledges";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { contributionReceiptStatus, contributionFundingSource, MANUAL_FUNDING_SOURCES, manualContributionTotals, manualScenarioTotal } from "@/utils/manualRevenueContributions";
import { validOpportunityScenarios } from "@/utils/opportunityScenarios";
import { validateForecastOverlaps } from "@/utils/revenueForecastOverlaps";
import { comparisonPercentages, DEFAULT_COMPARISON_PERCENTAGES } from "@/utils/comparisonPercentages";

export const MANUAL_GOAL_CACHE_KEY = "report:fy-revenue-goals:manual-cash:v1";
export const readManualGoalState = (db = sql) => readRevenueState(db, MANUAL_GOAL_CACHE_KEY);
export function adjustmentAmount(value) {
  if (typeof value !== "string" || !/^\d{1,13}(\.\d{1,2})?$/.test(value.trim())) throw revenueError("Enter a dollar amount with up to two decimal places.");
  const [whole, fraction = ""] = value.trim().split(".");
  const cents = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
  if (!Number.isSafeInteger(cents)) throw revenueError("That amount is outside the supported range.");
  return cents;
}
export function adjustmentReason(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 500) throw revenueError("Add a reason of up to 500 characters.");
  return value.trim();
}
export function adjustmentAudit(history = [], { operation, before, after, reason, user, now }) {
  if (history.length >= 10000) throw revenueError("This adjustment history is full. Ask an administrator to preserve the history before adding more changes.", 409);
  return [...history, { operation, before, after, reason, by: String(user.name || `User ${user.id}`).slice(0, 200), userId: user.id, at: now.toISOString() }];
}
const seedEntries = () => UNRESTRICTED_GOAL_CONFIG.fixedContributions.map(item => ({ ...item, receivedDate: null, origin: "initial", archived: false,
  reason: "Original goal contribution, separate from budget-relieving cash query 31075. Receipt status needs review." }));
function entriesFor(state) {
  if (state.entries && state.period !== UNRESTRICTED_GOAL_CONFIG.startsOn) throw revenueError("The saved manual entries belong to another fiscal year. Update the fiscal-year configuration before continuing.", 409);
  return state.entries || seedEntries();
}
export function manualGoalConfig(state) {
  const percentages = state.comparisonPercentages;
  const rates = percentages === undefined ? DEFAULT_COMPARISON_PERCENTAGES : comparisonPercentages({ comparisonPercentages: percentages });
  if (percentages !== undefined && state.period !== UNRESTRICTED_GOAL_CONFIG.startsOn)
    throw revenueError("Saved projection percentages belong to another fiscal year.", 409);
  const overlaps = validateForecastOverlaps(state.forecastOverlaps ?? []);
  if (overlaps.length && state.period !== UNRESTRICTED_GOAL_CONFIG.startsOn) throw revenueError("Saved overlap adjustments belong to another fiscal year.", 409);
  const entries = entriesFor(state).map(item => ({ ...item, status: contributionReceiptStatus(item), fundingSource: contributionFundingSource(item) }));
  if (entries.some(item => !Object.hasOwn(MANUAL_FUNDING_SOURCES, item.fundingSource)))
    throw revenueError("A manual entry's funding source needs review.", 422);
  const active = entries.filter(item => !item.archived);
  if (manualContributionTotals(active).overflow) throw revenueError("Manual contributions exceed the supported reporting range.", 422);
  if (entries.some(item => !validOpportunityScenarios(item)) || ["conservative", "highEnd"].some(key => manualScenarioTotal(active, key) === null))
    throw revenueError("Prior-year fund scenario amounts need review.", 422);
  const targets = state.goalTargets;
  if (targets && (![targets.unrestrictedCents, targets.salaryCents].every(value => Number.isSafeInteger(value) && value > 0) || state.period !== UNRESTRICTED_GOAL_CONFIG.startsOn))
    throw revenueError("Saved goal amounts need review.", 422);
  return { ...UNRESTRICTED_GOAL_CONFIG,
    cents: targets?.unrestrictedCents ?? UNRESTRICTED_GOAL_CONFIG.cents,
    salaryGoal: { ...UNRESTRICTED_GOAL_CONFIG.salaryGoal, cents: targets?.salaryCents ?? UNRESTRICTED_GOAL_CONFIG.salaryGoal.cents },
    goalTargets: targets || null,
    comparisonPercentages: { ...percentages, rates, history: (state.comparisonPercentageHistory || []).slice(-25).reverse(), historyCount: state.comparisonPercentageHistory?.length || 0 },
    overlaps: { entries: overlaps, history: (state.overlapHistory || []).slice(-25).reverse(), historyCount: state.overlapHistory?.length || 0 },
    fixedContributions: active.map(({ key, label, cents, status, fundingSource, conservativeCents, highEndCents }) => ({ key, label, cents, status, fundingSource, conservativeCents, highEndCents })),
    manual: { revision: state.revision, entries, history: (state.history || []).slice(-25).reverse(), historyCount: state.history?.length || 0 } };
}
export const readManualGoalConfig = async (db = sql) => manualGoalConfig(await readManualGoalState(db));

export async function saveManualGoalEntry({ operation, input, revision, user, db = sql, now = new Date() }) {
  const previous = await readManualGoalState(db), period = getStandingsPeriods(now).fiscalYear;
  if (previous.revision !== revision) throw revenueError("Manual entries changed. Reload them before saving so another person's changes are kept.", 409);
  if (period.startsOn !== UNRESTRICTED_GOAL_CONFIG.startsOn) throw revenueError("Update this dashboard's fiscal-year goal before changing manual contributions.", 409);
  if (!input || Array.isArray(input) || Object.keys(input).some(key => !["key", "label", "amount", "conservativeAmount", "highEndAmount", "fundingSource", "status", "receivedDate", "expectedDate", "reason", "confirmed"].includes(key))) throw revenueError("Invalid manual contribution.");
  if (!["save", "archive", "restore"].includes(operation)) throw revenueError("Unknown manual contribution operation.");
  const entries = structuredClone(entriesFor(previous));
  const index = input.key ? entries.findIndex(item => item.key === input.key) : -1;
  if ((input.key && index < 0) || (operation !== "save" && index < 0)) throw revenueError("This contribution was not found. Reload the entries.", 409);
  const before = index >= 0 ? entries[index] : null, reason = adjustmentReason(input.reason);
  if (operation !== "archive" && input.confirmed !== true) throw revenueError("Confirm the receipt status and that this contribution is not already counted in a query or another manual entry.");
  let after;
  if (operation === "save") {
    if (before?.archived) throw revenueError("Restore the archived entry before editing it.", 409);
    if (!before && entries.length >= 1000) throw revenueError("This fiscal year supports up to 1,000 manual entries.", 422);
    if (typeof input.label !== "string" || !input.label.trim() || input.label.trim().length > 150) throw revenueError("Enter a description of up to 150 characters.");
    const cents = adjustmentAmount(input.amount);
    if (cents <= 0) throw revenueError("The contribution must be greater than zero. Archive an entry to remove it from the total.");
    const fundingSource = input.fundingSource === undefined ? contributionFundingSource(before) : input.fundingSource;
    if (!Object.hasOwn(MANUAL_FUNDING_SOURCES, fundingSource)) throw revenueError("Choose Prior-Year Funds Available or Other Current-Year Revenue.");
    after = { key: before?.key || randomUUID(), label: input.label.trim(), cents, fundingSource, origin: before?.origin || "manual", archived: false, reason };
    for (const [field, saved] of [["conservativeAmount", "conservativeCents"], ["highEndAmount", "highEndCents"]]) {
      after[saved] = input[field] === undefined ? before?.[saved] ?? null : input[field] === "" || input[field] === null ? null : adjustmentAmount(input[field]);
    }
    if (!validOpportunityScenarios(after)) throw revenueError("Conservative must be no more than Expected, and High-end must be at least Expected.");
  } else {
    if (before.archived === (operation === "archive")) throw revenueError("That entry already has this status. Reload the entries.", 409);
    after = { ...before, archived: operation === "archive", reason };
  }
  if (operation !== "archive") {
    if (!["received", "expected"].includes(input.status)) throw revenueError("Choose Received or Expected. Reload the dashboard if this choice is not shown.");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    if (input.status === "received") {
      if (input.expectedDate != null && input.expectedDate !== "") throw revenueError("Use the actual receipt date for a received contribution, not an expected date.");
      const receivedDate = installmentDate(input.receivedDate);
      if (!(before?.origin === "initial" && input.receivedDate === "") && (!receivedDate || receivedDate > today))
        throw revenueError("Use the actual receipt date, no later than today. Prior-year receipt dates are allowed.");
      after = { ...after, status: "received", receivedDate, expectedDate: null };
    } else {
      if (input.receivedDate != null && input.receivedDate !== "") throw revenueError("An expected contribution cannot have an actual receipt date.");
      const expectedDate = input.expectedDate == null || input.expectedDate === "" ? null : installmentDate(input.expectedDate);
      if (input.expectedDate != null && input.expectedDate !== "" && (!expectedDate || expectedDate < period.startsOn || expectedDate > period.endsOn))
        throw revenueError("Use an expected date in this fiscal year, or leave it blank if not known.");
      after = { ...after, status: "expected", receivedDate: null, expectedDate };
    }
  }
  const normalized = value => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!after.archived && entries.some(item => item.key !== after.key && !item.archived && normalized(item.label) === normalized(after.label)))
    throw revenueError("An active entry already uses that description. Edit it instead, or use a distinct receipt reference.", 409);
  after.updatedAt = now.toISOString(); after.updatedBy = String(user.name || `User ${user.id}`).slice(0, 200);
  if (index < 0) entries.push(after); else entries[index] = after;
  const state = { ...previous, revision: randomUUID(), period: period.startsOn, entries,
    history: adjustmentAudit(previous.history, { operation, before, after, reason, user, now }) };
  manualGoalConfig(state);
  await publishRevenueState(revision, state, db, MANUAL_GOAL_CACHE_KEY);
  return manualGoalConfig(state);
}

export async function saveRevenueGoalTargets({ input, revision, user, db = sql, now = new Date() }) {
  const previous = await readManualGoalState(db);
  if (previous.revision !== revision) throw revenueError("Goal settings or manual entries changed. Reload before saving.", 409);
  if (getStandingsPeriods(now).fiscalYear.startsOn !== UNRESTRICTED_GOAL_CONFIG.startsOn) throw revenueError("Update the fiscal-year configuration before changing these goals.", 409);
  if (!input || Array.isArray(input) || Object.keys(input).some(key => !["unrestrictedAmount", "salaryAmount", "reason", "confirmed"].includes(key)) || input.confirmed !== true)
    throw revenueError("Confirm the new goals before saving.");
  const unrestrictedCents = adjustmentAmount(input.unrestrictedAmount), salaryCents = adjustmentAmount(input.salaryAmount);
  if (unrestrictedCents <= 0 || salaryCents <= 0) throw revenueError("Both goals must be greater than zero.");
  const reason = adjustmentReason(input.reason), current = manualGoalConfig(previous);
  const before = { unrestrictedCents: current.cents, salaryCents: current.salaryGoal.cents };
  const after = { unrestrictedCents, salaryCents, updatedAt: now.toISOString(), updatedBy: String(user.name || `User ${user.id}`).slice(0, 200), reason };
  const state = { ...previous, revision: randomUUID(), period: UNRESTRICTED_GOAL_CONFIG.startsOn,
    entries: entriesFor(previous), goalTargets: after,
    history: adjustmentAudit(previous.history, { operation: "goals", before, after, reason, user, now }) };
  manualGoalConfig(state);
  await publishRevenueState(revision, state, db, MANUAL_GOAL_CACHE_KEY);
  return manualGoalConfig(state);
}
