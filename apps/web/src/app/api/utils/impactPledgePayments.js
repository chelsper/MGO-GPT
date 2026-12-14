import { normalizeBudgetFundName } from "@/utils/fyBudgetCash";
import { BUDGET_PLEDGE_QUERY_ID } from "@/utils/fyBudgetPledges";
import { revenueError } from "@/utils/fyRevenueGoals";
import { allocatedInstallment, countableInstallment } from "@/utils/pledgeGoalAllocation";
import { plannedInstallment } from "@/utils/pledgePlanning";
import { moneyCents, normalizeApplications, normalizeInstallments, normalizePaymentGift, normalizePledge, pledgeDataError } from "@/utils/pledgePayments";
import { getStandingsPeriods, isInStandingsPeriod } from "@/utils/standingsPeriods";
import { readBudgetPledgeState } from "./fyBudgetPledges";
import { UNRESTRICTED_GOAL_CONFIG as goal } from "./fyUnrestrictedGoal";

export const isImpactPayment = row => /^pledge[ -]?payment$/i.test(row.type || "");
const maxReads = 24, checkWindowMs = 35000;
const isImpact = name => normalizeBudgetFundName(name) === normalizeBudgetFundName(goal.salaryGoal.fundName);
const check = valid => { if (!valid) throw pledgeDataError("unverified_split"); };

function verifyFund(gift, fundId, cents, splitId) {
  const parts = gift?.gift_splits;
  check(Array.isArray(parts) && parts.length === 1 && String(parts[0]?.fund_id) === fundId &&
    (!splitId || String(parts[0].id) === splitId) && moneyCents(parts[0].amount?.value) === cents);
}

function complete(response, field, id) {
  const items = response?.[field];
  check(String(response?.pledge_id) === id && Array.isArray(items) && !response.next_link && !response.nextLink && !response.next &&
    (response.count == null || Number(response.count) === items.length));
  return response;
}

async function verifyPledge(read, id) {
  const gift = await read(id, "gift");
  const pledge = normalizePledge(gift, id);
  const schedule = complete(await read(id, "installments"), "installments", id);
  const installments = normalizeInstallments(schedule, pledge);
  check(installments.reduce((n, item) => n + BigInt(item.amountCents), 0n) === BigInt(pledge.totalCents));
  const payments = complete(await read(id, "pledgepayments"), "pledge_payments", id);
  const applications = normalizeApplications(payments, id, installments);
  return { gift, pledge, installments, applications };
}

// Use the drop in the saved Expected plan, not a second calculation of its
// percentages. This also preserves the last cent across partial payments.
function paymentSplit(state, key, installment, beforeCents, cents) {
  const plan = state.plans?.[key], allocation = state.allocations?.[key], adjustment = state.adjustments?.[key];
  const saved = plan || allocation;
  if (!saved) return null;
  check(isImpact(saved.fundName) && isInStandingsPeriod(installment.date, goal));
  const expected = plan?.scenarios?.expected;
  const basis = plan ? expected?.approvedCents + expected?.excludedCents : allocation.eligibleCents + (adjustment?.excludedCents ?? 0);
  check(Number.isSafeInteger(basis) && basis <= installment.amountCents && beforeCents <= basis);
  function remaining(outstandingCents) {
    const row = { dueDate: installment.date, scheduledCents: installment.amountCents, fundName: saved.fundName, outstandingCents };
    const value = plan ? plannedInstallment(row, plan) : allocatedInstallment(countableInstallment(row, adjustment), allocation);
    check(!value.plan?.needsReview && !value.allocation?.needsReview);
    return value;
  }
  const before = remaining(beforeCents), after = remaining(beforeCents - cents);
  return { campaignCents: before.salaryAllocationCents - after.salaryAllocationCents,
    revenueCents: before.revenueAllocationCents - after.revenueAllocationCents,
    excludedCents: cents - (before.countableCents - after.countableCents),
    source: "pledge", installmentKey: key, dueDate: installment.date, planUpdatedAt: saved.updatedAt,
    reason: plan ? "Expected pledge plan" : "Saved pledge split" };
}

// Only new receipts (or unverified reads) are eligible. A saved override,
// including a deliberate reset to automatic, always takes precedence.
export async function carryImpactPayments({ rows, candidates: incoming, transport, db, now }) {
  const candidates = incoming.filter(row => row.cents > 0 && isImpactPayment(row) && !row.allocation && !row.needsReview);
  if (!candidates.length || getStandingsPeriods(now).fiscalYear.startsOn !== goal.startsOn) return rows;
  const state = await readBudgetPledgeState(db);
  if (state.source?.queryId !== BUDGET_PLEDGE_QUERY_ID || state.snapshot?.period?.startsOn !== goal.startsOn ||
      state.snapshot.period.endsOn !== goal.endsOn) return rows;
  // Saved plans survive settlement even when the unpaid query no longer
  // returns the installment. Never match a payment by name or amount.
  const parents = new Set();
  for (const [key, saved] of Object.entries({ ...state.allocations, ...state.plans })) {
    const [start, id] = key.split(":");
    if (start === goal.startsOn && isImpact(saved.fundName)) parents.add(id);
  }
  if (!parents.size) return rows;
  const results = new Map(), verified = new Map(), pending = new Set(candidates.map(row => row.giftId));
  const balances = new Map(), failed = new Set();
  const started = Date.now();
  let reads = 0, paused = false;
  async function read(id, section) {
    check(!paused && reads++ < maxReads && Date.now() - started < checkWindowMs);
    try { return await transport.impactRead(id, section); }
    catch (error) { paused = true; throw error; }
  }
  // Cash rows are newest first. Apply new payments to each balance oldest
  // first, without counting previously handled applications a second time.
  for (const row of candidates.reverse()) {
    try {
      check(isInStandingsPeriod(row.date, goal));
      const payment = await read(row.giftId, "gift");
      check(payment?.type === "PledgePayment" && normalizePaymentGift(payment, row.giftId).date === row.date &&
        moneyCents(payment.amount?.value) === row.cents && Array.isArray(payment.linked_gifts) && payment.linked_gifts.length === 1);
      verifyFund(payment, row.fundId, row.cents, row.splitId);
      const id = String(payment.linked_gifts[0]);
      check(/^[1-9]\d{0,18}$/.test(id) && id !== row.giftId);
      if (!parents.has(id)) continue;
      if (!verified.has(id)) verified.set(id, verifyPledge(read, id));
      const { gift, pledge, installments, applications } = await verified.get(id);
      verifyFund(gift, row.fundId, pledge.totalCents);
      const links = applications.filter(a => a.giftId === row.giftId);
      check(links.length === 1 && links[0].amountCents === row.cents);
      const item = installments.find(i => i.id === links[0].installmentId);
      const key = `${goal.startsOn}:${id}:${item.id}`;
      const applied = applications.filter(a => a.installmentId === item.id);
      // A second payment must not consume the share of an unverified first payment.
      check(!applied.some(a => failed.has(a.giftId)));
      if (!balances.has(key)) {
        check(applied.reduce((n, a) => n + BigInt(a.amountCents), BigInt(item.balanceCents)) === BigInt(item.amountCents));
        balances.set(key, applied.reduce((n, a) => n + (pending.has(a.giftId) ? a.amountCents : 0), item.balanceCents));
      }
      const before = balances.get(key);
      check(before >= row.cents);
      const allocation = paymentSplit(state, key, item, before, row.cents);
      balances.set(key, before - row.cents);
      if (allocation) results.set(row.key, { ...row, allocation: { ...allocation, updatedAt: now.toISOString() } });
    } catch (error) {
      if (!paused && !error.pledgeCode) throw error;
      failed.add(row.giftId);
      results.set(row.key, { ...row, needsReview: true, pendingPledge: true });
    }
  }
  if ([...results.values()].some(row => row.allocation)) {
    const latest = await readBudgetPledgeState(db);
    if (state.revision !== latest.revision) throw revenueError("Pledge plans changed. Refresh cash totals again.", 409);
  }
  return rows.map(row => results.get(row.key) || row);
}
