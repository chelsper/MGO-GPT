import { revenueError } from "./fyRevenueGoals";
import { normalizeBudgetFundName } from "./fyBudgetCash";
import { opportunityGoalAmounts } from "./opportunityScenarios";

export const BUDGET_PLEDGE_QUERY_ID = "31076";
export const BUDGET_PLEDGE_QUERY_NAME = "FY27 Budget Relieving Payments Due - JUMGOGPT";
export const PLEDGE_COLUMNS = {
  giftId: "Pledge gift system record ID", name: "Donor name", amount: "Scheduled installment amount",
  dueDate: "Installment due date", fundName: "Fund description",
};
const normalize = value => String(value || "").trim().toLowerCase().replace(/[_./>\\-]+/g, " ").replace(/\s+/g, " ");
const aliases = {
  giftId: ["system record id", "gift system record id", "pledge system record id"],
  name: ["name", "donor name", "constituent name"],
  amount: ["installment amount due", "installment amount", "scheduled installment amount"],
  dueDate: ["installment date due", "installment due date", "installment date"],
  fundName: ["fund description", "fund name"],
};
export function suggestPledgeColumns(fields) {
  return Object.fromEntries(Object.entries(aliases).map(([key, names]) => {
    const matches = fields.filter(field => names.includes(normalize(field)));
    return [key, matches.length === 1 ? matches[0] : ""];
  }));
}
export function validateBudgetPledgeSource(input) {
  if (!input || Array.isArray(input) || Object.keys(input).some(key => !["queryId", "queryName", "columns", "confirmed"].includes(key))) throw revenueError("Invalid pledge source settings.");
  if (String(input.queryId) !== BUDGET_PLEDGE_QUERY_ID || typeof input.queryName !== "string" || !input.queryName.trim() || input.queryName.length > 250)
    throw revenueError("Load saved Gift query 31076 before continuing.");
  const keys = Object.keys(PLEDGE_COLUMNS), columns = input.columns;
  if (!columns || Array.isArray(columns) || Object.keys(columns).length !== keys.length || keys.some(key => typeof columns[key] !== "string" || !columns[key].trim() || columns[key].length > 200)
    || new Set(Object.values(columns)).size !== keys.length) throw revenueError("Map five distinct fields: pledge system ID, name, installment amount, due date, and fund description.");
  const id = normalize(columns.giftId);
  if (!/system record id/.test(id) || /constituent|fund|split|installment|appeal|campaign|qrecid/.test(id)) throw revenueError("Use the pledge gift's System Record ID, not a constituent, installment, or lookup ID.");
  if (!aliases.amount.includes(normalize(columns.amount))) throw revenueError("Use Installment Amount Due, not the whole pledge amount or balance. Remaining balances will be checked directly in NXT.");
  if (!aliases.dueDate.includes(normalize(columns.dueDate))) throw revenueError("Use the installment due date, not the gift date.");
  if (input.confirmed !== true) throw revenueError("Confirm this query identifies budget-relieving pledge installments for this fiscal year.");
  return { queryId: BUDGET_PLEDGE_QUERY_ID, queryName: input.queryName.trim(), columns: Object.fromEntries(keys.map(key => [key, columns[key]])), confirmed: true };
}
export function installmentDate(value) {
  const text = String(value || "").trim();
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const day = us ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}
export const installmentDateLabel = day => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

export function pledgeAllocationBasis(snapshot, countableCents, impactName) {
  const funds = snapshot?.fundTotals;
  if (!Array.isArray(funds)) return countableCents === 0 ? { manualSalaryCents: 0, manualRevenueCents: 0, automaticImpactCents: 0 } : null;
  let total = 0n, salary = 0n, revenue = 0n, impact = 0n;
  for (const fund of funds) {
    const explicit = ["manualSalaryCents", "manualRevenueCents", "automaticCents"].some(key => Object.hasOwn(fund, key));
    const values = explicit ? [fund.manualSalaryCents, fund.manualRevenueCents, fund.automaticCents] : [0, 0, fund.countableCents];
    if (typeof fund.fundName !== "string" || !fund.fundName.trim() || !Number.isSafeInteger(fund.countableCents) ||
      !values.every(value => Number.isSafeInteger(value) && value >= 0) || values.reduce((sum, value) => sum + BigInt(value), 0n) !== BigInt(fund.countableCents)) return null;
    total += BigInt(fund.countableCents); salary += BigInt(values[0]); revenue += BigInt(values[1]);
    if (normalizeBudgetFundName(fund.fundName) === normalizeBudgetFundName(impactName)) impact += BigInt(values[2]);
  }
  return Number.isSafeInteger(countableCents) && total === BigInt(countableCents)
    ? { manualSalaryCents: Number(salary), manualRevenueCents: Number(revenue), automaticImpactCents: Number(impact) } : null;
}

export function unrestrictedExpectedGoal(config, cashGoal, snapshot, opportunities, scenario = "expected") {
  const samePeriod = snapshot?.period?.startsOn === config.startsOn && snapshot?.period?.endsOn === config.endsOn;
  const countable = snapshot && Object.hasOwn(snapshot, "countableCents") ? snapshot.countableCents : snapshot?.outstandingCents;
  const countableCents = samePeriod && Number.isSafeInteger(countable) && countable >= 0 && countable <= snapshot.outstandingCents ? countable : null;
  let expected = countableCents, salaryExpectedCents = null, salarySavingsExpectedCents = 0;
  const allocation = pledgeAllocationBasis(snapshot, countableCents, cashGoal.salary?.fundName);
  const operatingSavingsExpectedCents = cashGoal.savings?.available === false ? null : cashGoal.savings?.operating?.expectedCents || 0;
  if (config.salaryGoal) {
    const salary = cashGoal.salary;
    if (countableCents !== null && Number.isSafeInteger(salary?.remainingCents) && allocation) {
      const remaining = Math.max(0, salary.remainingCents - allocation.manualSalaryCents);
      salarySavingsExpectedCents = Math.min(remaining, salary.expectedSavingsCents || 0);
      salaryExpectedCents = Math.min(salary.remainingCents, allocation.manualSalaryCents) + Math.min(Math.max(0, remaining - salarySavingsExpectedCents),
        Math.max(0, allocation.automaticImpactCents + Math.min(0, salary.receivedCents)));
      expected = countableCents - salaryExpectedCents;
    } else expected = null;
  }
  const split = opportunities === undefined ? { revenue: 0, campaign: 0 } : opportunities?.period?.startsOn === config.startsOn &&
    opportunities?.period?.endsOn === config.endsOn && opportunities.activeFiscalYear === true &&
    opportunities.pledgeRefreshedAt === snapshot?.refreshedAt ? opportunityGoalAmounts(opportunities, scenario) : null;
  const opportunityExpectedCents = split && (config.salaryGoal || !split.campaign) ? split.revenue : null;
  const salaryOpportunityCents = split?.campaign ?? null;
  return finishRevenueProjection(config, cashGoal, { expectedCents: expected, countableCents, allocation, salaryExpectedCents,
    salarySavingsExpectedCents, operatingSavingsExpectedCents, opportunityExpectedCents, salaryOpportunityCents, samePeriod });
}

// Keep gross forecast lines visible. Transfer the excess once, after the
// counted and pledged amounts have already been assigned to their goals.
export function finishRevenueProjection(config, cashGoal, forecast) {
  let totalCents = null, remainingCents = null, aboveGoalCents = null;
  const salary = cashGoal.salary;
  const salarySavingsProjectedCents = salary?.expectedSavingsCents ?? forecast.salarySavingsExpectedCents;
  const projected = [salarySavingsProjectedCents, forecast.salaryOpportunityCents, forecast.salarySamePeriodCents ?? 0];
  let campaignTransferCents = 0;
  if (config.salaryGoal) {
    const basis = [...projected, forecast.salaryExpectedCents, salary?.remainingCents];
    if (basis.every(Number.isSafeInteger)) {
      const excess = projected.reduce((sum, value) => sum + BigInt(value),
        BigInt(forecast.salaryExpectedCents) - BigInt(salary.remainingCents));
      campaignTransferCents = excess <= 0n ? 0 : Number.isSafeInteger(Number(excess)) ? Number(excess) : null;
    } else campaignTransferCents = null;
  }
  const portions = [cashGoal.totalCents, forecast.expectedCents, forecast.operatingSavingsExpectedCents,
    forecast.opportunityExpectedCents, forecast.samePeriodCashCents ?? 0, forecast.samePeriodTaxCents ?? 0, campaignTransferCents];
  if (cashGoal.activeFiscalYear && portions.every(Number.isSafeInteger)) {
    const total = portions.reduce((sum, value) => sum + BigInt(value), 0n), remaining = BigInt(config.cents) - total;
    if (Number.isSafeInteger(Number(total)) && Number.isSafeInteger(Number(remaining))) {
      totalCents = Number(total); remainingCents = Number(remaining > 0n ? remaining : 0n); aboveGoalCents = Number(remaining < 0n ? -remaining : 0n);
    }
  }
  return { ...forecast, salarySavingsProjectedCents, campaignTransferCents, totalCents, remainingCents, aboveGoalCents };
}
