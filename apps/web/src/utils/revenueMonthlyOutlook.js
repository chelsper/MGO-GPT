import { contributionReceiptStatus } from "./manualRevenueContributions";
import { goalSavings } from "./manualRevenueSavings";
import { installmentDate } from "./fyBudgetPledges";
import { easternRevenueDay, samePeriodEstimates } from "./fySamePeriod";
import { getStandingsPeriods } from "./standingsPeriods";
import { projectionCents } from "./fyRevenueGoals";

const labels = {
  manual: ["Expected manual cash (already counted)", "manual-cash-heading"],
  pledges: ["Countable pledge installments", "budget-pledge-heading"],
  opportunities: ["Expected opportunity installments", "opportunity-installments-heading"],
  tax: ["Prior-year gift tax estimate", "same-period-heading"],
  cash: ["Prior-year budget cash estimate", "same-period-heading"],
  operating: ["Expected operating savings", "manual-savings"],
  salary: ["Expected salary savings", "manual-savings"],
};
const amount = value => Number.isSafeInteger(value);
const sum = values => {
  const n = Number(values.reduce((a, b) => a + BigInt(b), 0n));
  return amount(n) ? n : null;
};

export function revenueMonthlyOutlook({ data, pledgeData, opportunityForecast, samePeriodData }, now = new Date()) {
  const config = data?.goal, period = getStandingsPeriods(now).fiscalYear, pending = [], months = new Map();
  if (!config || config.startsOn !== period.startsOn || config.endsOn !== period.endsOn)
    return { available: false, months: [], pending: ["Current fiscal-year settings are needed."] };
  const monthKey = date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && installmentDate(date) === date &&
    date >= config.startsOn && date <= config.endsOn ? date.slice(0, 7) : "undated";
  const add = (month, kind, cents) => {
    if (!amount(cents)) { pending.push(`${labels[kind][0]} need a verified amount.`); return; }
    if (cents === 0) return;
    const row = months.get(month) || {};
    const total = sum([row[kind] || 0, cents]);
    if (total === null) { pending.push("An amount exceeds the supported range."); return; }
    row[kind] = total; months.set(month, row);
  };
  for (const entry of config.manual?.entries || config.fixedContributions || []) {
    if (entry.archived) continue;
    const status = contributionReceiptStatus(entry);
    if (status === "unclassified") pending.push("Some manual entries still need a receipt status.");
    if (status === "expected") add(monthKey(entry.expectedDate), "manual", entry.cents);
  }
  if (!goalSavings(config, data.savings ?? null).available) pending.push("Saved savings are unavailable.");
  else for (const entry of data.savings.entries) {
    if (!entry.archived && entry.status === "expected") add(monthKey(entry.date), entry.category, entry.cents);
  }
  const pledge = pledgeData?.snapshot, monthly = pledge?.monthlyTotals;
  const validPledge = pledge?.period?.startsOn === config.startsOn && pledge?.period?.endsOn === config.endsOn &&
    amount(pledge.countableCents) && Array.isArray(monthly) &&
    monthly.every(row => typeof row.month === "string" && monthKey(`${row.month}-01`) === row.month && amount(row.countableCents) && row.countableCents >= 0) &&
    new Set(monthly.map(row => row.month)).size === monthly.length && sum(monthly.map(row => row.countableCents)) === pledge.countableCents;
  if (!validPledge) pending.push("The complete pledge-by-month totals are unavailable. Reload saved details; a new NXT refresh is not required.");
  else for (const row of monthly) add(row.month, "pledges", row.countableCents);
  if (!opportunityForecast?.activeFiscalYear || opportunityForecast.period?.startsOn !== config.startsOn || opportunityForecast.period?.endsOn !== config.endsOn ||
    !validPledge || opportunityForecast.pledgeRefreshedAt !== pledge.refreshedAt || !amount(opportunityForecast.totalCents))
    pending.push("Opportunity forecasts need the current pledge check.");
  else add("undated", "opportunities", opportunityForecast.totalCents);
  const comparison = samePeriodEstimates(samePeriodData, now, config.salaryGoal?.fundName);
  if (comparison !== undefined) for (const kind of ["tax", "cash"]) {
    const estimate = comparison[kind];
    if (!estimate.ready) { pending.push(`${labels[kind][0]} is unavailable.`); continue; }
    if (estimate.window.empty) continue;
    const grouped = new Map();
    for (const day of samePeriodData[kind].snapshot.days) {
      if (day.date < estimate.window.startsOn || day.date > estimate.window.endsOn) continue;
      const month = `${Number(day.date.slice(0, 4)) + 1}${day.date.slice(4, 7)}`;
      grouped.set(month, (grouped.get(month) || 0n) + BigInt(day.cents));
    }
    let cumulative = 0n, priorTax = 0;
    for (const [month, cents] of [...grouped].sort(([a], [b]) => a.localeCompare(b))) {
      cumulative += cents;
      if (!amount(Number(cumulative)) || !amount(Number(cents))) { pending.push("A comparison monthly amount exceeds the supported range."); break; }
      // Cumulative rounding makes monthly tax estimates reconcile exactly to the headline estimate.
      const tax = projectionCents(Number(cumulative), "set_aside");
      add(month, kind, kind === "tax" ? tax - priorTax : Number(cents)); priorTax = tax;
    }
  }
  const today = easternRevenueDay(now);
  const rows = [...months].sort(([a], [b]) => a.localeCompare(b)).map(([key, values]) => ({
    key, label: key === "undated" ? "Date not set" : new Date(`${key}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
    past: key !== "undated" && key < today.slice(0, 7),
    lines: Object.entries(labels).filter(([kind]) => values[kind] !== undefined).map(([kind, [label, target]]) => ({ kind, label, target, cents: values[kind] })),
    cashCents: sum(["manual", "pledges", "opportunities", "tax", "cash"].map(k => values[k] || 0)),
    savingsCents: sum(["operating", "salary"].map(k => values[k] || 0)),
  }));
  if (rows.some(row => row.cashCents === null || row.savingsCents === null)) pending.push("A monthly total exceeds the supported range.");
  return { available: true, months: rows, pending: [...new Set(pending)] };
}
