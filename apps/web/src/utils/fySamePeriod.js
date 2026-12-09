import { projectionCents, revenueError } from "./fyRevenueGoals";
import { normalizeBudgetFundName, suggestBudgetColumns, validateBudgetCashSource } from "./fyBudgetCash";
import { suggestRevenueColumns, validateRevenueSource } from "./fyRevenueGoals";
import { installmentDate } from "./fyBudgetPledges";

export const SAME_PERIOD_SOURCES = Object.freeze({
  tax: { queryId: "31162", queryName: "Gifts Eligible for Gift Tax - JUMGOGPT Same Period", label: "Projected Gift Tax for the Rest of FY27" },
  cash: { queryId: "31163", queryName: "Budget Relieving Cash - JUMGOGPT - Same Period", label: "Projected Budget-Relieving Cash for the Rest of FY27" },
});
export const SAME_PERIOD_FY = Object.freeze({ label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" });
export const SAME_PERIOD_PRIOR = Object.freeze({ label: "FY26", startsOn: "2025-07-01", endsOn: "2026-06-30" });
export const easternRevenueDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
}).format(now);

export function samePeriodWindow(now = new Date()) {
  const today = easternRevenueDay(now);
  const active = today >= SAME_PERIOD_FY.startsOn && today <= SAME_PERIOD_FY.endsOn;
  // FY26/FY27 have no leap day. Use calendar arithmetic, never subtract 365 days.
  const prior = new Date(`${Number(today.slice(0, 4)) - 1}${today.slice(4)}T12:00:00Z`);
  prior.setUTCDate(prior.getUTCDate() + 1);
  const startsOn = prior.toISOString().slice(0, 10);
  return { today, startsOn, endsOn: SAME_PERIOD_PRIOR.endsOn, active, empty: active && startsOn > SAME_PERIOD_PRIOR.endsOn };
}

const header = value => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function suggestSamePeriodColumns(kind, fields, mode = "gift") {
  const columns = kind === "cash" ? suggestBudgetColumns(fields, mode) : suggestRevenueColumns(fields);
  const dates = fields.filter(field => ["gift date", "gift information gift date", "gift information date"].includes(header(field)));
  const types = fields.filter(field => ["gift type", "gift information gift type"].includes(header(field)));
  return { ...columns, giftDate: dates.length === 1 ? dates[0] : "", giftType: types.length === 1 ? types[0] : "" };
}

export function validateSamePeriodSource(kind, input) {
  const definition = SAME_PERIOD_SOURCES[kind];
  if (!definition || String(input?.queryId) !== definition.queryId) throw revenueError("Choose the correct FY26 comparison query.");
  const giftDate = input?.columns?.giftDate;
  if (typeof giftDate !== "string" || !/gift.*date/.test(header(giftDate)) || /added|changed|modified|last|next|pledge|installment/.test(header(giftDate)))
    throw revenueError("Choose Gift Date, not the date a gift was added or an installment date.");
  const giftType = input?.columns?.giftType;
  if (typeof giftType !== "string" || !["gift type", "gift information gift type"].includes(header(giftType)))
    throw revenueError("Map Gift Type so pledge payments and unpaid commitments can be excluded from the estimate.");
  const { giftDate: omitted, giftType: omittedType, ...columns } = input.columns;
  const checked = kind === "cash"
    ? validateBudgetCashSource({ ...input, queryId: "31075", columns })
    : validateRevenueSource({ ...input, queryId: "31074", columns });
  if (kind === "tax" && checked.projection !== "set_aside") throw revenueError("The projected gift tax is the 10% set-aside.");
  if (Object.values(columns).includes(giftDate)) throw revenueError("Gift Date needs its own output field.");
  return { ...checked, queryId: definition.queryId, columns: { ...checked.columns, giftDate, giftType } };
}

export function comparisonGiftType(value) {
  const type = header(value);
  if (/(^| )(pledge|planned|pay|mgpay)( |$)/.test(type)) return "excluded";
  if (["one time gift", "cash", "stock property", "stock property sold", "stock", "sold stock", "other", "recurring gift payment"].includes(type)) return "cash";
  throw revenueError("An unrecognized Gift Type needs review before it can be included in a cash projection.", 422);
}

const safe = value => Number.isSafeInteger(Number(value)) ? Number(value) : null;
export function samePeriodEstimate(kind, state, now = new Date(), impactName = "Future. Made. Impact Fund") {
  const window = samePeriodWindow(now), snapshot = state?.snapshot;
  const missing = { kind, window, ready: false, cents: null, receivedCents: null, impactCents: null, refreshedAt: snapshot?.refreshedAt || null };
  if (!window.active) return { ...missing, reason: "These comparison queries apply to FY27 only." };
  if (window.empty) return { ...missing, ready: true, cents: 0, receivedCents: 0, impactCents: 0 };
  if (!snapshot || snapshot.period?.startsOn !== SAME_PERIOD_PRIOR.startsOn || snapshot.period?.endsOn !== SAME_PERIOD_PRIOR.endsOn ||
      !installmentDate(snapshot.coverageStartsOn) || snapshot.coverageStartsOn > window.startsOn || !Array.isArray(snapshot.days))
    return { ...missing, reason: "Refresh and confirm the FY26 comparison source to include this estimate." };
  let total = 0n, impact = 0n;
  const seen = new Set();
  for (const day of snapshot.days) {
    if (!installmentDate(day.date) || seen.has(day.date) || !Number.isSafeInteger(day.cents)) return { ...missing, reason: "The saved comparison needs review." };
    seen.add(day.date);
    if (day.date < window.startsOn || day.date > window.endsOn) continue;
    total += BigInt(day.cents);
    if (kind === "cash") {
      if (!Array.isArray(day.funds) || day.funds.some(fund => typeof fund.name !== "string" || !Number.isSafeInteger(fund.cents)) ||
          day.funds.reduce((sum, fund) => sum + BigInt(fund.cents), 0n) !== BigInt(day.cents)) return { ...missing, reason: "The comparison fund breakdown needs review." };
      impact += day.funds.reduce((sum, fund) => sum + (normalizeBudgetFundName(fund.name) === normalizeBudgetFundName(impactName) ? BigInt(fund.cents) : 0n), 0n);
    }
  }
  const receivedCents = safe(total), impactCents = safe(impact);
  if (receivedCents === null || impactCents === null) return { ...missing, reason: "The comparison total exceeds the supported range." };
  const buckets = new Map();
  if (kind === "cash") for (const day of snapshot.days.filter(day => day.date >= window.startsOn && day.date <= window.endsOn)) {
    for (const fund of day.funds) {
      const key = JSON.stringify([day.date, normalizeBudgetFundName(fund.name)]), previous = buckets.get(key);
      buckets.set(key, { date: day.date, fundName: fund.name, cents: (previous?.cents || 0n) + BigInt(fund.cents) });
    }
  }
  return { ...missing, ready: true, receivedCents, impactCents, cents: kind === "tax" ? projectionCents(receivedCents, "set_aside") : receivedCents,
    ...(kind === "cash" ? { buckets: [...buckets.values()].map(row => ({ ...row, cents: safe(row.cents) })), impactFundName: impactName } : {}) };
}

export function samePeriodEstimates(states, now = new Date(), impactName) {
  if (states === undefined) return undefined;
  const tax = samePeriodEstimate("tax", states?.tax, now, impactName), cash = samePeriodEstimate("cash", states?.cash, now, impactName);
  return { tax, cash, ready: tax.ready && cash.ready, period: SAME_PERIOD_FY };
}
