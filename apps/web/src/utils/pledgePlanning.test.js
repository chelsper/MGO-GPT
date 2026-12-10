// @vitest-environment node
import { expect, it } from "vitest";
import { createPledgePlan, plannedInstallment, pledgePlanningTotals, pledgeScenarioSnapshot, replacePledgePlanningRow, restorePledgeSettings, PLEDGE_SCENARIOS } from "./pledgePlanning";
import { allocatedInstallment, countableInstallment } from "./pledgeGoalAllocation";
const row = { key: "1:11", fundName: "Example Fund", dueDate: "2027-01-01", scheduledCents: 100000, outstandingCents: 100000 };
const draft = () => ({ conservative: { amount: "400", salaryAmount: "100" }, expected: { amount: "600", salaryAmount: "300" }, highEnd: { amount: "1000", salaryAmount: "100" } });
const saved = () => createPledgePlan(row, draft());
const legacy = value => allocatedInstallment(countableInstallment(value), null);
it("keeps independent splits and exact totals without mutating source records", () => {
  const source = legacy(row), before = structuredClone(source), next = plannedInstallment(source, saved());
  expect(source).toEqual(before);
  expect(next.planningScenarios).toEqual({ conservative: { countableCents: 40000, salaryAllocationCents: 10000, revenueAllocationCents: 30000 },
    expected: { countableCents: 60000, salaryAllocationCents: 30000, revenueAllocationCents: 30000 },
    highEnd: { countableCents: 100000, salaryAllocationCents: 10000, revenueAllocationCents: 90000 } });
  expect(next.countableCents).toBe(60000);
});
it.each(["", "-1", "1e3", "$1,000", "1.001", "Infinity", 100, "99999999999999"])("rejects invalid amount %j", value => {
  const scenarios = draft(); scenarios.expected.amount = value;
  expect(() => createPledgePlan(row, scenarios)).toThrow();
});
it.each([
  value => { value.expected.amount = "1001"; }, value => { value.expected.salaryAmount = "601"; },
  value => { value.conservative.amount = "601"; }, value => { value.highEnd.amount = "599"; },
  value => { delete value.expected; }, value => { value.extra = value.expected; }, value => { value.expected.userId = "1"; },
  value => { value.expected.salaryAmount = "-1"; }, value => { value.expected.salaryAmount = ""; },
])("rejects excessive, inverted, missing or forged scenario inputs", edit => {
  const scenarios = draft(); edit(scenarios); expect(() => createPledgePlan(row, scenarios)).toThrow();
});
it("supports all-zero plans without division by zero and does not assume a campaign split", () => {
  const values = Object.fromEntries(PLEDGE_SCENARIOS.map(key => [key, { amount: "0", salaryAmount: "0" }]));
  const next = plannedInstallment(legacy(row), createPledgePlan(row, values));
  for (const scenario of Object.values(next.planningScenarios)) expect(scenario).toEqual({ countableCents: 0, salaryAllocationCents: 0, revenueAllocationCents: 0 });
  delete values.expected.salaryAmount; expect(() => createPledgePlan(row, values)).toThrow();
});
it("preserves excluded dollars and scenario-specific ratios as payments reduce balances, with exact cents", () => {
  const next = plannedInstallment(legacy({ ...row, outstandingCents: 70001 }), saved());
  expect(next.planningScenarios.conservative).toEqual({ countableCents: 10001, salaryAllocationCents: 2500, revenueAllocationCents: 7501 });
  expect(next.planningScenarios.expected).toEqual({ countableCents: 30001, salaryAllocationCents: 15001, revenueAllocationCents: 15000 });
  expect(next.planningScenarios.highEnd).toEqual({ countableCents: 70001, salaryAllocationCents: 7000, revenueAllocationCents: 63001 });
  const paid = plannedInstallment(legacy({ ...row, outstandingCents: 1 }), saved());
  expect(paid.countableCents).toBe(0); expect(paid.planningScenarios.highEnd.countableCents).toBe(1);
  expect(plannedInstallment(legacy({ ...row, outstandingCents: 110000 }), saved()).countableCents).toBe(60000);
});
it.each([{ dueDate: "2027-02-01" }, { fundName: "Different fund" }, { scheduledCents: 200000 }])("holds all scenarios for changed pledge details %j", patch => {
  const next = plannedInstallment(legacy({ ...row, ...patch }), saved());
  expect(next.plan.needsReview).toBe(true);
  expect(Object.values(next.planningScenarios).every(item => item.countableCents === 0)).toBe(true);
});
it.each([{}, { expected: null }, { conservative: { approvedCents: -1, excludedCents: 0, salaryCents: 0 } }])("holds malformed saved plans without crashing", scenarios => {
  const next = plannedInstallment(legacy(row), { ...saved(), scenarios });
  expect(next.plan.needsReview).toBe(true); expect(next.countableCents).toBe(0);
});
it("keeps legacy automatic totals in every scenario and restores prior settings when a plan is removed", () => {
  const base = legacy(row);
  for (const key of PLEDGE_SCENARIOS) expect(pledgePlanningTotals([base], key).fundTotals[0]).toEqual({ fundName: row.fundName,
    countableCents: 100000, manualSalaryCents: 0, manualRevenueCents: 0, automaticCents: 100000 });
  const adjusted = countableInstallment(row, { ...row, approvedCents: 50000, excludedCents: 50000 });
  const allocated = allocatedInstallment(adjusted, { ...row, salaryCents: 10000, eligibleCents: 50000, adjustmentApprovedCents: 50000 });
  expect(restorePledgeSettings(plannedInstallment(allocated, saved()))).toEqual(allocated);
});
it("applies preview deltas to all complete scenario totals, retaining unseen funds and monthly totals", () => {
  const before = legacy(row), other = legacy({ ...row, key: "2:22", fundName: "Other", outstandingCents: 10001 });
  const snapshot = { outstandingCents: 110001, ...pledgePlanningTotals([before, other]) };
  const after = plannedInstallment(before, saved()), replaced = replacePledgePlanningRow(snapshot, before, after);
  for (const key of PLEDGE_SCENARIOS) expect(replaced.scenarios[key]).toEqual(pledgePlanningTotals([after, other], key));
  const removed = replacePledgePlanningRow(replaced, after, restorePledgeSettings(after));
  for (const key of PLEDGE_SCENARIOS) expect(removed.scenarios[key]).toEqual(pledgePlanningTotals([before, other], key));
});
it("does not substitute missing scenario totals with zero or Expected", () => {
  expect(pledgeScenarioSnapshot({ countableCents: 5000, scenarios: {} }, "conservative").countableCents).toBeNull();
  expect(() => replacePledgePlanningRow({ fundTotals: [] }, legacy(row), plannedInstallment(legacy(row), saved()))).toThrow();
  expect(() => replacePledgePlanningRow({ ...pledgePlanningTotals([legacy(row)]), countableCents: null }, legacy(row), plannedInstallment(legacy(row), saved()))).toThrow();
});
it("holds inconsistent saved approvals and invalid balances rather than calculating misleading amounts", () => {
  const plan = saved(); plan.scenarios.expected.excludedCents = 0;
  expect(plannedInstallment(legacy(row), plan).plan.needsReview).toBe(true);
  expect(plannedInstallment({ ...row, outstandingCents: null }, saved()).countableCents).toBe(0);
});
