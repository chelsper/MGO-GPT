import { FY_REVENUE_TITLE, EXISTING_CASH_LABEL, REVENUE_GOAL_LABELS } from "@/utils/fyRevenueGoals";
import { visibleCashFunds } from "@/utils/fyBudgetCash";
import { unrestrictedRevenueGoal } from "@/utils/unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "@/utils/fySamePeriodGoal";
import { comparisonPercentages, scaleComparisonCents, percentageLabel } from "@/utils/comparisonPercentages";
import { samePeriodEstimates, easternRevenueDay } from "@/utils/fySamePeriod";
import { revenueScenarioBreakdown, REVENUE_SCENARIOS, SCENARIO_LABELS } from "@/utils/revenueScenarioBreakdown";
import { contributionReceiptStatus, contributionFundingSource, MANUAL_FUNDING_SOURCES, RECEIPT_STATUS_LABELS } from "@/utils/manualRevenueContributions";
import { revenueExportStamp } from "@/utils/revenueGoalExport";
import { campaignEstimateRows, goalPledgedCoverage, salaryObligationRows, revenuePledgedCoverage, coverageWithExpectedSavings } from "@/utils/revenueGoalDisplay";
import { installmentScenario } from "@/utils/pledgePlanning";
import { revenueFundingStatement, FUNDING_SECTIONS } from "@/utils/revenueFundingStatement";
import { CONTINGENCY_GOALS, CONTINGENCY_NOTE, contingencyFundingComparison } from "@/utils/contingencyFunding";

const money = value => Number.isSafeInteger(value) ? value / 100 : null;
const primitive = value => value == null ? null : typeof value === "number" ? value : String(value);

// App export uses the existing ExcelJS runtime. Donor text is always a string,
// never an Excel formula, hyperlink object, or executable worksheet expression.
export async function revenueGoalWorkbook(sources, now = new Date()) {
  const { default: ExcelJS } = await import("exceljs");
  const { data, cashData, pledgeData, opportunityForecast, samePeriodData } = sources;
  const config = data.goal;
  const comparison = samePeriodEstimates(samePeriodData, now, cashData?.source?.fundNames?.impact || config.salaryGoal?.fundName);
  const goal = unrestrictedRevenueGoal(config, data.snapshot, cashData?.snapshot, now, cashData?.source?.fundNames, data.savings ?? null);
  const expected = projectedRevenueGoal(config, goal, pledgeData?.snapshot, opportunityForecast, comparison);
  const rates = comparisonPercentages(config);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "JUMGOGPT"; workbook.created = now; workbook.calcProperties.fullCalcOnLoad = true;
  const currency = '"$"#,##0.00;[Red]("$"#,##0.00);"$"0.00';
  function sheet(name, title, headers, rows, moneyColumns = [], note = "") {
    const ws = workbook.addWorksheet(name, { views: [{ state: "frozen", xSplit: 1, ySplit: 6, showGridLines: false }] });
    ws.getColumn(1).width = 2;
    headers.forEach((label, index) => { ws.getColumn(index + 2).width = index === 0 ? 37 : moneyColumns.includes(index) ? 19 : index === headers.length - 1 ? 56 : 29; });
    ws.getCell("B2").value = title; ws.getCell("B3").value = name;
    ws.mergeCells(2, 2, 2, headers.length + 1); ws.mergeCells(3, 2, 3, headers.length + 1);
    ws.getCell("B4").value = `${config.label} | ${config.startsOn} through ${config.endsOn} | Exported ${revenueExportStamp(now.toISOString())}`;
    ws.getCell("B5").value = note;
    ws.mergeCells(4, 2, 4, headers.length + 1); ws.mergeCells(5, 2, 5, headers.length + 1);
    ws.getRow(4).height = 28; ws.getRow(5).height = 42;
    headers.forEach((label, index) => { ws.getCell(6, index + 2).value = label; });
    rows.forEach((values, index) => { values.forEach((value, column) => { ws.getCell(index + 7, column + 2).value = primitive(value); }); });
    ws.eachRow(row => {
      row.font = { name: "Helvetica Neue", size: 10, color: { argb: "FF183F35" } };
      row.alignment = { vertical: "middle", wrapText: true };
      if (row.number >= 7) {
        let lines = 1;
        row.eachCell((cell, column) => { lines = Math.max(lines, ...String(cell.value ?? "").split("\n").map(text => Math.ceil(text.length / Math.max(10, ws.getColumn(column).width - 4)))); });
        row.height = Math.min(409, Math.max(28, lines * 14 + 8));
      }
    });
    ws.getRow(2).font = { name: "Helvetica Neue", size: 14, bold: true, color: { argb: "FF183F35" } }; ws.getRow(2).height = 25;
    for (let col = 2; col <= headers.length + 1; col++) ws.getCell(2, col).border = { bottom: { style: "thin", color: { argb: "FFB8CBC4" } } };
    ws.getRow(6).font = { name: "Helvetica Neue", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF006B57" } }; ws.getRow(6).height = 32;
    for (const index of moneyColumns) ws.getColumn(index + 2).numFmt = currency;
    if (rows.length) ws.autoFilter = { from: { row: 6, column: 2 }, to: { row: rows.length + 6, column: headers.length + 1 } };
    ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:6" };
    return ws;
  }
  const summaryRows = [];
  for (const group of revenueScenarioBreakdown(config, goal, expected)) {
    summaryRows.push([group.label, "Annual goal", ...REVENUE_SCENARIOS.map(() => money(group.targetCents)), "Administrator-maintained goal"]);
    for (const [key, label, basis] of [
      ["counted", "Counted", "Received gifts, Finance-approved manual funding and realized savings; after campaign funding allocation"],
      ["pledged", "Pledged", "Adjusted unpaid FY installments; see Pledged and Allocations"],
      ["covered", "Counted + pledged", "Subtotal of Counted and Pledged, not received cash; do not add again"],
      ["remainingPledged", "Remaining after pledges", "Annual goal less Counted + pledged, minimum zero"],
      ["projected", "Projected", "Opportunity forecasts, expected savings and prior-year-based estimates; see supporting tabs"],
      ["total", "Year-end total", "Counted + Pledged + Projected"],
      ["remaining", "Remaining after projection", "Annual goal less year-end total, minimum zero"],
    ]) summaryRows.push([group.label, label, ...REVENUE_SCENARIOS.map(scenario => {
      const item = group.scenarios[scenario];
      const coverage = goalPledgedCoverage(group.targetCents, item.counted,
        goal.salary && !Number.isSafeInteger(expected.scenarios[scenario].salaryExpectedCents) ? null : item.pledged);
      return money(key === "covered" ? coverage?.totalCents : key === "remainingPledged" ? coverage?.remainingCents : item[key]);
    }), basis]);
  }
  const summary = sheet("Summary", FY_REVENUE_TITLE, ["Goal", "Category", ...REVENUE_SCENARIOS.map(key => SCENARIO_LABELS[key]), "Where it comes from"], summaryRows, [2, 3, 4],
    "Saved report snapshot, not a new NXT refresh. Blank amounts mean awaiting a source, not zero. Scenarios are alternatives, not additional funding.");
  for (let offset = 0; offset < summaryRows.length; offset += 8) {
    for (const column of [4, 5, 6]) {
      const totalRow = offset + 13, goalRow = offset + 7, remainingRow = offset + 14;
      const letter = summary.getColumn(column).letter;
      const total = summary.getCell(totalRow, column).value, remaining = summary.getCell(remainingRow, column).value;
      const covered = summary.getCell(goalRow + 3, column).value, afterPledges = summary.getCell(goalRow + 4, column).value;
      if (typeof covered === "number") summary.getCell(goalRow + 3, column).value = { formula: `SUM(${letter}${goalRow + 1}:${letter}${goalRow + 2})`, result: covered };
      if (typeof afterPledges === "number") summary.getCell(goalRow + 4, column).value = { formula: `MAX(0,${letter}${goalRow}-${letter}${goalRow + 3})`, result: afterPledges };
      if (typeof total === "number") summary.getCell(totalRow, column).value = { formula: `SUM(${letter}${goalRow + 1}:${letter}${goalRow + 2},${letter}${goalRow + 5})`, result: total };
      if (typeof remaining === "number") summary.getCell(remainingRow, column).value = { formula: `MAX(0,${letter}${goalRow}-${letter}${totalRow})`, result: remaining };
    }
    for (const row of [offset + 10, offset + 13]) summary.getRow(row).font = { name: "Helvetica Neue", size: 10, bold: true, color: { argb: "FF183F35" } };
  }
  const statements = revenueFundingStatement(config, goal, expected);
  const statementRows = statements.flatMap(group => group.rows.map(row => [group.label, row.label,
    ...REVENUE_SCENARIOS.map(key => money(row.values[key])), row.note || FUNDING_SECTIONS.find(section => section.key === row.section)?.note || "Goal comparison, not additional funding"]));
  const statement = sheet("Funding Statement", "Funding statement by goal and source", ["Goal", "Funding line", ...REVENUE_SCENARIOS.map(key => SCENARIO_LABELS[key]), "Explanation"], statementRows, [2, 3, 4],
    "Counted + pledged + projected = year-end total. Subtotals are not extra funding. Blank amounts await a source; they are not zero. Each scenario is an alternative.");
  statement.autoFilter = undefined;
  let statementOffset = 7;
  for (const group of statements) {
    const positions = new Map(group.rows.map((row, index) => [row.key, statementOffset + index]));
    for (const row of group.rows) {
      const number = positions.get(row.key);
      for (const column of [4, 5, 6]) {
        const cell = statement.getCell(number, column), letter = statement.getColumn(column).letter;
        if (typeof cell.value !== "number") continue;
        if (row.components) {
          const refs = row.components.map(key => `${letter}${positions.get(key)}`).join(",");
          cell.value = { formula: `IF(COUNT(${refs})=${row.components.length},SUM(${refs}),"")`, result: cell.value };
        } else if (["remaining", "above"].includes(row.key)) {
          const target = `${letter}${positions.get("target")}`, total = `${letter}${positions.get("total")}`;
          cell.value = { formula: `IF(COUNT(${target},${total})=2,MAX(0,${row.key === "remaining" ? `${target}-${total}` : `${total}-${target}`}),"")`, result: cell.value };
        }
      }
      if (row.kind === "subtotal" || row.kind === "total") {
        statement.getRow(number).font = { name: "Helvetica Neue", size: 10, bold: true, color: { argb: "FF183F35" } };
        for (let column = 2; column <= 7; column++) statement.getCell(number, column).border = {
          top: { style: "thin", color: { argb: "FF77998B" } },
          ...(row.kind === "total" ? { bottom: { style: "double", color: { argb: "FF006B57" } } } : {}),
        };
      }
    }
    statementOffset += group.rows.length;
  }
  const fallback = contingencyFundingComparison(revenueScenarioBreakdown(config, goal, expected), data.contingency, config.startsOn);
  const fallbackRows = fallback.flatMap(group => [
    ["mainCents", "Main plan year-end total"], ["contingencyCents", "Additional contingency funding"],
    ["combinedCents", "Year-end total with contingency"], ["remainingCents", "Remaining with contingency"], ["aboveCents", "Above goal with contingency"],
  ].map(([key, label]) => [group.label, label, ...REVENUE_SCENARIOS.map(scenario => money(group.scenarios[scenario][key]))]));
  const fallbackSheet = sheet("With Contingency", "Optional fallback comparison", ["Goal", "Funding line", ...REVENUE_SCENARIOS.map(key => SCENARIO_LABELS[key])], fallbackRows, [2, 3, 4],
    "Not the main plan. Summary and Funding Statement exclude contingency. Campaign contingency fills the remaining gap first. Any excess goes to P&L in this view. Blank amounts are unknown, not zero.");
  fallbackSheet.autoFilter = undefined;
  fallback.forEach((group, index) => {
    const start = 7 + index * 5;
    for (const column of [4, 5, 6]) {
      const letter = fallbackSheet.getColumn(column).letter, cell = fallbackSheet.getCell(start + 2, column);
      if (typeof cell.value === "number") cell.value = { formula: `IF(COUNT(${letter}${start}:${letter}${start + 1})=2,SUM(${letter}${start}:${letter}${start + 1}),"")`, result: cell.value };
    }
    fallbackSheet.getRow(start + 2).font = { name: "Helvetica Neue", size: 10, bold: true, color: { argb: "FF183F35" } };
  });
  const fallbackAvailable = fallback.every(group => group.scenarios.expected.contingencyCents !== null);
  sheet("Contingency Entries", "Contingency Funding: manual fallback entries", ["Item", "Goal", "Conservative", "Expected", "High-end", "When it could be used", "Last changed", "Reason"],
    (fallbackAvailable ? data.contingency.entries : []).filter(item => !item.archived).map(item => [item.label, CONTINGENCY_GOALS[item.goal],
      money(item.conservativeCents ?? item.cents), money(item.cents), money(item.highEndCents ?? item.cents), item.conditions,
      item.updatedAt ? `${revenueExportStamp(item.updatedAt)} / ${item.updatedBy || ""}` : "", item.reason]), [2, 3, 4],
    fallbackAvailable ? CONTINGENCY_NOTE : "Contingency entries are unavailable, not zero. The main plan is unaffected.");

  for (const [key, title] of Object.entries(MANUAL_FUNDING_SOURCES)) sheet(key === "prior_year" ? "Prior-Year Funds" : "Other Current-Year Revenue", title, ["Item", "Receipt status", "Conservative", "Expected", "High-end", "Receipt date", "Expected date", "Source / approval note"],
    (config.manual?.entries || config.fixedContributions || []).filter(item => !item.archived && contributionFundingSource(item) === key).map(item => [item.label,
      RECEIPT_STATUS_LABELS[contributionReceiptStatus(item)], money(item.conservativeCents ?? item.cents), money(item.cents), money(item.highEndCents ?? item.cents),
      item.receivedDate, item.expectedDate, item.reason]), [2, 3, 4],
    `${key === "prior_year" ? "Unused prior-year funds approved by Finance." : "Other current-year revenue, such as endowment and LINE funding, entered manually."} Counted once toward the goal, not new NXT cash gifts. Blank optional scenarios use Expected.`);
  sheet("Pledged", "Pledged installments due this fiscal year", ["Donor", "Fund", "Due date", "Unpaid balance", "Expected eligible toward goals", "Adjustment / review", "Pledge reference", "Expected campaign funding portion", "Expected revenue portion", "Goal split / review", "Conservative eligible", "Conservative campaign support", "Conservative revenue", "High-end eligible", "High-end campaign support", "High-end revenue"],
    (pledgeData?.rows || []).map(item => [item.name, item.fundName, item.dueDate, money(item.outstandingCents), money(item.countableCents),
      item.plan ? (item.plan.needsReview ? "Plan needs review; excluded in all scenarios" : item.plan.reason) : item.adjustment?.needsReview ? "Adjustment needs review; excluded until reviewed" : item.adjustment?.reason || "", item.giftId,
      money(item.salaryAllocationCents), money(item.revenueAllocationCents), item.plan ? "Separate scenario splits" : item.allocation?.needsReview ? "Goal split needs review; excluded until reviewed" : item.allocation?.reason || "Automatic allocation",
      ...["conservative", "highEnd"].flatMap(key => { const scenario = installmentScenario(item, key); return [money(scenario.countableCents), money(scenario.salaryAllocationCents), money(scenario.revenueAllocationCents)]; }),
    ]), [3, 4, 7, 8, 10, 11, 12, 13, 14, 15],
    "Scenarios are alternatives, not additional gifts. Expected supplies the main tallies. Saved splits override the automatic rule and retain their percentages as balances fall. Excluded dollars stay excluded and approvals are capped at the unpaid balance. Blank split columns mean automatic allocation; see Allocations for totals. No NXT fund designations change.");
  sheet("Opportunities", "Projected opportunity installments", ["Donor", "Opportunity", "Conservative total", "Expected total", "High-end total", "Review status", "Source note",
    "Conservative campaign", "Conservative P&L", "Expected campaign", "Expected P&L", "High-end campaign", "High-end P&L"],
    (opportunityForecast?.entries || []).map(item => [item.constituentName, item.title, money(item.countedConservativeCents), money(item.countedCents), money(item.countedHighEndCents), item.issue || "Included", item.reason,
      ...["Conservative", "", "HighEnd"].flatMap(prefix => {
        const total = item[`counted${prefix}Cents`], campaign = item[`counted${prefix}CampaignCents`] ?? 0;
        return [money(campaign), money(total - campaign)];
      })]), [2, 3, 4, 7, 8, 9, 10, 11, 12],
    "Campaign plus P&L equals each scenario total. These are portions, not additional amounts. Held or changed opportunities are excluded from both goals.");
  sheet("Savings", "Operating and salary savings", ["Item", "Goal", "Status", "Amount", "Source note"],
    (data.savings?.entries || []).filter(item => !item.archived).map(item => [item.label,
      item.category === "operating" ? REVENUE_GOAL_LABELS.unrestricted : item.category === "salary" ? REVENUE_GOAL_LABELS.salary : null,
      item.status, money(item.cents), item.reason]), [3],
    "Costs avoided, not cash received. Realized savings are Counted; expected savings are Projected. Campaign funding allocations may cap the amount used.");
  sheet("Cash Sources", "Received cash source totals", ["Source / fund", "Gross amount", "Basis"], [
    ["Gift re-investment eligible receipts", money(data.snapshot?.receivedCents), "Query 31074; only the 10% set-aside is allocated"],
    ["Gift re-investment (10%)", money(goal.reinvestmentCents), "Included in the eligible receipts above; do not add twice"],
    ...visibleCashFunds(cashData?.snapshot?.funds || cashData?.snapshot?.groups).map(item => [item.name || cashData.source?.fundNames?.[item.key] || item.label || item.key, money(item.receivedCents), "Query 31075; before campaign funding allocation"]),
    ...(goal.salary?.impactExcludedCents > 0 ? [["Impact Fund: excluded from both goals", money(goal.salary.impactExcludedCents), "Included in gross cash above, not in either goal"]] : []),
  ], [1], "Source figures are supporting detail, not extra funding. This sheet shows fund totals, not donor-level gift rows.");
  sheet("Comparison Estimates", "Prior-year-based estimates for the remaining fiscal year", ["Category", "Historical receipts", "Conservative", "Expected", "High-end", "From", "Through"],
    ["tax", "cash"].map(kind => { const item = expected.overlap.comparison?.[kind]; return [kind === "tax" ? "Gift tax (10%)" : "Budget-relieving cash",
      money(item?.receivedCents), money(scaleComparisonCents(item?.cents, rates[kind].conservativeBps)), money(item?.cents),
      money(scaleComparisonCents(item?.cents, rates[kind].highEndBps)), item?.window?.startsOn, item?.window?.endsOn]; }), [1, 2, 3, 4],
    "Historical receipts are gross. Scenarios use saved percentages after reviewed overlaps and before campaign funding allocation. See Projection Settings. Expected stays at 100%; gift tax first takes 10% of eligible receipts.");
  sheet("Projection Settings", "Historical projection percentages", ["Estimate", "Conservative", "Expected", "High-end", "Last changed", "Reason"],
    ["tax", "cash"].map(kind => [kind === "tax" ? "Gift tax" : "Budget-relieving cash", percentageLabel(rates[kind].conservativeBps), "100%", percentageLabel(rates[kind].highEndBps),
      config.comparisonPercentages?.updatedAt ? `${config.comparisonPercentages.updatedBy} / ${revenueExportStamp(config.comparisonPercentages.updatedAt)}` : "Default settings",
      config.comparisonPercentages?.reason || "Original 80% Conservative / 100% High-end"]), [],
    "Applies only to net historical estimates, not to received funding, pledges, savings or entered opportunity amounts. Refunds retain their sign. Percentages do not write to NXT.");
  sheet("Forecast Overlaps", "Reviewed historical cash overlaps", ["Opportunity / item", "Historical date", "Fund", "Reviewed amount", "Deduction now", "Status / explanation"], [
    ["Historical cash estimate before adjustments", null, null, null, money(expected.overlap.grossCents), "Before campaign funding allocation"],
    ["Less reviewed overlap", null, null, null, money(expected.overlap.deductionCents === null ? null : -expected.overlap.deductionCents), expected.overlap.error || "Reviewed portions replaced by opportunity scenarios"],
    ["Net historical cash estimate", null, null, null, money(expected.overlap.netCents), "Allocated between goals; not extra funding"],
    ...expected.overlap.rows.map(item => [item.label, item.date, item.fundName, money(item.cents), money(expected.overlap.ready ? item.appliedCents : null), `${item.status}. ${item.reason || ""}`]),
  ], [3, 4], "The first three rows reconcile the estimate. Detail deductions below are positive amounts removed, not additional funding. Expired or uncounted opportunities have no deduction. NXT is unchanged.");
  if (goal.salary) sheet("Campaign Funding Obligation", "Campaign funding obligation", ["Source / obligation", "Amount", "Explanation"],
    salaryObligationRows(config, goal, expected).map(row => [row.label, money(row.cents), row.note || "Current funding rules preserved"]), [1],
    "Any uncovered obligation requires operating-budget support outside this report. Savings are not cash repayments. Future pledges and estimates are not yet available funding; transfers to Finance are not tracked.");
  const allocations = [];
  for (const key of REVENUE_SCENARIOS) {
    const item = expected.scenarios[key];
    for (const [label, value] of [["P&L pledged", item.expectedCents], ["Campaign funding pledged", item.salaryExpectedCents],
      ["P&L budget cash estimate", item.samePeriodCashCents], ["P&L gift tax estimate", item.samePeriodTaxCents],
      ...campaignEstimateRows(config, item).map(row => [`Campaign: ${row.label}`, row.cents]),
      ["P&L opportunity forecast", item.opportunityExpectedCents],
      ["Campaign opportunity forecast", item.salaryOpportunityCents],
      ["Expected operating savings", item.operatingSavingsExpectedCents], ["Expected salary savings", item.salarySavingsProjectedCents],
      ["Campaign: less excess applied to P&L", item.campaignTransferCents === null ? null : -item.campaignTransferCents],
      ["P&L: excess above the Campaign goal", item.campaignTransferCents]])
      allocations.push([SCENARIO_LABELS[key], label, money(value)]);
  }
  const coverage = revenuePledgedCoverage(config, goal, expected);
  for (const [label, target, covered, savings] of [["P&L", config.cents, coverage.unrestricted, expected.operatingSavingsExpectedCents],
    ...(goal.salary ? [["Campaign funding", goal.salary.targetCents, coverage.salary, expected.salarySavingsExpectedCents]] : [])]) {
    const bar = coverageWithExpectedSavings(target, covered, savings);
    allocations.push(["Expected / bar subtotal", `${label}: counted + pledged + expected savings`, money(bar?.totalCents)]);
    allocations.push(["Expected / bar remainder", `${label}: remaining after expected savings`, money(bar?.remainingCents)]);
  }
  sheet("Allocations", "How future funding is split between goals", ["Scenario", "Component", "Amount"], allocations, [2],
    "Campaign funding above the goal goes to P&L. The two adjustment lines offset each other. Bar subtotals include expected savings. These components are already in Summary and must not be added again.");
  sheet("Sources and Notes", "Source dates and reporting rules", ["Source", "Saved date / explanation"], [
    ["Gift re-investment / query 31074", revenueExportStamp(data.snapshot?.refreshedAt)],
    ["Budget-relieving cash / query 31075", revenueExportStamp(cashData?.snapshot?.refreshedAt)],
    ["Pledged installments / query 31076", revenueExportStamp(pledgeData?.snapshot?.refreshedAt)],
    ["Gift tax comparison / query 31162", revenueExportStamp(comparison?.tax?.refreshedAt)],
    ["Budget cash comparison / query 31163", revenueExportStamp(comparison?.cash?.refreshedAt)],
    ["Opportunity pledge check", revenueExportStamp(opportunityForecast?.pledgeRefreshedAt)],
    ["Availability", expected.totalCents === null ? "Some sources are unavailable or unverified. Blank totals are not zero." : "Required sources were available for the Expected total."],
    ["Workbook scope", "Read-only reporting snapshot. Editing this workbook never updates JUMGOGPT or NXT. Re-export after app changes."],
    ["Scenario rule", "Expected is the working estimate. Optional blank amounts use Expected. Historical scenarios use Projection Settings after reviewed overlaps, before allocation between goals."],
  ], [], "Sources can have different saved dates. Exporting does not refresh or write to NXT.");
  return { bytes: await workbook.xlsx.writeBuffer(), filename: `JU-${config.label}-Revenue-Goals-${easternRevenueDay(now)}.xlsx` };
}
