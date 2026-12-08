import { randomUUID } from "node:crypto";
import { revenueSourceChange } from "@/utils/revenueSourceChange";
import { samePeriodEstimate } from "@/utils/fySamePeriod";
import sql from "./sql";
import { decodeResult, visitResultCsv } from "./dashboardQueryResults";
import { centsFromText, inspectRevenueQuery, publicRevenueState, publishRevenueState, readRevenueState, REVENUE_LIMITS } from "./fyRevenueGoals";
import { revenueError } from "@/utils/fyRevenueGoals";
import { normalizeBudgetFundName } from "@/utils/fyBudgetCash";
import { installmentDate } from "@/utils/fyBudgetPledges";
import { SAME_PERIOD_PRIOR, SAME_PERIOD_SOURCES, comparisonGiftType, samePeriodWindow, suggestSamePeriodColumns, validateSamePeriodSource } from "@/utils/fySamePeriod";

const cacheKey = kind => {
  if (!Object.hasOwn(SAME_PERIOD_SOURCES, kind)) throw revenueError("Unknown comparison source.");
  return `report:fy-revenue-goals:same-period:${kind}:v1`;
};
export const readSamePeriodState = (kind, db = sql) => readRevenueState(db, cacheKey(kind));
export async function readSamePeriodStates(db = sql) {
  return { tax: publicRevenueState(await readSamePeriodState("tax", db)), cash: publicRevenueState(await readSamePeriodState("cash", db)) };
}
export function inspectSamePeriodQuery(kind, query, source) {
  cacheKey(kind);
  const metadata = inspectRevenueQuery(query, source, SAME_PERIOD_SOURCES[kind].queryId);
  return { ...metadata, suggested: suggestSamePeriodColumns(kind, metadata.fields, source?.mode || "gift") };
}
function safe(value) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw revenueError("A comparison total exceeds the supported reporting range.", 422);
  return result;
}

export function aggregateSamePeriodCsv(kind, content, source, expectedRows, coverageStartsOn) {
  if (!Number.isSafeInteger(expectedRows) || expectedRows < 0 || expectedRows > REVENUE_LIMITS.rows)
    throw revenueError("A verified completed row count is required. Previous estimates are unchanged.", 422);
  if (typeof coverageStartsOn !== "string" || installmentDate(coverageStartsOn) !== coverageStartsOn ||
      coverageStartsOn < SAME_PERIOD_PRIOR.startsOn || coverageStartsOn > SAME_PERIOD_PRIOR.endsOn)
    throw revenueError("A valid FY26 comparison starting date is required. Previous estimates are unchanged.", 422);
  const entries = new Map(), giftDates = new Map(), splitOwners = new Map(), names = new Map(), days = new Map();
  let outsideComparisonRows = 0, excludedPaymentRows = 0;
  const { rowCount } = visitResultCsv(content, { maxRows: REVENUE_LIMITS.rows,
    onHeaders(headers) {
      if (Object.values(source.columns).some(name => !headers.includes(name))) throw revenueError("A mapped comparison field is missing. Reload query fields.", 422);
    },
    onRow(row, headers) {
      const value = key => row[headers.indexOf(source.columns[key])]?.trim() || "";
      const date = installmentDate(value("giftDate"));
      if (!date) throw revenueError("A comparison row has a missing or invalid Gift Date. Previous estimates are unchanged.", 422);
      const giftId = value("giftId"), inWindow = date >= coverageStartsOn && date <= SAME_PERIOD_PRIOR.endsOn;
      // Ignore unrelated allocations, but do not guess eligibility if the same
      // gift has contradictory dates on opposite sides of the window boundary.
      if (/^[1-9]\d{0,18}$/.test(giftId)) {
        const previous = giftDates.get(giftId);
        if (previous && previous.date !== date && (inWindow || previous.inWindow))
          throw revenueError("A repeated gift has conflicting dates. Previous estimates are unchanged.", 422);
        giftDates.set(giftId, { date, inWindow });
      }
      if (!inWindow) { outsideComparisonRows++; return; }
      if (comparisonGiftType(value("giftType")) === "excluded") { excludedPaymentRows++; return; }
      const splitId = source.mode === "split" ? value("splitId") : null;
      const fundId = kind === "cash" ? value("fundId") : null, name = kind === "cash" ? value("fundName") : null;
      if ([giftId, ...(splitId === null ? [] : [splitId]), ...(fundId === null ? [] : [fundId])].some(id => !/^[1-9]\d{0,18}$/.test(id)))
        throw revenueError("A comparison row is missing a valid gift, fund, or split system ID.", 422);
      const cents = centsFromText(value("amount"));
      if (kind === "cash") {
        if (!name || name.length > 250) throw revenueError("Each comparison cash row needs a fund description.", 422);
        if (names.has(fundId) && normalizeBudgetFundName(names.get(fundId)) !== normalizeBudgetFundName(name))
          throw revenueError("A comparison fund has conflicting descriptions.", 422);
        names.set(fundId, name);
        if (names.size > 2000) throw revenueError("Too many funds in this comparison query.", 422);
      }
      if (splitId !== null) {
        if (splitOwners.has(splitId) && splitOwners.get(splitId) !== giftId) throw revenueError("A comparison split has conflicting gift IDs.", 422);
        splitOwners.set(splitId, giftId);
      }
      const key = splitId === null ? giftId : `${giftId}:${splitId}`, signature = JSON.stringify([date, cents, fundId]);
      if (entries.has(key)) {
        if (entries.get(key) !== signature) throw revenueError("A repeated gift has conflicting dates, amounts, or funds. Check whole-gift versus split outputs; no estimate was saved.", 422);
        return;
      }
      entries.set(key, signature);
      const day = days.get(date) || { cents: 0n, funds: new Map() };
      day.cents += BigInt(cents);
      if (fundId !== null) day.funds.set(fundId, (day.funds.get(fundId) || 0n) + BigInt(cents));
      days.set(date, day);
    },
  });
  if (rowCount !== expectedRows) throw revenueError("The comparison download count does not match the completed query. Previous estimates are unchanged.", 422);
  return { period: SAME_PERIOD_PRIOR, coverageStartsOn, rawRows: rowCount,
    duplicateRows: rowCount - entries.size - outsideComparisonRows - excludedPaymentRows, outsideComparisonRows, excludedPaymentRows,
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => ({ date, cents: safe(day.cents),
      ...(kind === "cash" ? { funds: [...day.funds].map(([id, cents]) => ({ name: names.get(id), cents: safe(cents) })) } : {}) })) };
}

export async function refreshSamePeriod({ kind, input, revision, user, transport, db = sql, now = new Date() }) {
  const source = validateSamePeriodSource(kind, input), window = samePeriodWindow(now);
  if (!window.active || window.empty) throw revenueError("These comparison sources are for the remaining days of FY27 only.", 409);
  const before = await readSamePeriodState(kind, db);
  if (revision !== before.revision) throw revenueError("The comparison source changed. Reload saved estimates first.", 409);
  inspectSamePeriodQuery(kind, await transport.metadata(), source);
  const result = await transport.execute();
  const snapshot = aggregateSamePeriodCsv(kind, decodeResult(result, { maxBytes: REVENUE_LIMITS.bytes }), source, result.queryJobRowCount, window.startsOn);
  inspectSamePeriodQuery(kind, await transport.metadata(), source);
  const after = { revision: randomUUID(), source, updatedBy: user.id, snapshot: { ...snapshot, refreshedAt: now.toISOString() } };
  after.lastRefreshChange = revenueSourceChange(before, after, samePeriodEstimate(kind, before, now).cents,
    samePeriodEstimate(kind, after, now).cents, window);
  return publishRevenueState(revision, after, db, cacheKey(kind));
}
