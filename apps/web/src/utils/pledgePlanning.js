import { revenueError } from "./fyRevenueGoals";
import { normalizeBudgetFundName } from "./fyBudgetCash";
import { allocatedInstallment, countableInstallment } from "./pledgeGoalAllocation";

export const PLEDGE_SCENARIOS = ["conservative", "expected", "highEnd"];
export const PLEDGE_SCENARIO_LABELS = { conservative: "Conservative", expected: "Expected", highEnd: "High-end" };
const validCents = value => Number.isSafeInteger(value) && value >= 0;
const safe = value => {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw revenueError("Reload saved pledge amounts before continuing.", 409);
  return number;
};
function amount(value) {
  if (typeof value !== "string" || !/^\d{1,13}(\.\d{1,2})?$/.test(value.trim()))
    throw revenueError("Enter an amount with up to two decimal places for every scenario.");
  const [whole, fraction = ""] = value.trim().split(".");
  return safe(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
}
export function createPledgePlan(row, scenarios) {
  if (!scenarios || Array.isArray(scenarios) || Object.keys(scenarios).length !== 3 || !validCents(row.outstandingCents))
    throw revenueError("Enter Conservative, Expected, and High-end amounts.");
  const entries = PLEDGE_SCENARIOS.map(key => {
    const input = scenarios[key];
    if (!input || Array.isArray(input) || Object.keys(input).some(field => !["amount", "salaryAmount"].includes(field)))
      throw revenueError("Enter the amount counted and campaign support for every scenario.");
    const approvedCents = amount(input.amount), salaryCents = amount(input.salaryAmount);
    if (approvedCents > row.outstandingCents) throw revenueError("An amount counted cannot exceed the unpaid pledge payment.");
    if (salaryCents > approvedCents) throw revenueError("Campaign support cannot exceed the amount counted in that scenario.");
    return [key, { approvedCents, excludedCents: row.outstandingCents - approvedCents, salaryCents }];
  });
  const values = Object.fromEntries(entries);
  if (values.conservative.approvedCents > values.expected.approvedCents || values.expected.approvedCents > values.highEnd.approvedCents)
    throw revenueError("Conservative cannot exceed Expected, and High-end cannot be less than Expected.");
  return { dueDate: row.dueDate, fundName: row.fundName, scheduledCents: row.scheduledCents, scenarios: values };
}
export function plannedInstallment(row, plan) {
  if (!plan) return row;
  const entries = PLEDGE_SCENARIOS.map(key => plan.scenarios?.[key]);
  const valid = validCents(row.outstandingCents) && entries.every(item => item && [item.approvedCents, item.excludedCents, item.salaryCents].every(validCents) && item.salaryCents <= item.approvedCents);
  const needsReview = !valid || plan.dueDate !== row.dueDate || plan.fundName !== row.fundName || plan.scheduledCents !== row.scheduledCents ||
    entries[0].approvedCents > entries[1].approvedCents || entries[1].approvedCents > entries[2].approvedCents ||
    entries.some(item => BigInt(item.approvedCents) + BigInt(item.excludedCents) !== BigInt(entries[0].approvedCents) + BigInt(entries[0].excludedCents));
  const planningScenarios = Object.fromEntries(PLEDGE_SCENARIOS.map(key => {
    const item = plan.scenarios?.[key];
    const countableCents = needsReview ? 0 : Math.min(item.approvedCents, Math.max(0, row.outstandingCents - item.excludedCents));
    const salaryAllocationCents = !countableCents || !item.approvedCents ? 0 :
      Number((BigInt(countableCents) * BigInt(item.salaryCents) + BigInt(item.approvedCents) / 2n) / BigInt(item.approvedCents));
    return [key, { countableCents, salaryAllocationCents, revenueAllocationCents: countableCents - salaryAllocationCents }];
  }));
  return { ...row, ...planningScenarios.expected, eligibleBeforeAllocationCents: planningScenarios.expected.countableCents,
    plan: { ...plan, needsReview }, planningScenarios };
}
export function installmentScenario(row, scenario = "expected") {
  return row.planningScenarios?.[scenario] || row;
}
export function pledgeScenarioSnapshot(snapshot, scenario) {
  if (!snapshot?.scenarios) return snapshot;
  const values = snapshot.scenarios[scenario];
  return values ? { ...snapshot, ...values } : { ...snapshot, countableCents: null, fundTotals: null };
}
export function pledgePlanningTotals(rows, scenario = "expected") {
  let total = 0n;
  const funds = new Map(), months = new Map();
  for (const row of rows) {
    const value = installmentScenario(row, scenario), cents = BigInt(value.countableCents);
    total += cents;
    const key = normalizeBudgetFundName(row.fundName);
    const fund = funds.get(key) || { fundName: row.fundName, cents: 0n, salary: 0n, revenue: 0n };
    fund.cents += cents; fund.salary += BigInt(value.salaryAllocationCents || 0); fund.revenue += BigInt(value.revenueAllocationCents || 0);
    funds.set(key, fund);
    const month = row.dueDate.slice(0, 7);
    months.set(month, (months.get(month) || 0n) + cents);
  }
  return { countableCents: safe(total), fundTotals: [...funds.values()].map(({ fundName, cents, salary, revenue }) => ({
    fundName, countableCents: safe(cents), manualSalaryCents: safe(salary), manualRevenueCents: safe(revenue), automaticCents: safe(cents - salary - revenue),
  })), monthlyTotals: [...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, cents]) => ({ month, countableCents: safe(cents) })) };
}
export function restorePledgeSettings(row) {
  const { plan, planningScenarios, salaryAllocationCents, revenueAllocationCents, eligibleBeforeAllocationCents, ...raw } = row;
  return allocatedInstallment(countableInstallment(raw, row.adjustment), row.allocation);
}

// Apply a one-row change to complete totals, never to only the visible page.
export function replacePledgePlanningRow(snapshot, before, after) {
  const scenarios = Object.fromEntries(PLEDGE_SCENARIOS.map(key => {
    const base = pledgeScenarioSnapshot(snapshot, key), old = installmentScenario(before, key), next = installmentScenario(after, key);
    const fundKey = normalizeBudgetFundName(before.fundName);
    if (!validCents(base.countableCents) || !Array.isArray(base.fundTotals) || base.fundTotals.filter(fund => normalizeBudgetFundName(fund.fundName) === fundKey).length !== 1)
      throw revenueError("Reload saved pledge totals before previewing this change.", 409);
    const delta = (a, b) => BigInt(b || 0) - BigInt(a || 0);
    const count = delta(old.countableCents, next.countableCents), salary = delta(old.salaryAllocationCents, next.salaryAllocationCents),
      revenue = delta(old.revenueAllocationCents, next.revenueAllocationCents);
    return [key, { countableCents: safe(BigInt(base.countableCents) + count),
      fundTotals: base.fundTotals.map(fund => {
        if (normalizeBudgetFundName(fund.fundName) !== fundKey) return fund;
        const explicit = ["manualSalaryCents", "manualRevenueCents", "automaticCents"].some(field => Object.hasOwn(fund, field));
        const values = explicit ? [fund.manualSalaryCents, fund.manualRevenueCents, fund.automaticCents] : [0, 0, fund.countableCents];
        if (!validCents(fund.countableCents) || !values.every(validCents) || values.reduce((sum, value) => sum + BigInt(value), 0n) !== BigInt(fund.countableCents))
          throw revenueError("Reload saved pledge totals before previewing this change.", 409);
        return { ...fund, countableCents: safe(BigInt(fund.countableCents) + count), manualSalaryCents: safe(BigInt(values[0]) + salary),
          manualRevenueCents: safe(BigInt(values[1]) + revenue), automaticCents: safe(BigInt(values[2]) + count - salary - revenue) };
      }),
      monthlyTotals: base.monthlyTotals?.map(month => month.month === before.dueDate.slice(0, 7)
        ? { ...month, countableCents: safe(BigInt(month.countableCents) + count) } : month),
    }];
  }));
  return { ...snapshot, ...scenarios.expected, scenarios };
}
