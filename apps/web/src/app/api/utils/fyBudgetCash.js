import { randomUUID } from "node:crypto";
import { installmentDate } from "@/utils/fyBudgetPledges";
import { UNRESTRICTED_GOAL_CONFIG } from "./fyUnrestrictedGoal";
import { adjustmentAmount, adjustmentAudit, adjustmentReason } from "./fyRevenueAdjustments";
import { impactSnapshot, setImpactSplit } from "@/utils/impactGiftAllocations";
import { carryImpactPayments, isImpactPayment } from "./impactPledgePayments";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { revenueSourceChange } from "@/utils/revenueSourceChange";
import sql from "./sql";
import { decodeResult, visitResultCsv } from "./dashboardQueryResults";
import { centsFromText, inspectRevenueQuery, publicRevenueState, publishRevenueState, readRevenueState, REVENUE_LIMITS } from "./fyRevenueGoals";
import { revenueError } from "@/utils/fyRevenueGoals";
import { BUDGET_CASH_GROUPS, BUDGET_CASH_QUERY_ID, budgetFundGroup, normalizeBudgetFundName, suggestBudgetColumns, validateBudgetCashSource } from "@/utils/fyBudgetCash";

export const BUDGET_CASH_CACHE_KEY = "report:fy-revenue-goals:budget-cash:v1";
export const readBudgetCashState = (db = sql) => readRevenueState(db, BUDGET_CASH_CACHE_KEY);
export function inspectBudgetCashQuery(query, source) {
  const metadata = inspectRevenueQuery(query, source, BUDGET_CASH_QUERY_ID);
  return { ...metadata, suggested: suggestBudgetColumns(metadata.fields, source?.mode || "gift") };
}
function safeCents(value) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw revenueError("A budget cash total exceeds the supported reporting range.", 422);
  return result;
}

export function aggregateBudgetCashCsv(content, source, expectedRows) {
  if (!Number.isSafeInteger(expectedRows) || expectedRows < 0 || expectedRows > REVENUE_LIMITS.rows)
    throw revenueError("A verified completed row count is required. Previous budget cash totals are unchanged.", 422);
  const entries = new Map(), gifts = new Set(), funds = new Map(), splitGifts = new Map();
  const impact = new Map();
  let donorIndex, dateIndex, typeIndex;
  let total = 0n;
  const { rowCount } = visitResultCsv(content, { maxRows: REVENUE_LIMITS.rows,
    onHeaders(headers) {
      const names = headers.map(name => name.trim().toLowerCase().replace(/[_./> -]+/g, " "));
      const column = (...aliases) => aliases.map(alias => names.indexOf(alias)).find(index => index >= 0);
      donorIndex = column("constituent name", "donor name", "name");
      dateIndex = column("gift date", "gift information gift date", "date");
      typeIndex = column("gift type", "gift information gift type");
      if (Object.values(source.columns).some(name => !headers.includes(name))) throw revenueError("A mapped budget cash column is missing. Reload query fields; previous totals are unchanged.", 422);
    },
    onRow(row, headers) {
      const value = key => row[headers.indexOf(source.columns[key])]?.trim() || "";
      const giftId = value("giftId"), fundId = value("fundId"), splitId = source.mode === "split" ? value("splitId") : null;
      if ([giftId, fundId, ...(splitId !== null ? [splitId] : [])].some(id => !/^[1-9]\d{0,18}$/.test(id))) throw revenueError("Each row needs valid gift, fund, and (in split mode) split system IDs.", 422);
      if (splitId !== null) {
        if (splitGifts.has(splitId) && splitGifts.get(splitId) !== giftId) throw revenueError("A gift split is linked to conflicting gift IDs. Previous totals are unchanged.", 422);
        splitGifts.set(splitId, giftId);
      }
      const name = value("fundName");
      if (!name || name.length > 250) throw revenueError("Each budget cash row needs a readable fund name.", 422);
      const amount = centsFromText(value("amount"));
      const existingFund = funds.get(fundId);
      if (existingFund && normalizeBudgetFundName(existingFund.name) !== normalizeBudgetFundName(name)) throw revenueError(`Fund ${fundId} has conflicting names. Previous totals are unchanged.`, 422);
      const key = splitId === null ? giftId : `${giftId}:${splitId}`;
      if (normalizeBudgetFundName(name) === normalizeBudgetFundName(UNRESTRICTED_GOAL_CONFIG.salaryGoal.fundName) &&
          budgetFundGroup(name, source.fundNames) === "impact") {
        const details = { donor: row[donorIndex]?.trim().slice(0, 200) || null,
          date: installmentDate(row[dateIndex]) || null, type: row[typeIndex]?.trim().slice(0, 100) || null };
        const prior = impact.get(key);
        // Display data never determines identity. Suppress conflicting optional values on repeated rows.
        if (prior) {
          for (const field of Object.keys(details)) if (prior[field] !== details[field]) prior[field] = null;
        } else impact.set(key, { key, giftId, splitId, fundId, cents: amount, ...details });
      }
      const previous = entries.get(key);
      if (previous) {
        if (previous.fundId !== fundId || previous.amount !== amount)
          throw revenueError(source.mode === "gift" ? `Gift ${giftId} has multiple funds or conflicting amounts. Switch to fund-split outputs so its whole amount is not counted repeatedly.` : `Gift split ${splitId} has conflicting funds or amounts. Previous totals are unchanged.`, 422);
        return;
      }
      entries.set(key, { fundId, amount }); gifts.add(giftId);
      const fund = existingFund || { id: fundId, name, cents: 0n, gifts: new Set() };
      fund.cents += BigInt(amount); fund.gifts.add(giftId); funds.set(fundId, fund);
      if (funds.size > 2000) throw revenueError("The query returned more than 2,000 funds; no partial totals were saved.", 422);
      total += BigInt(amount);
    },
  });
  if (rowCount !== expectedRows) throw revenueError("The budget cash download count does not match the completed query. Previous totals are unchanged.", 422);
  const groups = BUDGET_CASH_GROUPS.map(group => ({ ...group, cents: 0n, fundCount: 0 }));
  const fundRows = [...funds.values()].map(fund => {
    const groupKey = budgetFundGroup(fund.name, source.fundNames), group = groups.find(item => item.key === groupKey);
    group.cents += fund.cents; group.fundCount++;
    return { id: fund.id, name: fund.name, groupKey, receivedCents: safeCents(fund.cents), giftCount: fund.gifts.size };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const receivedCents = safeCents(total);
  const impactGifts = [...impact.values()].sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.key.localeCompare(b.key, "en", { numeric: true }));
  return { receivedCents, giftCount: gifts.size, allocationCount: entries.size, rawRows: rowCount, duplicateRows: rowCount - entries.size,
    impactGifts, impactPeriod: UNRESTRICTED_GOAL_CONFIG.startsOn,
    groups: groups.map(({ cents, ...group }) => ({ ...group, receivedCents: safeCents(cents) })), funds: fundRows };
}

export async function refreshBudgetCash({ input, revision, user, transport, db = sql, now = new Date() }) {
  const source = validateBudgetCashSource(input);
  const before = await readBudgetCashState(db);
  if (revision !== before.revision) throw revenueError("Budget cash totals changed. Reload before refreshing.", 409);
  inspectBudgetCashQuery(await transport.metadata(), source);
  const result = await transport.execute();
  const snapshot = aggregateBudgetCashCsv(decodeResult(result, { maxBytes: REVENUE_LIMITS.bytes }), source, result.queryJobRowCount);
  inspectBudgetCashQuery(await transport.metadata(), source);
  const previous = new Map((before.snapshot?.impactGifts || []).map(row => [row.key, row]));
  // A previously edited receipt that leaves and reappears in the query isn't
  // a new payment. Keep explicit resets and flag old splits for rechecking.
  const returning = new Map();
  for (const entry of before.impactHistory || []) {
    if (entry.after?.period === snapshot.impactPeriod && !previous.has(entry.after.key))
      returning.set(entry.after.key, entry.operation);
  }
  const rows = snapshot.impactGifts.map(row => {
    const saved = previous.get(row.key);
    if (isImpactPayment(row) && row.cents > 0 && returning.has(row.key) && returning.get(row.key) !== "reset-impact")
      return { ...row, needsReview: true };
    if ((!saved?.allocation && !saved?.needsReview) || row.cents <= 0) return row;
    if ((saved.needsReview && !saved.pendingPledge) || before.snapshot.impactPeriod !== snapshot.impactPeriod || saved.fundId !== row.fundId ||
        saved.cents !== row.cents || (saved.date && row.date && saved.date !== row.date) ||
        (saved.allocation?.source === "pledge" && (saved.date !== row.date || saved.type !== row.type))) return { ...row, needsReview: true };
    if (saved.pendingPledge) return isImpactPayment(row) ? row : { ...row, needsReview: true };
    return { ...row, allocation: saved.allocation };
  });
  const candidates = rows.filter(row => !returning.has(row.key) && (!previous.has(row.key) || previous.get(row.key).pendingPledge));
  const impactGifts = await carryImpactPayments({ rows, candidates, transport, db, now });
  let impactHistory = before.impactHistory || [];
  for (const gift of impactGifts) {
    if (gift.allocation?.source !== "pledge" || previous.get(gift.key)?.allocation) continue;
    const identity = { key: gift.key, fundId: gift.fundId, cents: gift.cents, period: snapshot.impactPeriod };
    impactHistory = adjustmentAudit(impactHistory, { operation: "inherit-impact", reason: gift.allocation.reason, user, now,
      before: { ...identity, value: null }, after: { ...identity, value: gift.allocation } });
  }
  // The cash-only refresh does not update the separate unpaid pledge ledger.
  const latestPaymentAt = impactGifts.some(row => isImpactPayment(row) && row.cents > 0 && !previous.has(row.key))
    ? now.toISOString() : before.snapshot?.latestPaymentAt;
  const after = { revision: randomUUID(), source, snapshot: impactSnapshot({ ...snapshot, ...(latestPaymentAt && { latestPaymentAt }),
    refreshedAt: new Date().toISOString() }, impactGifts),
    impactHistory, updatedBy: user.id };
  after.lastRefreshChange = revenueSourceChange(before, after, before.snapshot?.receivedCents, snapshot.receivedCents);
  return publishRevenueState(revision, after, db, BUDGET_CASH_CACHE_KEY);
}

export async function saveImpactAllocation({ operation, input, revision, user, db = sql, now = new Date() }) {
  const reset = operation === "reset-impact";
  const keys = ["key", "reason", ...(reset ? [] : ["revenueAmount", "campaignAmount", "excludedAmount"])];
  if ((!reset && operation !== "allocate-impact") || !input || typeof input.key !== "string" ||
      !/^[1-9]\d{0,18}(:[1-9]\d{0,18})?$/.test(input.key) || Object.keys(input).some(key => !keys.includes(key)))
    throw revenueError("Select an Impact Fund gift and enter its allocation.");
  const reason = adjustmentReason(input.reason);
  const state = await readBudgetCashState(db);
  if (!revision || revision !== state.revision) throw revenueError("Cash totals changed. Reload saved totals before adjusting this gift.", 409);
  const { snapshot, source } = state;
  const period = getStandingsPeriods(now).fiscalYear;
  const gift = snapshot?.impactGifts?.find(row => row.key === input.key);
  const fund = snapshot?.funds?.find(row => row.id === gift?.fundId);
  if (!gift || snapshot.impactPeriod !== period.startsOn || period.startsOn !== UNRESTRICTED_GOAL_CONFIG.startsOn ||
      source?.queryId !== BUDGET_CASH_QUERY_ID || fund?.groupKey !== "impact" ||
      normalizeBudgetFundName(fund.name) !== normalizeBudgetFundName(UNRESTRICTED_GOAL_CONFIG.salaryGoal.fundName) ||
      (gift.date && (gift.date < period.startsOn || gift.date > period.endsOn)))
    throw revenueError("Choose a current-year Future. Made. Impact Fund payment from the refreshed cash list.", 409);
  const allocation = reset ? null : { revenueCents: adjustmentAmount(input.revenueAmount),
    campaignCents: adjustmentAmount(input.campaignAmount), excludedCents: adjustmentAmount(input.excludedAmount), reason,
    updatedBy: String(user.name || `User ${user.id}`).slice(0, 200), updatedAt: now.toISOString() };
  const next = setImpactSplit(snapshot, input.key, allocation);
  const identity = { key: gift.key, fundId: gift.fundId, cents: gift.cents, period: snapshot.impactPeriod };
  const impactHistory = adjustmentAudit(state.impactHistory, { operation, reason, user, now,
    before: { ...identity, value: gift.allocation || null }, after: { ...identity, value: allocation } });
  return publishRevenueState(revision, { ...state, revision: randomUUID(), snapshot: next, impactHistory, updatedBy: user.id }, db, BUDGET_CASH_CACHE_KEY);
}

export function publicBudgetCashState(state, canManage) {
  const data = publicRevenueState(state);
  if (!canManage && data.snapshot) {
    const { impactGifts, ...totals } = data.snapshot;
    return { ...data, snapshot: totals };
  }
  return data;
}
