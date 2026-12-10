// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: () => { throw new Error("Live SQL forbidden"); } }));
import { publicBudgetPledgeState, savePledgePlan, savePledgeAdjustment, savePledgeAllocation } from "./fyBudgetPledges";
import { revenuePreviewFixture } from "../../../../test/fixtures/revenuePreview.mjs";
import { revenueChangePreview, previewGoalTotals } from "@/utils/revenueChangePreview";
import { createPledgePlan, PLEDGE_SCENARIOS } from "@/utils/pledgePlanning";
const user = { id: 7, name: "Fictional Administrator" }, reason = "Reviewed eligible portions";
const scenarios = { conservative: { amount: "80000", salaryAmount: "10000" }, expected: { amount: "100000", salaryAmount: "40000" }, highEnd: { amount: "200000", salaryAmount: "20000" } };
function fixture() {
  const sources = revenuePreviewFixture();
  let stored = { revision: sources.pledgeData.revision, snapshot: { ...sources.pledgeData.snapshot, rows: sources.pledgeData.rows }, job: null };
  const db = vi.fn(async (strings, ...args) => {
    if (strings[0].startsWith("SELECT")) return [{ payload: structuredClone(stored) }];
    stored = JSON.parse(args[0]); return [{ report_key: "saved" }];
  });
  return { sources, state: () => stored, db, user, now: sources.now, revision: stored.revision, operation: "plan", input: { key: "1:11", scenarios, reason } };
}
it("saves all scenarios atomically with audit history and restores earlier settings", async () => {
  const f = fixture(), state = f.state(), key = `${f.sources.config.startsOn}:1:11`;
  const before = publicBudgetPledgeState(state), saved = await savePledgePlan(f), view = publicBudgetPledgeState(saved);
  expect(saved.plans[key].scenarios.expected).toMatchObject({ approvedCents: 10000000, salaryCents: 4000000 });
  expect(saved.adjustmentHistory[0]).toMatchObject({ operation: "plan", by: user.name, reason });
  expect(view.snapshot.countableCents).toBe(20000000); expect(view.snapshot.planCount).toBe(1);
  expect(f.db).toHaveBeenCalledTimes(2);
  await expect(savePledgePlan(f)).rejects.toMatchObject({ status: 409 });
  const reset = await savePledgePlan({ ...f, revision: saved.revision, operation: "reset-plan", input: { key: "1:11", reason } });
  expect(publicBudgetPledgeState(reset).snapshot).toEqual(before.snapshot);
  expect(reset.adjustmentHistory).toHaveLength(2); expect(reset.plans[key]).toBeUndefined();
});
it.each(["plan", "reset-plan"])("matches the before-save preview for %s across both goals and all scenarios", async operation => {
  const f = fixture(), key = `${f.sources.config.startsOn}:1:11`;
  if (operation === "reset-plan") f.state().plans = { [key]: createPledgePlan(f.state().snapshot.rows[0], scenarios) };
  f.sources.pledgeData = publicBudgetPledgeState(f.state());
  f.sources.pledgeData.rows = f.sources.pledgeData.rows.slice(0, 1);
  const preview = revenueChangePreview(f.sources, { kind: "pledge", operation, key: "1:11", revision: f.revision, scenarios });
  const saved = await savePledgePlan({ ...f, operation, input: { key: "1:11", reason, ...(operation === "plan" ? { scenarios } : {}) } });
  const after = previewGoalTotals({ ...f.sources, pledgeData: publicBudgetPledgeState(saved) });
  expect(preview.error).toBeUndefined(); expect(preview.proposed).toEqual(after);
  expect(after.unrestricted.projectedCents).not.toBeNull(); expect(after.salary.projectedCents).not.toBeNull();
  if (operation === "plan") {
    expect(after.salary.conservativeCents).not.toBe(after.salary.highEndCents);
    expect(after.unrestricted.conservativeCents).not.toBe(after.unrestricted.highEndCents);
    expect(after.unrestricted.countedCents).toBe(preview.current.unrestricted.countedCents);
    expect(after.salary.countedCents).toBe(preview.current.salary.countedCents);
  }
});
it("updates every scenario when another installment uses an older amount adjustment", async () => {
  const f = fixture(); const saved = await savePledgePlan(f);
  f.sources.pledgeData = publicBudgetPledgeState(saved);
  const preview = revenueChangePreview(f.sources, { kind: "pledge", operation: "adjust", key: "2:22", revision: saved.revision, amount: "50000" });
  const next = await savePledgeAdjustment({ ...f, revision: saved.revision, operation: "adjust", input: { key: "2:22", amount: "50000", reason } });
  expect(preview.proposed).toEqual(previewGoalTotals({ ...f.sources, pledgeData: publicBudgetPledgeState(next) }));
});
it.each(["adjust", "allocate"])("blocks old %s controls from invisibly changing a planned installment", async operation => {
  const f = fixture(), saved = await savePledgePlan(f);
  const method = operation === "adjust" ? savePledgeAdjustment : savePledgeAllocation;
  await expect(method({ ...f, revision: saved.revision, operation, input: { key: "1:11", reason, ...(operation === "adjust" ? { amount: "0" } : { salaryAmount: "0" }) } })).rejects.toMatchObject({ status: 409 });
  expect(f.state()).toEqual(saved);
});
it.each(["job", "year", "revision", "missing-row", "reason", "over-balance", "unknown-field"])("rejects %s without writes", async problem => {
  const f = fixture();
  if (problem === "job") f.state().job = {};
  if (problem === "year") f.state().snapshot.period = { startsOn: "2025-07-01", endsOn: "2026-06-30" };
  if (problem === "revision") f.revision = "old";
  if (problem === "missing-row") f.input.key = "missing";
  if (problem === "reason") f.input.reason = "";
  if (problem === "over-balance") f.input.scenarios = { ...scenarios, highEnd: { amount: "200001", salaryAmount: "0" } };
  if (problem === "unknown-field") f.input.userId = 999;
  await expect(savePledgePlan(f)).rejects.toThrow(); expect(f.db).toHaveBeenCalledTimes(1);
});
it("aggregates all rows before search and pagination and marks changed plans for review", async () => {
  const f = fixture(); const saved = await savePledgePlan(f);
  for (let i = 3; i <= 60; i++) saved.snapshot.rows.push({ ...saved.snapshot.rows[1], key: `${i}:1`, giftId: String(i) });
  const all = publicBudgetPledgeState(saved, { exportAll: true }), filtered = publicBudgetPledgeState(saved, { search: "Split" });
  expect(all.rows).toHaveLength(60); expect(publicBudgetPledgeState(saved).rows).toHaveLength(50);
  expect(filtered.rows).toHaveLength(1); expect(filtered.snapshot).toEqual(all.snapshot);
  saved.snapshot.rows[0].fundName = "Changed fund";
  const held = publicBudgetPledgeState(saved);
  expect(held.snapshot.plansNeedingReview).toBe(1);
  for (const key of PLEDGE_SCENARIOS) expect(held.snapshot.scenarios[key].countableCents).toBe(all.snapshot.scenarios[key].countableCents - all.rows[0].planningScenarios[key].countableCents);
});
