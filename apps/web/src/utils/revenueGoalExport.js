import { EXISTING_CASH_LABEL, FY_REVENUE_TITLE, REVENUE_GOAL_LABELS } from "./fyRevenueGoals";
import { unrestrictedRevenueGoal } from "./unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "./fySamePeriodGoal";
import { samePeriodEstimates } from "./fySamePeriod";
import { contributionReceiptStatus, contributionFundingSource, MANUAL_FUNDING_SOURCES, RECEIPT_STATUS_LABELS } from "./manualRevenueContributions";
import { SAVINGS_CATEGORIES, SAVINGS_STATUSES } from "./manualRevenueSavings";
import { BUDGET_CASH_GROUPS, visibleCashFunds } from "./fyBudgetCash";
import { salaryGoalDisplay, salaryObligationRows, revenuePledgedCoverage, coverageWithExpectedSavings } from "./revenueGoalDisplay";
import { revenueFundingStatement, FUNDING_SECTIONS } from "./revenueFundingStatement";
import { revenueScenarioBreakdown } from "./revenueScenarioBreakdown";
import { comparisonPercentages, percentageLabel } from "./comparisonPercentages";
import { CONTINGENCY_GOALS, CONTINGENCY_NOTE, contingencyFundingComparison } from "./contingencyFunding";

export const revenueExportStamp = value => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " Eastern"
  : "Not available";

// Only saved, authorized page data enters this model. No query runs or writes.
export function revenueGoalExport({ data, cashData, pledgeData, opportunityForecast, samePeriodData }, now = new Date()) {
  const config = data?.goal;
  if (!config) throw new Error("Load the saved goals before exporting.");
  const comparison = samePeriodEstimates(samePeriodData, now, cashData?.source?.fundNames?.impact || config.salaryGoal?.fundName);
  const goal = unrestrictedRevenueGoal(config, data.snapshot, cashData?.snapshot, now, cashData?.source?.fundNames, data.savings ?? null);
  const expected = projectedRevenueGoal(config, goal, pledgeData?.snapshot, opportunityForecast, comparison);
  const rates = comparisonPercentages(config);
  const salary = salaryGoalDisplay(goal, expected);
  const coverage = revenuePledgedCoverage(config, goal, expected);
  const blocks = [];
  const add = (title, rows = [], notes = [], newPage = false) => blocks.push({ title, rows, notes, newPage });
  const overviewRows = (target, counted, covered, projected) => [
    { label: "Annual goal", cents: target },
    { label: "Counted + pledged", cents: covered?.totalCents ?? null, emphasis: true },
    { label: "Remaining after pledges", cents: covered?.remainingCents ?? null },
    { label: "Counted toward goal", cents: counted },
    { label: "Pledged toward this goal", cents: covered?.pledgedCents ?? null },
    { label: "Projected year-end total", cents: projected },
    ...(covered?.aboveGoalCents > 0 ? [{ label: "Above goal including pledges", cents: covered.aboveGoalCents }] : []),
  ];
  add(REVENUE_GOAL_LABELS.unrestricted, overviewRows(config.cents, goal.totalCents, coverage.unrestricted, expected.totalCents), [
    "Counted includes current funding, Finance-approved manual funding, and realized operating savings. It is not all cash received this year.",
    "Pledged means adjusted unpaid installments due this fiscal year, after campaign funding allocation. Pledges are included once in the headline and once in the year-end projection; they are not received cash.",
  ]);
  if (goal.salary) add(REVENUE_GOAL_LABELS.salary, overviewRows(goal.salary.targetCents, salary.ready ? salary.counted : null,
    coverage.salary, salary.projected), [
    "Impact Fund cash and the configured re-investment allocation support campaign funding first. Savings are costs avoided, not gifts or payroll payments.",
  ]);
  if (goal.salary) add("Campaign funding obligation", salaryObligationRows(config, goal, expected), [
    "Current funding rules are unchanged. Cash, re-investment and realized salary savings remain separate sources. Savings are not cash repayments.",
    "Any uncovered obligation must come from the operating budget, outside this report. Future pledges and estimates are not available cash; this report does not track transfers to Finance.",
  ]);
  const addProgressBreakdown = () => add("Progress bars including expected savings", [
    ["P&L", config.cents, coverage.unrestricted, expected.operatingSavingsExpectedCents],
    ...(goal.salary ? [["Campaign funding", goal.salary.targetCents, coverage.salary, expected.salarySavingsExpectedCents]] : []),
  ].flatMap(([label, target, covered, savings]) => {
    const bar = coverageWithExpectedSavings(target, covered, savings);
    return [{ label: `${label}: expected savings included`, cents: bar ? savings : null },
      { label: `${label}: counted + pledged + expected savings`, cents: bar?.totalCents ?? null },
      { label: `${label}: remaining after expected savings`, cents: bar?.remainingCents ?? null }];
  }), ["Expected savings are not yet realized or cash received. This bar view is a subtotal of the year-end projection, not additional funding or a change to the Counted + pledged headline."]);
  add("P&L year-end scenarios", [
    { label: "Conservative", cents: expected.conservativeTotalCents },
    { label: "Expected", cents: expected.totalCents },
    { label: "High-end", cents: expected.highEndTotalCents },
  ], ["Alternative totals, not additional funding. Historical estimates use the saved percentages listed in Funding detail. Pledge payment plans use their own amounts and campaign-support splits for each scenario. Opportunities and manual funding entries use their own scenario amounts, without another percentage applied. Blank optional amounts use Expected."]);
  const salaryScenarios = revenueScenarioBreakdown(config, goal, expected).find(group => group.key === "salary");
  if (salaryScenarios) add("Campaign funding year-end scenarios", ["conservative", "expected", "highEnd"].map(key => ({
    label: { conservative: "Conservative", expected: "Expected", highEnd: "High-end" }[key], cents: salaryScenarios.scenarios[key].total,
  })), ["Alternative totals for the same campaign funding obligation. Detailed scenario line items are available in the Excel Funding Statement tab."]);

  for (const group of revenueFundingStatement(config, goal, expected)) {
    add(`${group.label}: funding statement`, [], ["Expected working estimate. Counted + pledged + projected = year-end total. Subtotals are not additional funding."], true);
    for (const section of [...FUNDING_SECTIONS, { key: "outlook", label: "Year-end outlook" }]) {
      add(section.key === "outlook" ? `${group.label}: year-end outlook` : section.label, group.rows.filter(row => row.section === section.key).map(row => ({
        label: row.label, cents: row.values.expected, kind: row.kind,
        emphasis: row.kind === "subtotal" || row.kind === "total",
      })), section.key === "pledged" ? [section.note] : []);
    }
  }

  const contingency = contingencyFundingComparison(revenueScenarioBreakdown(config, goal, expected), data.contingency, config.startsOn);
  add("With contingency funding (optional)", [], [CONTINGENCY_NOTE, "Expected fallback comparison. Main totals above are unchanged. Funds apply only to their selected goal; campaign contingency does not release Impact Fund cash to revenue."], true);
  for (const group of contingency) add(`${group.label}: fallback comparison`, [
    { label: "Main plan year-end total", cents: group.scenarios.expected.mainCents },
    { label: "Additional contingency funding", cents: group.scenarios.expected.contingencyCents },
    { label: "Year-end total with contingency", cents: group.scenarios.expected.combinedCents, emphasis: true },
    { label: "Remaining with contingency", cents: group.scenarios.expected.remainingCents },
    { label: "Above goal with contingency", cents: group.scenarios.expected.aboveCents },
  ]);
  const fallbackAvailable = contingency.every(group => group.scenarios.expected.contingencyCents !== null);
  const fallbackEntries = fallbackAvailable ? data.contingency.entries.filter(item => !item.archived) : [];
  add("Contingency entries", fallbackEntries.map(item => ({ label: item.label, cents: item.cents,
    note: `${CONTINGENCY_GOALS[item.goal]} / ${item.conditions}` })), [!fallbackAvailable ? "Contingency funding is unavailable, not zero. Main totals are unaffected."
    : !fallbackEntries.length ? "No contingency funding entered." : "Expected amounts shown. Excel includes all three scenarios and entry details. Do not add these funds to the main totals."]);

  add("Funding detail", [], ["The source amounts below explain the totals. They are not additional amounts to add again."], true);
  add("Historical cash overlap adjustments", [
    { label: "Historical cash estimate before adjustments", cents: expected.overlap.grossCents },
    { label: "Less reviewed overlap", cents: expected.overlap.deductionCents === null ? null : expected.overlap.deductionCents === 0 ? 0 : -expected.overlap.deductionCents },
    { label: "Net historical cash estimate", cents: expected.overlap.netCents, emphasis: true },
    ...["tax", "cash"].map(kind => ({ label: `${kind === "tax" ? "Gift tax" : "Budget cash"} percentages (Conservative / Expected / High-end)`,
      text: `${percentageLabel(rates[kind].conservativeBps)} / 100% / ${percentageLabel(rates[kind].highEndBps)}` })),
  ], [expected.overlap.error || "Percentages apply to net historical estimates after overlap review, before campaign funding allocation. Expected stays at 100%.",
    "Gift tax starts at 10% of eligible receipts. Credits keep their sign. See Excel for detailed adjustments."]);
  const manual = (config.fixedContributions || []).filter(item => !item.archived);
  for (const [key, label] of Object.entries(MANUAL_FUNDING_SOURCES)) {
    const entries = manual.filter(item => contributionFundingSource(item) === key);
    if (!entries.length) continue;
    add(label, entries.map(item => ({ label: item.label, cents: item.cents,
      note: RECEIPT_STATUS_LABELS[contributionReceiptStatus(item)] })),
    [key === "prior_year" ? "Unused prior-year funds approved by Finance, not new gifts this year."
      : "Other revenue for this year entered manually, such as endowment and LINE funding; not new cash gifts from NXT.",
      "Entries count once regardless of receipt status. Expected does not mean received."]);
  }
  const savings = goal.savings.available ? data.savings?.entries.filter(item => !item.archived) || [] : [];
  add("Operating and salary savings", savings.map(item => ({ label: item.label, cents: item.cents,
    note: `${SAVINGS_CATEGORIES[item.category]} / ${SAVINGS_STATUSES[item.status]}` })),
  [!goal.savings.available ? "Savings are unavailable; combined totals are held." : !savings.length ? "No active savings entries." : "Realized savings count toward their corresponding goals. Expected savings appear in the bars and projections, not the Counted + pledged headline."]);
  const cashGroups = visibleCashFunds(cashData?.snapshot?.groups);
  add("Budget-relieving cash by fund", cashGroups.map(group => ({
    label: cashData.source?.fundNames?.[group.key] || BUDGET_CASH_GROUPS.find(item => item.key === group.key)?.label || group.label || "Other scholarships",
    cents: group.receivedCents,
  })), [cashGroups.length ? "Gross source cash, before the campaign funding allocation shown above."
    : cashData?.snapshot?.receivedCents === 0 ? "No net cash received to date." : "No saved cash breakdown is available."]);
  if (goal.salary?.impactExcludedCents > 0) add("Impact Fund allocation", [
    { label: "Campaign goal", cents: goal.salary.impactAllocatedCents },
    { label: "P&L goal", cents: goal.salary.receivedCents - goal.salary.impactAllocatedCents - goal.salary.impactExcludedCents },
    { label: "Excluded from both goals", cents: goal.salary.impactExcludedCents },
  ], ["Breakdown of the gross Impact Fund total above, not additional funding."]);

  const sourceRows = [
    ["Gift re-investment / query 31074", data.snapshot?.refreshedAt],
    ["Budget-relieving cash / query 31075", cashData?.snapshot?.refreshedAt],
    ["Pledge installments / query 31076", pledgeData?.snapshot?.refreshedAt],
    ...(comparison === undefined ? [] : [
      ["Prior-year gift tax / query 31162", comparison?.tax?.refreshedAt],
      ["Prior-year budget cash / query 31163", comparison?.cash?.refreshedAt],
    ]),
  ].map(([label, stamp]) => ({ label, text: revenueExportStamp(stamp) }));
  sourceRows.push({ label: "Opportunity forecast pledge check", text: revenueExportStamp(opportunityForecast?.pledgeRefreshedAt),
    note: "Date of the saved pledge list used to check overlap, not a live NXT refresh." });
  const window = comparison?.tax?.window;
  add("Source dates and reporting basis", sourceRows, [
    "This PDF captures saved data at export time. Exporting does not refresh NXT, save drafts, or change any record. Sources may have different update dates.",
    ...(window?.active ? [window.empty ? "No future days remain in this fiscal year's comparison."
      : `Prior-year comparison period: ${window.startsOn} through ${window.endsOn}, inclusive. Its start advances daily at midnight Eastern.`] : []),
    "Missing or unverified totals are shown as Awaiting source, never as zero. This summary excludes individual pledge and opportunity lists and edit history.",
  ], true);
  addProgressBreakdown();
  return { title: FY_REVENUE_TITLE, period: `${config.label} | ${config.startsOn} through ${config.endsOn}`,
    generatedAt: now.toISOString(), filename: `JU-${String(config.label).replace(/[^a-z0-9-]/gi, "")}-Revenue-Goals-${now.toLocaleDateString("en-CA", { timeZone: "America/New_York" })}.pdf`, blocks,
    warning: !goal.activeFiscalYear ? "Fiscal-year settings need updating. Combined totals are unavailable."
      : goal.totalCents === null || expected.totalCents === null || (goal.salary && salary.projected === null)
        ? "Some totals are awaiting saved or verified sources. Do not treat this as a complete projection." : "" };
}
