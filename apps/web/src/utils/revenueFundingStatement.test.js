import { expect, it } from "vitest";
import { contingencyFundingStatement, revenueFundingStatement } from "./revenueFundingStatement";
import { contingencyEntry, contingencyFixture } from "../../test/fixtures/contingency.mjs";
import { unrestrictedRevenueGoal } from "./unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "./fySamePeriodGoal";
import { revenueScenarioBreakdown, REVENUE_SCENARIOS } from "./revenueScenarioBreakdown";
import { samePeriodEstimates } from "./fySamePeriod";
import { revenueExportFixture, exportTime } from "../../test/fixtures/revenueExport.mjs";

export function statementFixture(input = revenueExportFixture(), now = exportTime) {
  const config = input.data.goal;
  const goal = unrestrictedRevenueGoal(config, input.data.snapshot, input.cashData?.snapshot, now, input.cashData?.source.fundNames, input.data.savings);
  const comparison = samePeriodEstimates(input.samePeriodData, now, config.salaryGoal?.fundName);
  const expected = projectedRevenueGoal(config, goal, input.pledgeData?.snapshot, input.opportunityForecast, comparison);
  return { config, goal, expected };
}
const value = (group, key, scenario = "expected") => group.rows.find(row => row.key === key).values[scenario];
function reconciles(input, now) {
  const props = statementFixture(input, now), before = structuredClone(props);
  const groups = revenueFundingStatement(props.config, props.goal, props.expected);
  const original = revenueScenarioBreakdown(props.config, props.goal, props.expected);
  groups.forEach((group, index) => {
    for (const scenario of REVENUE_SCENARIOS) {
      for (const row of group.rows.filter(row => row.components && row.values[scenario] !== null))
        expect(row.components.reduce((sum, key) => sum + value(group, key, scenario), 0)).toBe(row.values[scenario]);
      expect(value(group, "total", scenario)).toBe(original[index].scenarios[scenario].total);
      if (value(group, "total", scenario) !== null) expect(value(group, "target", scenario) - value(group, "total", scenario))
        .toBe(value(group, "remaining", scenario) - value(group, "above", scenario));
    }
  });
  expect(props).toEqual(before);
  return groups;
}
it("reconciles every category, subtotal and goal in all three scenarios without mutation or double counting", () => {
  const [revenue, salary] = reconciles(revenueExportFixture());
  expect(["counted-subtotal", "pledged-subtotal", "covered", "projected-subtotal", "total"].map(key => value(revenue, key)))
    .toEqual([81000000, 10000000, 91000000, 32000000, 123000000]);
  expect(value(salary, "counted-subtotal")).toBe(50000000);
  expect(value(salary, "total")).toBe(85000000);
  expect(revenue.rows.filter(row => row.kind === "line").reduce((sum, row) => sum + row.values.expected, 0)).toBe(123000000);
});
it("splits prior-year funds from other current-year revenue in every scenario without changing either goal", () => {
  const input = revenueExportFixture(), before = reconciles(input);
  input.data.goal.fixedContributions[0].fundingSource = "other_current_year";
  input.data.goal.fixedContributions[0].conservativeCents = 0;
  input.data.goal.fixedContributions[0].highEndCents = 20000000;
  const [revenue] = reconciles(input);
  const other = revenue.rows.find(row => row.label === "Other Current-Year Revenue");
  expect(REVENUE_SCENARIOS.map(key => other.values[key])).toEqual([0, 10000000, 20000000]);
  expect(value(revenue, "counted-1")).toBe(20000000);
  expect(value(revenue, "total")).toBe(value(before[0], "total"));
});
it("uses entered prior-year fund amounts, custom percentages and manual salary splits once", () => {
  const input = revenueExportFixture();
  input.data.goal.fixedContributions[0].conservativeCents = 0; input.data.goal.fixedContributions[0].highEndCents = 20000000;
  input.data.goal.comparisonPercentages = { rates: { tax: { conservativeBps: 5000, highEndBps: 12000 }, cash: { conservativeBps: 6000, highEndBps: 15000 } } };
  input.pledgeData.snapshot.fundTotals[0] = { fundName: "Impact", countableCents: 20000000, manualSalaryCents: 4000000, manualRevenueCents: 16000000, automaticCents: 0 };
  const [revenue, salary] = reconciles(input);
  expect(REVENUE_SCENARIOS.map(scenario => value(revenue, "counted-1", scenario))).toEqual([20000000, 30000000, 40000000]);
  expect(value(salary, "pledged-subtotal")).toBe(4000000);
});
it.each(["cash", "pledges", "opportunities", "savings", "history"])("holds incomplete totals when %s is unavailable, preserving known amounts", key => {
  const input = revenueExportFixture();
  if (key === "cash") input.cashData = null;
  if (key === "pledges") input.pledgeData = null;
  if (key === "opportunities") input.opportunityForecast = null;
  if (key === "savings") input.data.savings = null;
  if (key === "history") input.samePeriodData.cash.snapshot = null;
  const [group] = reconciles(input);
  expect(value(group, "total")).toBeNull();
  if (key === "history" || key === "pledges") expect(value(group, "pledged-0")).toBeNull();
  if (key === "opportunities") expect(value(group, "covered")).toBe(91000000);
});
it("retains signed refunds, zero amounts and a real above-goal balance", () => {
  const input = revenueExportFixture();
  input.cashData.snapshot.receivedCents = -10000000;
  input.cashData.snapshot.groups = [{ key: "impact", receivedCents: 0 }, { key: "other", receivedCents: -10000000 }];
  input.data.goal.cents = 100000;
  const [group] = reconciles(input);
  expect(value(group, "counted-0")).toBe(-10000000);
  expect(value(group, "remaining")).toBe(0); expect(value(group, "above")).toBeGreaterThan(0);
});
it("keeps legacy no-history and no-salary reports readable", () => {
  const input = revenueExportFixture(); input.samePeriodData = undefined; input.data.goal.salaryGoal = null;
  const groups = reconciles(input);
  expect(groups).toHaveLength(1);
  expect(groups[0].rows.filter(row => row.section === "projected" && row.kind === "line")).toHaveLength(2);
});
it("holds wrong-year and inconsistent totals instead of inventing a reconciled figure", () => {
  const [old] = reconciles(revenueExportFixture(), new Date("2027-08-01"));
  expect(value(old, "total")).toBeNull();
  const { config, goal, expected } = statementFixture();
  goal.budgetCashCents += 1;
  const [group] = revenueFundingStatement(config, goal, expected);
  expect(value(group, "counted-subtotal")).toBeNull(); expect(value(group, "total")).toBeNull();
});
it("adds contingency once to each goal and scenario, preserves the main plan, and reconciles sources and gaps", () => {
  const { config, goal, expected } = statementFixture();
  const groups = revenueFundingStatement(config, goal, expected), before = structuredClone(groups);
  const ledger = contingencyFixture([contingencyEntry, { ...contingencyEntry, key: "campaign", goal: "salary", cents: 200000, conservativeCents: 0, highEndCents: 300000 }]);
  const view = contingencyFundingStatement(groups, ledger, config.startsOn);
  for (const [index, group] of view.entries()) for (const scenario of REVENUE_SCENARIOS) {
    const excess = Math.max(0, value(groups[1], "total", scenario) + ledger.totals.salary[scenario] - groups[1].targetCents);
    expect(value(group, "total", scenario)).toBe(value(groups[index], "total", scenario) + ledger.totals[group.key][scenario] + (index ? -excess : excess));
    for (const row of group.rows.filter(row => row.components))
      expect(row.components.reduce((sum, key) => sum + value(group, key, scenario), 0)).toBe(row.values[scenario]);
    expect(group.rows.filter(row => row.kind === "line").reduce((sum, row) => sum + row.values[scenario], 0)).toBe(value(group, "total", scenario));
    expect(value(group, "remaining", scenario) - value(group, "above", scenario)).toBe(group.targetCents - value(group, "total", scenario));
    expect(value(group, "covered", scenario)).toBe(value(groups[index], "covered", scenario));
  }
  expect(groups).toEqual(before);
});
it.each([null, { activeFiscalYear: false }, { period: { startsOn: "2025-07-01" }, activeFiscalYear: true, entries: [] }])("does not show unavailable contingency as zero: %j", ledger => {
  const { config, goal, expected } = statementFixture();
  const groups = revenueFundingStatement(config, goal, expected);
  for (const group of contingencyFundingStatement(groups, ledger, config.startsOn)) {
    expect(value(group, "total")).toBeNull(); expect(value(group, "contingency")).toBeNull();
    expect(value(group, "without-contingency")).not.toBeNull(); expect(value(group, "remaining")).toBeNull();
  }
});
it("excludes archived entries and keeps a known zero distinct from an unavailable main total", () => {
  const { config, goal, expected } = statementFixture();
  const groups = revenueFundingStatement(config, goal, expected);
  const empty = contingencyFundingStatement(groups, contingencyFixture([{ ...contingencyEntry, archived: true }]), config.startsOn);
  expect(value(empty[0], "total")).toBe(value(groups[0], "total")); expect(value(empty[0], "contingency")).toBe(0);
  groups[0].rows.find(row => row.key === "total").values.expected = null;
  const unavailable = contingencyFundingStatement(groups, contingencyFixture(), config.startsOn);
  expect(value(unavailable[0], "total")).toBeNull(); expect(value(unavailable[0], "contingency")).toBe(100000);
});
