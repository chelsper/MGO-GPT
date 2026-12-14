import { REVENUE_SCENARIOS, revenueScenarioBreakdown } from "./revenueScenarioBreakdown";
import { campaignTransferRow, goalPledgedCoverage, salaryGoalDisplay, salaryProjectionRows, unrestrictedProjectionRows } from "./revenueGoalDisplay";
import { manualFundingSourceTotals } from "./manualRevenueContributions";
import { contingencyFundingComparison } from "./contingencyFunding";

export const FUNDING_SECTIONS = [
  { key: "counted", label: "1. Counted", note: "Funding and realized savings already included toward this goal." },
  { key: "pledged", label: "2. Pledged", note: "Unpaid installments due this fiscal year, allocated to this goal. Not received cash." },
  { key: "projected", label: "3. Projected", note: "Future giving estimates and expected savings. Not received cash or additional pledges." },
];
export const CONTINGENCY_SECTION = { key: "contingency", label: "4. Contingency (optional)", note: "Fallback funding only, not received cash or pledged funding." };
const safe = value => Number.isSafeInteger(value) ? value : null;
const sum = values => values.every(Number.isSafeInteger)
  ? safe(Number(values.reduce((total, value) => total + BigInt(value), 0n))) : null;
const verified = (parts, total) => Number.isSafeInteger(total) && sum(parts) === total ? total : null;
const labels = {
  "This-Year Cash Received": "This-year cash received after campaign funding allocation",
  "Prior-Year Funds": "Prior-year funds approved by Finance",
  "Operating Savings": "Realized operating savings",
  "Pledge installments due": "Unpaid pledge installments",
  "Budget-relieving cash estimate": "Future budget-relieving gifts",
  "Gift tax estimate (10%)": "Future gift re-investment (10%)",
};

// Presentation only: use the existing allocations and verify each subtotal.
// Never sum displayed subtotals back into the underlying funding a second time.
export function revenueFundingStatement(config, goal, expected) {
  const hasTransfer = REVENUE_SCENARIOS.some(key => (expected.scenarios?.[key] || expected).campaignTransferCents > 0);
  return revenueScenarioBreakdown(config, goal, expected).map(group => {
    const rows = new Map();
    function put(key, label, kind, section, scenario, cents, extra = {}) {
      if (!rows.has(key)) rows.set(key, { key, label, kind, section, ...extra, values: {} });
      rows.get(key).values[scenario] = safe(cents);
    }
    for (const scenario of REVENUE_SCENARIOS) {
      const forecast = expected.scenarios?.[scenario] || expected;
      const salary = group.key === "salary", display = salaryGoalDisplay(goal, forecast);
      const source = salary ? salaryProjectionRows(config, goal, forecast, display.ready)
        : unrestrictedProjectionRows(config, goal, forecast);
      const allocated = goal.activeFiscalYear && (!goal.salary || Number.isSafeInteger(forecast.salaryExpectedCents));
      const manualSources = manualFundingSourceTotals(config.fixedContributions, scenario);
      const counted = source.countedRows.map(row => ({ ...row,
        ...(!salary && ["priorYear", "otherCurrentYear"].includes(row.key) ? {
          cents: Number.isSafeInteger(row.cents) ? manualSources[row.key === "priorYear" ? "prior_year" : "other_current_year"] : null,
          note: `${row.note} Each scenario uses its entered amount.` } : {}),
      }));
      if (!salary && !goal.salary) counted[0].label = "This-year cash";
      const pledged = [{ ...source.expectedRows[0], cents: allocated ? source.expectedRows[0].cents : null }];
      const historical = (salary ? forecast.salarySamePeriodCents : forecast.samePeriodCashCents) !== undefined;
      const projected = [...source.expectedRows.slice(1), ...(historical ? source.estimateRows.map(row => ({ ...row,
        note: `Based on last fiscal year's remaining-period gifts, after reviewed overlaps and allocation to each goal.${row.note ? ` ${row.note}` : ""}`,
      })) : [])];
      if (hasTransfer) projected.push(campaignTransferRow(forecast, salary));
      const sections = { counted, pledged, projected }, totals = {};
      for (const { key } of FUNDING_SECTIONS) {
        sections[key].forEach((row, index) => put(`${key}-${index}`, labels[row.label] || row.label, "line", key, scenario, row.cents,
          { href: row.href, note: row.note || (key === "projected" ? "Included once in this goal's forecast." : "Allocated to this goal only.") }));
        totals[key] = verified(sections[key].map(row => row.cents), group.scenarios[scenario][key]);
        put(`${key}-subtotal`, `${key[0].toUpperCase()}${key.slice(1)} subtotal`, "subtotal", key, scenario, totals[key],
          { components: sections[key].map((_, index) => `${key}-${index}`) });
        if (key === "pledged") put("covered", "Counted + pledged", "subtotal", key, scenario,
          goalPledgedCoverage(group.targetCents, totals.counted, totals.pledged)?.totalCents,
          { components: ["counted-subtotal", "pledged-subtotal"], note: "Matches the headline in the Expected view. Pledges are not received cash." });
      }
      const total = verified(Object.values(totals), group.scenarios[scenario].total);
      put("total", "Projected year-end total", "total", "outlook", scenario, total,
        { components: ["counted-subtotal", "pledged-subtotal", "projected-subtotal"], note: "Counted + pledged + projected. Subtotals are not extra funding." });
      put("target", "Annual goal", "reference", "outlook", scenario, group.targetCents);
      const gap = total === null ? null : safe(Number(BigInt(group.targetCents) - BigInt(total)));
      put("remaining", "Remaining after projection", "reference", "outlook", scenario, gap === null ? null : Math.max(0, gap),
        { note: salary ? "Any uncovered amount needs operating-budget support outside this report; it is not subtracted from the revenue goal." : "Goal less year-end total, with a minimum of zero." });
      put("above", "Projected above goal", "reference", "outlook", scenario, gap === null ? null : Math.max(0, -gap));
    }
    return { key: group.key, label: group.label,
      rows: [...rows.values()], targetCents: group.targetCents };
  });
}

// Change only the displayed outlook. Counted, pledged, allocations and saved plans stay intact.
export function contingencyFundingStatement(groups, ledger, startsOn) {
  const comparisons = contingencyFundingComparison(groups.map(group => ({ ...group,
    scenarios: Object.fromEntries(REVENUE_SCENARIOS.map(key => [key, { total: group.rows.find(row => row.key === "total").values[key] }])),
  })), ledger, startsOn);
  return groups.map((group, index) => {
    const comparison = comparisons[index], total = group.rows.find(row => row.key === "total");
    const values = field => Object.fromEntries(REVENUE_SCENARIOS.map(key => [key, comparison.scenarios[key][field]]));
    const outlook = {
      total: { label: "Year-end total with contingency", values: values("combinedCents"), components: ["without-contingency", "contingency"], note: "The main plan plus fallback funding after applying the Campaign goal cap." },
      remaining: { label: "Remaining with contingency", values: values("remainingCents") },
      above: { label: "Above goal with contingency", values: values("aboveCents") },
    };
    return { ...group, rows: [
      ...group.rows.filter(row => row.section !== "outlook"),
      { ...total, key: "without-contingency", label: "Year-end total without contingency", kind: "reference", section: "contingency" },
      { key: "contingency", label: "Additional contingency funding", kind: "line", section: "contingency", values: values("contingencyCents"), href: "#contingency-funding", note: "Available only if needed and approved. Not counted elsewhere." },
      ...group.rows.filter(row => row.section === "outlook").map(row => ({ ...row, ...outlook[row.key] })),
    ] };
  });
}
