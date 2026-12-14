import { REVENUE_GOAL_LABELS, revenueError } from "./fyRevenueGoals";
import { manualScenarioTotal } from "./manualRevenueContributions";
import { validOpportunityScenarios } from "./opportunityScenarios";
import { REVENUE_SCENARIOS } from "./revenueScenarioBreakdown";

export const CONTINGENCY_GOALS = REVENUE_GOAL_LABELS;
export const CONTINGENCY_NOTE = "Fallback funds available only if needed. Not included in Counted, Pledged, or the main year-end projections. Confirm eligibility and approval before use; never enter funds already included elsewhere.";
const sum = (a, b) => Number.isSafeInteger(a) && Number.isSafeInteger(b) && Number.isSafeInteger(Number(BigInt(a) + BigInt(b))) ? Number(BigInt(a) + BigInt(b)) : null;
const dollars = value => {
  if (typeof value !== "string" || !/^\d{1,13}(\.\d{1,2})?$/.test(value.trim())) throw revenueError("Enter a dollar amount with up to two decimal places.");
  const [whole, fraction = ""] = value.trim().split(".");
  const cents = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
  if (!Number.isSafeInteger(cents)) throw revenueError("That amount is outside the supported range.");
  return cents;
};

export function contingencyDraftValues(input) {
  if (typeof input.label !== "string" || !input.label.trim() || input.label.trim().length > 150) throw revenueError("Enter a funding description of up to 150 characters.");
  if (typeof input.goal !== "string" || !Object.hasOwn(CONTINGENCY_GOALS, input.goal)) throw revenueError("Choose the goal these funds could support.");
  if (typeof input.conditions !== "string" || !input.conditions.trim() || input.conditions.trim().length > 500) throw revenueError("Explain when these funds could be used, in up to 500 characters.");
  const entry = { label: input.label.trim(), goal: input.goal, conditions: input.conditions.trim(), cents: dollars(input.amount),
    conservativeCents: input.conservativeAmount == null || input.conservativeAmount === "" ? null : dollars(input.conservativeAmount),
    highEndCents: input.highEndAmount == null || input.highEndAmount === "" ? null : dollars(input.highEndAmount) };
  if (entry.cents <= 0) throw revenueError("Enter an Expected amount greater than zero. Archive an entry to remove it.");
  if (!validOpportunityScenarios(entry)) throw revenueError("Conservative must be no more than Expected, and High-end must be at least Expected.");
  return entry;
}

export function contingencyFundingTotals(entries) {
  if (!Array.isArray(entries)) throw revenueError("Contingency entries need review.", 422);
  const keys = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry.key !== "string" || !entry.key || keys.has(entry.key) ||
        !Object.hasOwn(CONTINGENCY_GOALS, entry.goal) || typeof entry.archived !== "boolean" ||
        typeof entry.label !== "string" || !entry.label.trim() || typeof entry.conditions !== "string" || !entry.conditions.trim() ||
        !Number.isSafeInteger(entry.cents) || entry.cents <= 0 || !validOpportunityScenarios(entry))
      throw revenueError("Contingency entries need review.", 422);
    keys.add(entry.key);
  }
  const totals = Object.fromEntries(Object.keys(CONTINGENCY_GOALS).map(goal => [goal,
    Object.fromEntries(REVENUE_SCENARIOS.map(scenario => [scenario, manualScenarioTotal(entries.filter(entry => entry.goal === goal), scenario)]))]));
  if (Object.values(totals).some(group => Object.values(group).some(value => value === null)) ||
      REVENUE_SCENARIOS.some(scenario => sum(totals.unrestricted[scenario], totals.salary[scenario]) === null))
    throw revenueError("Contingency amounts exceed the supported reporting range.", 422);
  return totals;
}

// This comparison never feeds the main funding calculations or reallocates Impact Fund cash.
export function contingencyFundingComparison(groups, ledger, startsOn) {
  let totals = null;
  try { if (ledger?.period?.startsOn === startsOn && ledger.activeFiscalYear === true) totals = contingencyFundingTotals(ledger.entries); } catch { /* Keep unavailable amounts unknown, not zero. */ }
  const campaign = groups.find(group => group.key === "salary");
  return groups.map(group => ({ key: group.key, label: CONTINGENCY_GOALS[group.key], targetCents: group.targetCents,
    scenarios: Object.fromEntries(REVENUE_SCENARIOS.map(scenario => {
      const mainCents = group.scenarios[scenario].total;
      const assignedCents = totals?.[group.key]?.[scenario] ?? null;
      const campaignTotal = campaign?.scenarios[scenario].total;
      const transferCents = !campaign || !totals?.salary[scenario] ? 0 :
        Number.isSafeInteger(campaignTotal) && Number.isSafeInteger(campaign.targetCents)
          ? Math.max(0, totals.salary[scenario] - Math.max(0, campaign.targetCents - campaignTotal)) : null;
      const contingencyCents = transferCents === null ? null : sum(assignedCents, group.key === "salary" ? -transferCents : transferCents);
      const combinedCents = sum(mainCents, contingencyCents);
      return [scenario, { mainCents, assignedCents, transferCents, contingencyCents, combinedCents,
        remainingCents: combinedCents === null || !Number.isSafeInteger(group.targetCents) ? null : Math.max(0, group.targetCents - combinedCents),
        aboveCents: combinedCents === null || !Number.isSafeInteger(group.targetCents) ? null : Math.max(0, combinedCents - group.targetCents) }];
    })) }));
}
