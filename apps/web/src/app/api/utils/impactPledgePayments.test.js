// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: vi.fn(() => { throw new Error("Live SQL forbidden"); }) }));
import { BUDGET_CASH_CACHE_KEY, publicBudgetCashState, refreshBudgetCash, saveImpactAllocation } from "./fyBudgetCash";
import { BUDGET_PLEDGE_CACHE_KEY } from "./fyBudgetPledges";
import { defaultBudgetFundNames } from "@/utils/fyBudgetCash";
import { createPledgePlan, plannedInstallment } from "@/utils/pledgePlanning";
import { salaryCashAllocation } from "@/utils/unrestrictedRevenueGoal";
import { UNRESTRICTED_GOAL_CONFIG as goal } from "./fyUnrestrictedGoal";

const now = new Date("2026-12-14T17:00:00Z"), user = { id: 5, name: "Staff" };
const key = "2026-07-01:91:4";
const input = { queryId: "31075", queryName: "Cash", confirmed: true, mode: "gift", fundNames: defaultBudgetFundNames(),
  columns: { giftId: "System Record ID", fundId: "Fund System Record ID", fundName: "Fund Description", amount: "Gift Amount" } };
const installment = { scheduledCents: 10000, outstandingCents: 10000, dueDate: "2026-12-31", fundName: input.fundNames.impact };
const plan = { ...createPledgePlan(installment, { conservative: { amount: "50", salaryAmount: "10" },
  expected: { amount: "80", salaryAmount: "30" }, highEnd: { amount: "100", salaryAmount: "60" } }), updatedAt: "2026-11-01T00:00:00Z" };
const split = value => [{ fund_id: "105", amount: { value } }];
function fixture() {
  const pledges = { revision: "p1", source: { queryId: "31076" }, plans: { [key]: structuredClone(plan) },
    snapshot: { period: { startsOn: goal.startsOn, endsOn: goal.endsOn }, rows: [] } };
  const schedule = { pledge_id: "91", installments: [{ id: "4", amount: { value: 100 }, date: installment.dueDate, balance: 100 }] };
  const applications = { pledge_id: "91", pledge_payments: [] };
  const parent = { id: "91", type: "Pledge", constituent_id: "111", balance: { value: 100 }, amount: { value: 100 }, gift_splits: split(100) };
  const gifts = { "91": parent }, rows = ["77,105,Future. Made. Impact Fund,5,2026-12-01,One-Time Gift"];
  function receive(id, amount, day = "2026-12-10") {
    rows.push([id, "105", installment.fundName, amount, day, "Pledge Payment"].join(","));
    gifts[id] = { id, type: "PledgePayment", date: day, amount: { value: amount }, linked_gifts: ["91"], gift_splits: split(amount) };
    applications.pledge_payments.push({ payment_gift_id: id, installment_id: "4", amount_applied: { value: amount } });
    parent.balance.value -= amount;
    schedule.installments[0].balance = parent.balance.value;
  }
  let cash;
  const db = vi.fn(async (strings, ...args) => {
    if (strings[0].includes("SELECT")) {
      const payload = args[0] === BUDGET_PLEDGE_CACHE_KEY ? pledges : cash;
      return payload ? [{ payload: structuredClone(payload) }] : [];
    }
    expect(args).toContain(BUDGET_CASH_CACHE_KEY);
    if (cash && !args.includes(cash.revision)) return [];
    cash = JSON.parse(args.find(v => typeof v === "string" && v.startsWith("{")));
    return [{ report_key: BUDGET_CASH_CACHE_KEY }];
  });
  const transport = {
    metadata: async () => ({ id: "31075", name: "Cash", type: "Gift", select_fields: Object.values(input.columns).map(selected_field_name => ({ query_field: { selected_field_name } })) }),
    execute: async () => ({ queryJobRowCount: rows.length, contentType: "text/csv",
      body: new TextEncoder().encode([[...Object.values(input.columns), "Gift Date", "Gift Type"].join(","), ...rows].join("\n")) }),
    impactRead: vi.fn(async (id, part) => part === "gift" ? gifts[id] : part === "installments" ? schedule : applications),
  };
  const refresh = () => refreshBudgetCash({ input, revision: cash?.revision ?? null, transport, db, now, user });
  const edit = reset => saveImpactAllocation({ revision: cash.revision, operation: reset ? "reset-impact" : "allocate-impact", db, now, user,
    input: { key: "201", reason: "Reviewed", ...(!reset && { revenueAmount: "50", campaignAmount: "40", excludedAmount: "10" }) } });
  return { refresh, edit, receive, rows, schedule, applications, parent, gifts, pledges, read: transport.impactRead };
}
const receipt = (state, id = "201") => state.snapshot.impactGifts.find(item => item.key === id);

describe("Impact Fund pledge payment carryover", () => {
  it("inherits only Expected from a settled installment, counts cash once, and never exposes links to report viewers", async () => {
    const f = fixture(); await f.refresh();
    expect(f.read).not.toHaveBeenCalled();
    f.receive("201", 100);
    f.rows.push(f.rows[1]);
    const state = await f.refresh();
    expect(receipt(state).allocation).toMatchObject({ source: "pledge", installmentKey: key, campaignCents: 3000, revenueCents: 5000, excludedCents: 2000 });
    expect(state.snapshot).toMatchObject({ giftCount: 2, receivedCents: 10500, impactPlan: { manualCents: 10000, reviewCount: 0 } });
    expect(state.snapshot.latestPaymentAt).toBe(now.toISOString());
    expect(salaryCashAllocation(goal, state.snapshot, input.fundNames, { receivedCents: 0 })).toMatchObject({
      impactAllocatedCents: 3500, budgetCashCents: 5000, impactExcludedCents: 2000 });
    expect(state.impactHistory).toMatchObject([{ operation: "inherit-impact", userId: 5 }]);
    expect(JSON.stringify(publicBudgetCashState(state, false))).not.toContain(key);
    expect(f.read.mock.calls).toEqual([["201", "gift"], ["91", "gift"], ["91", "installments"], ["91", "pledgepayments"]]);
    f.pledges.plans = {};
    expect((await f.refresh()).snapshot.impactPlan).toEqual(state.snapshot.impactPlan);
    expect(f.read).toHaveBeenCalledTimes(4);
  });
  it("reconciles partial payments to the unpaid balance, including rounding and the final excluded dollars", async () => {
    const f = fixture(); f.receive("201", 33.33);
    const first = await f.refresh(), remaining = plannedInstallment({ ...installment, outstandingCents: 6667 }, plan);
    const firstSplit = receipt(first).allocation;
    expect(firstSplit.excludedCents).toBe(0);
    expect(firstSplit.campaignCents + remaining.salaryAllocationCents).toBe(3000);
    expect(firstSplit.revenueCents + remaining.revenueAllocationCents).toBe(5000);
    f.receive("203", 10, "2026-12-13"); f.receive("202", 56.67, "2026-12-11");
    const final = await f.refresh();
    expect(receipt(final).allocation).toEqual(firstSplit);
    expect(receipt(final, "202").allocation.excludedCents).toBe(1000);
    expect(receipt(final, "203").allocation.excludedCents).toBe(1000);
    expect(final.snapshot.impactPlan).toMatchObject({ campaignCents: 3000, revenueCents: 5000, excludedCents: 2000 });
    expect(f.read).toHaveBeenCalledTimes(9);
  });
  it("keeps manual changes and deliberate resets through later refreshes", async () => {
    const f = fixture(); f.receive("201", 100); await f.refresh();
    await f.edit(false);
    const manual = await f.refresh();
    expect(receipt(manual).allocation).toMatchObject({ updatedBy: "Staff", campaignCents: 4000, excludedCents: 1000 });
    expect(manual.impactHistory[1].before.value.source).toBe("pledge");
    await f.edit(true);
    const reset = await f.refresh();
    expect(reset.snapshot.impactPlan.manualCents).toBe(0);
    expect(reset.impactHistory).toHaveLength(3);
    expect(f.read).toHaveBeenCalledTimes(4);
  });
  it.each([true, false])("does not silently reapply a plan when an edited receipt returns (reset: %s)", async reset => {
    const f = fixture(); f.receive("201", 100); await f.refresh(); await f.edit(reset);
    const payment = f.rows.pop();
    await f.refresh();
    f.rows.push(payment);
    const state = await f.refresh();
    expect(state.snapshot.impactPlan).toMatchObject({ reviewCount: reset ? 0 : 1, manualCents: 0 });
    expect(f.read).toHaveBeenCalledTimes(4);
  });
  it("also carries a prior single split with an eligibility adjustment", async () => {
    const f = fixture(); f.receive("201", 100);
    f.pledges.plans = {};
    f.pledges.adjustments = { [key]: { ...installment, approvedCents: 6500, excludedCents: 3500 } };
    f.pledges.allocations = { [key]: { ...installment, eligibleCents: 6500, salaryCents: 2500, adjustmentApprovedCents: 6500 } };
    expect(receipt(await f.refresh()).allocation).toMatchObject({ campaignCents: 2500, revenueCents: 4000, excludedCents: 3500 });
  });
  it("leaves a different installment on the same pledge automatic and skips unrelated gifts", async () => {
    const f = fixture(); f.receive("201", 100); f.schedule.installments[0].id = "9";
    f.applications.pledge_payments[0].installment_id = "9";
    f.rows.push("202,106,JU Parents Fund,100,2026-12-10,Pledge Payment");
    expect((await f.refresh()).snapshot.impactPlan).toMatchObject({ manualCents: 0, reviewCount: 0 });
    expect(f.read).not.toHaveBeenCalledWith("202", "gift");
  });
  it.each([
    ["multiple parents", f => f.gifts["201"].linked_gifts.push("92")],
    ["different fund", f => f.parent.gift_splits[0].fund_id = "101"],
    ["multi-fund payment", f => f.gifts["201"].gift_splits.push(...split(20))],
    ["changed terms", f => f.pledges.plans[key].dueDate = "2026-12-30"],
    ["write-off", f => f.gifts["201"].type = "PledgeWriteOff"],
    ["incomplete history", f => f.applications.next_link = "not followed"],
    ["wrong schedule", f => f.schedule.pledge_id = "92"],
    ["incorrect amount", f => f.applications.pledge_payments[0].amount_applied.value = 40],
    ["wrong payment", f => f.applications.pledge_payments[0].payment_gift_id = "99"],
    ["two installments", f => {
      f.schedule.installments[0].amount.value = 50;
      f.schedule.installments.push({ ...f.schedule.installments[0], id: "9" });
      f.applications.pledge_payments[0].amount_applied.value = 50;
      f.applications.pledge_payments.push({ ...f.applications.pledge_payments[0], installment_id: "9" });
    }],
  ])("flags %s instead of guessing or changing gross cash", async (_, change) => {
    const f = fixture(); f.receive("201", 100); change(f);
    const state = await f.refresh();
    expect(state.snapshot).toMatchObject({ receivedCents: 10500, impactPlan: { reviewCount: 1, manualCents: 0 } });
    expect(receipt(state)).toMatchObject({ needsReview: true, pendingPledge: true });
  });
  it("pauses on a provider failure, retries next refresh and holds a subsequently changed payment for review", async () => {
    const f = fixture(); f.receive("201", 100);
    f.read.mockRejectedValueOnce(new Error("private details"));
    const first = await f.refresh();
    expect(JSON.stringify(first)).not.toContain("private details");
    expect(receipt(first).needsReview).toBe(true);
    expect(f.read).toHaveBeenCalledTimes(1);
    expect(receipt(await f.refresh()).allocation.source).toBe("pledge");
    f.rows[1] = f.rows[1].replace(",100,", ",90,");
    expect((await f.refresh()).snapshot.impactPlan).toMatchObject({ reviewCount: 1, manualCents: 0 });
    expect(f.read).toHaveBeenCalledTimes(5);
  });
  it("does not publish a plan revised during NXT checks", async () => {
    const f = fixture(); f.receive("201", 100);
    f.read.mockImplementationOnce(async id => { f.pledges.revision = "p2"; return f.gifts[id]; });
    await expect(f.refresh()).rejects.toMatchObject({ status: 409 });
  });
  it("holds subsequent payments on the same installment when an earlier application is ambiguous", async () => {
    const f = fixture(); f.receive("201", 70); f.receive("202", 30, "2026-12-12");
    f.gifts["201"].linked_gifts = [];
    expect((await f.refresh()).snapshot.impactPlan).toMatchObject({ reviewCount: 2, manualCents: 0 });
    f.gifts["201"].linked_gifts = ["91"];
    expect((await f.refresh()).snapshot.impactPlan).toMatchObject({ reviewCount: 0, manualCents: 10000, excludedCents: 2000 });
  });
  it("stops extra NXT reads at the limit and picks up only pending payments next time", async () => {
    const f = fixture();
    for (let n = 0; n < 25; n++) f.receive(String(201 + n), 4, "2026-12-12");
    const first = await f.refresh();
    expect(f.read).toHaveBeenCalledTimes(24);
    expect(first.snapshot.impactPlan.reviewCount).toBe(4);
    expect((await f.refresh()).snapshot.impactPlan).toMatchObject({ reviewCount: 0, manualCents: 10000, excludedCents: 2000 });
    expect(f.read).toHaveBeenCalledTimes(31);
  });
});
