import { contributionReceiptStatus } from "./manualRevenueContributions";
import { easternRevenueDay } from "./fySamePeriod";
import { installmentDate, installmentDateLabel } from "./fyBudgetPledges";
import { getStandingsPeriods } from "./standingsPeriods";
import { goalSavings } from "./manualRevenueSavings";
import { applyForecastOverlaps } from "./revenueForecastOverlaps";

export const REVENUE_SOURCE_REVIEW_DAYS = 7;
export const revenueReviewTarget = (kind, key) => `revenue-review-${kind}-${encodeURIComponent(String(key))}`;
export const revenueReviewKind = target => /^revenue-review-(cash|saving|opportunity)-[^\s#]+$/.exec(target || "")?.[1] || null;
const validDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && installmentDate(value) === value;
const dayAge = (day, today) => (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86400000;

// Review guidance only. Never change allocations or infer duplicate gifts from names.
export function revenueAttention({ data, cashData, pledgeData, opportunityForecast, comparison }, now = new Date()) {
  const config = data?.goal, today = easternRevenueDay(now), items = [];
  if (!config) return { items, available: false };
  const add = (id, title, detail, target, group = "Funding", amount, priority = 1) => items.push({ id, title, detail, target, group,
    cents: Number.isSafeInteger(amount) ? amount : null, priority });
  const period = getStandingsPeriods(now).fiscalYear;
  if (config.startsOn !== period.startsOn || config.endsOn !== period.endsOn) {
    add("fiscal-year", "Fiscal-year settings need updating", "These saved entries belong to a different fiscal year. Ask your administrator to update the report before using combined totals.", "revenue-funding", "Sources", null, 0);
    return { items, available: true };
  }
  // The goal roll-up intentionally omits dates; the editable ledger retains them.
  const contributions = config.manual?.entries || config.fixedContributions || [];
  for (const item of contributions) {
    if (item.archived) continue;
    const status = contributionReceiptStatus(item), target = revenueReviewTarget("cash", item.key);
    if (status === "unclassified") add(`cash-status:${item.key}`, item.label, "Choose Received or Expected. This entry remains counted, but its receipt status is not confirmed.", target, "Funding", item.cents);
    else if (status === "expected" && item.cents > 0 && validDay(item.expectedDate) && item.expectedDate < today)
      add(`cash-date:${item.key}`, item.label, `Expected ${installmentDateLabel(item.expectedDate)}. Confirm receipt or update the expected date; it remains counted until you change it.`, target, "Funding", item.cents);
  }
  const savings = goalSavings(config, data.savings ?? null);
  if (!savings.available) add("savings-unavailable", "Savings need a saved total", "Review saved savings before relying on the combined goals. Missing information is not treated as zero.", "manual-savings", "Sources", null, 0);
  else for (const item of data.savings.entries) {
    if (!item.archived && item.status === "expected" && item.cents > 0 && validDay(item.date) && item.date < today)
      add(`saving-date:${item.key}`, item.label, `Expected ${installmentDateLabel(item.date)}. Confirm whether the saving happened or update its date. It remains projected, not realized.`, revenueReviewTarget("saving", item.key), "Funding", item.cents);
  }
  function source(key, label, snapshot, target, valid = true) {
    if (!snapshot || !valid) {
      add(`source:${key}`, `${label}: saved totals need review`, "Open the source details to load or check the saved totals. No refresh runs automatically.", target, "Sources", null, 0); return;
    }
    const stamp = snapshot.refreshedAt;
    if (!stamp || !Number.isFinite(Date.parse(stamp))) {
      add(`source-date:${key}`, `${label}: update date unavailable`, "Review this source before relying on its totals.", target, "Sources"); return;
    }
    const age = dayAge(easternRevenueDay(new Date(stamp)), today);
    if (age > REVENUE_SOURCE_REVIEW_DAYS)
      add(`source-age:${key}`, `${label}: consider refreshing`, `Saved ${age} calendar days ago. This reminder does not mean the source failed; saved totals remain visible.`, target, "Sources", null, 2);
  }
  source("reinvestment", "Gift re-investment", data.snapshot, "reinvestment-totals", Number.isSafeInteger(data.snapshot?.receivedCents));
  const cashReady = Number.isSafeInteger(cashData?.snapshot?.receivedCents) && (!config.salaryGoal ||
    cashData.snapshot.groups?.filter(group => group.key === config.salaryGoal.fundGroup && Number.isSafeInteger(group.receivedCents)).length === 1);
  source("cash", "Budget-relieving cash", cashData?.snapshot, "budget-cash-heading", cashReady);
  if (cashData?.snapshot?.impactPlan?.reviewCount)
    add("impact-review", "Review Impact Fund payments", "Some payments changed or their pledge splits could not be confirmed. They use automatic allocation until reviewed.", "budget-cash-heading", "Funding");
  const pledge = pledgeData?.snapshot, job = pledgeData?.job;
  const pledgeReady = pledge?.period?.startsOn === config.startsOn && pledge?.period?.endsOn === config.endsOn && Number.isSafeInteger(pledge?.outstandingCents);
  // An active job or provider cooldown is normal waiting, not proof of failure.
  if (!job) source("pledges", "Pledge installments", pledge, "budget-pledge-heading", pledgeReady);
  else if (job.status === "blocked" || (job.status === "paused" && !(Date.parse(job.resumeAfter) > now.getTime())))
    add("pledge-job", "Pledge refresh needs a review", "Open the pledge section to review or resume its saved progress. The previous complete totals have been kept.", "budget-pledge-heading", "Sources", null, 0);
  if (!job && pledgeReady && Date.parse(cashData?.snapshot?.latestPaymentAt) > Date.parse(pledge.refreshedAt))
    add("impact-balance", "Refresh unpaid pledge balances", "A new Impact Fund payment may still be included in unpaid pledges. Refresh all dashboard sources before using the combined totals.", "budget-pledge-heading", "Sources", null, 0);
  if (pledgeReady && pledge.adjustmentsNeedingReview > 0)
    add("pledge-adjustments", `${pledge.adjustmentsNeedingReview} pledge ${pledge.adjustmentsNeedingReview === 1 ? "adjustment needs" : "adjustments need"} review`, "Fund, due date, or scheduled amount changed. These adjusted installments are already held out until reviewed.", "revenue-pledge-adjustments", "Forecasts");
  if (pledgeReady && pledge.allocationsNeedingReview > 0)
    add("pledge-allocations", `${pledge.allocationsNeedingReview} pledge goal splits need review`, "The source or approved amount changed. These installments are excluded until you review their splits or restore automatic allocation.", "revenue-pledge-adjustments", "Forecasts");
  if (pledgeReady && pledge.plansNeedingReview > 0)
    add("pledge-plans", `${pledge.plansNeedingReview} pledge plans need review`, "The fund, due date, or scheduled amount changed. These payments are excluded from every scenario until reviewed.", "revenue-pledge-adjustments", "Forecasts");
  if (!opportunityForecast) add("opportunities-unavailable", "Opportunity forecasts need a saved check", "Open Opportunity forecasts to reload saved details. The combined projection waits for this check.", "opportunity-installments-heading", "Sources", null, 0);
  else {
    if (!opportunityForecast.activeFiscalYear || opportunityForecast.period?.startsOn !== config.startsOn || opportunityForecast.period?.endsOn !== config.endsOn ||
      !Number.isSafeInteger(opportunityForecast.totalCents) || !pledgeReady || opportunityForecast.pledgeRefreshedAt !== pledge.refreshedAt)
      add("forecast-basis", "Opportunity forecasts need the current pledge check", "Review or reload the saved forecasts after the pledge source is ready. A combined projection is not verified while these sources differ.", "opportunity-installments-heading", "Sources", null, 0);
    for (const entry of opportunityForecast.entries || []) {
      if (entry.include === false || !entry.issue) continue;
      add(`opportunity:${entry.nxtOpportunityId}`, `${entry.constituentName || "Opportunity"}: ${entry.title || "annual installment"}`,
        `${entry.issue} The amount shown here is the planned amount, not additional funding.`, revenueReviewTarget("opportunity", entry.nxtOpportunityId), "Forecasts", entry.cents);
    }
  }
  if (comparison !== undefined) {
    const overlap = applyForecastOverlaps(config, comparison, opportunityForecast);
    if (!overlap.ready) add("overlap-review", "Review saved forecast overlaps", overlap.error, "forecast-overlap-heading", "Forecasts", null, 0);
    for (const [kind, label] of [["tax", "Gift tax comparison"], ["cash", "Budget cash comparison"]]) {
      if (!comparison?.[kind]?.ready) add(`comparison:${kind}`, `${label} needs review`, comparison?.[kind]?.reason || "Review the saved comparison source before using this estimate.", "same-period-heading", "Sources", null, 0);
    }
    const expectedManual = contributions.some(item => !item.archived && item.status === "expected" && item.cents > 0);
    if (comparison?.ready && (comparison.cash.cents > 0 || comparison.tax.cents > 0) && (expectedManual || opportunityForecast?.totalCents > 0))
      add("historical-overlap", "Review possible forecast overlap", "Prior-year estimates may represent giving also listed in manual expected contributions or opportunities. Only saved, reviewed overlaps are deducted; this reminder is not a confirmed duplicate.", "projection-overlap-review", "Forecasts", null, 2);
  }
  return { items: items.sort((a, b) => a.priority - b.priority), available: true };
}
