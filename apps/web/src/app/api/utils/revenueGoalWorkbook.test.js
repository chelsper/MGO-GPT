// @vitest-environment node
import { expect, it } from "vitest";
import ExcelJS from "exceljs";
import { revenueGoalWorkbook } from "./revenueGoalWorkbook";
import { revenueExportFixture, exportTime } from "../../../../test/fixtures/revenueExport.mjs";
import { revenueOverlapFixture } from "../../../../test/fixtures/revenueOverlap.mjs";
import { editForecastOverlap } from "@/utils/revenueForecastOverlaps";
import { revenueGoalExport } from "@/utils/revenueGoalExport";
import { previewGoalTotals } from "@/utils/revenueChangePreview";
import { parseComparisonPercentages } from "@/utils/comparisonPercentages";
import { revenueFundingStatement } from "@/utils/revenueFundingStatement";
import { unrestrictedRevenueGoal } from "@/utils/unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "@/utils/fySamePeriodGoal";
import { samePeriodEstimates } from "@/utils/fySamePeriod";
import { contingencyFixture, contingencyEntry } from "../../../../test/fixtures/contingency.mjs";
import { createPledgePlan, plannedInstallment, pledgePlanningTotals, PLEDGE_SCENARIOS } from "@/utils/pledgePlanning";
import { revenuePreviewFixture } from "../../../../test/fixtures/revenuePreview.mjs";

async function exported(input = revenueExportFixture()) {
  const result = await revenueGoalWorkbook(input, exportTime);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(result.bytes);
  return { workbook, result };
}
it("keeps opportunity splits in projections and reconciles PDF and Excel to their scenario portions", async () => {
  const input = revenueExportFixture();
  Object.assign(input.opportunityForecast, { campaignTotalCents: 1500000, conservativeCampaignTotalCents: 0, highEndCampaignTotalCents: 4000000,
    entries: [{ constituentName: "Sample", title: "Opportunity", countedConservativeCents: 0, countedCents: 5000000, countedHighEndCents: 10000000,
      countedConservativeCampaignCents: 0, countedCampaignCents: 1500000, countedHighEndCampaignCents: 4000000 }] });
  const { workbook } = await exported(input);
  expect(workbook.getWorksheet("Opportunities").getRow(7).values.slice(9, 15)).toEqual([0, 0, 15000, 35000, 40000, 60000]);
  const rows = workbook.getWorksheet("Allocations").getSheetValues();
  expect(rows.find(row => row?.[2] === "Expected" && row?.[3] === "Campaign opportunity forecast")[4]).toBe(15000);
  const report = revenueGoalExport(input, exportTime), lines = report.blocks.filter(b => b.title === "3. Projected").flatMap(b => b.rows);
  expect(lines.find(r => r.label === "Opportunity forecasts").cents).toBe(3500000);
  expect(lines.find(r => r.label === "Campaign opportunity forecasts").cents).toBe(1500000);
});
it("reconciles both sides of the Campaign excess in the PDF, workbook formulas and summary", async () => {
  const input = revenueExportFixture();
  input.data.goal.salaryGoal.cents = 50000000;
  Object.assign(input.opportunityForecast, { campaignTotalCents: 5000000, conservativeCampaignTotalCents: 0, highEndCampaignTotalCents: 10000000 });
  const { workbook } = await exported(input);
  const summary = workbook.getWorksheet("Summary");
  expect(summary.getCell("E13").value.result).toBe(1580000);
  expect(summary.getCell("E21").value.result).toBe(500000);
  const rows = workbook.getWorksheet("Funding Statement").getSheetValues();
  const pdf = revenueGoalExport(input, exportTime).blocks.filter(block => block.title === "3. Projected").flatMap(block => block.rows);
  for (const [label, sign] of [["Excess above the Campaign goal", 1], ["Less: excess applied to P&L", -1]]) {
    const line = rows.find(row => row?.[3] === label);
    expect(line.slice(4, 7)).toEqual([100000, 170000, 220000].map(amount => sign * amount));
    expect(pdf.find(row => row.label === label).cents).toBe(sign * 17000000);
  }
});
it("keeps both export goal labels and omits zero cash funds without dropping credits", async () => {
  const input = revenueExportFixture();
  const snapshot = input.cashData.snapshot;
  snapshot.groups.push({ key: "parent", label: "JU Parents Fund", receivedCents: 0 });
  snapshot.groups.push({ key: "scholarship", label: "JU Scholarship Fund", receivedCents: -100 });
  snapshot.receivedCents -= 100;
  snapshot.funds = snapshot.groups.map(group => ({ name: group.label || group.key, receivedCents: group.receivedCents }));
  const { workbook } = await exported(input);
  const summary = workbook.getWorksheet("Summary");
  expect(summary.getCell("B7").value).toBe("P&L goal");
  expect(summary.getCell("B15").value).toBe("Campaign goal");
  const savings = workbook.getWorksheet("Savings");
  expect(savings.getCell("C7").value).toBe("P&L goal");
  expect(savings.getCell("C8").value).toBe("Campaign goal");
  const cash = workbook.getWorksheet("Cash Sources").getSheetValues();
  expect(cash.some(row => row?.[2] === "JU Parents Fund")).toBe(false);
  expect(cash.some(row => row?.[2] === "JU Scholarship Fund" && row[3] === -1)).toBe(true);
  const block = revenueGoalExport(input, exportTime).blocks.find(item => item.title === "Budget-relieving cash by fund");
  expect(block.rows.map(row => row.label)).not.toContain("JU Parents Fund");
  expect(block.rows).toContainEqual({ label: "JU Scholarship Fund", cents: -100 });
  expect(block.rows.reduce((sum, row) => sum + row.cents, 0)).toBe(snapshot.receivedCents);
});
it("reconciles per-payment scenarios and goal splits across preview, PDF, and Excel", async () => {
  const input = revenueExportFixture(), sources = revenuePreviewFixture(), row = sources.pledgeData.rows[0];
  const plan = createPledgePlan(row, { conservative: { amount: "80000", salaryAmount: "10000" }, expected: { amount: "100000", salaryAmount: "40000" }, highEnd: { amount: "200000", salaryAmount: "20000" } });
  input.pledgeData = sources.pledgeData;
  input.pledgeData.rows[0] = plannedInstallment(row, { ...plan, reason: "Reviewed fictional plan" });
  const scenarios = Object.fromEntries(PLEDGE_SCENARIOS.map(key => [key, pledgePlanningTotals(input.pledgeData.rows, key)]));
  Object.assign(input.pledgeData.snapshot, scenarios.expected, { scenarios });
  const totals = previewGoalTotals({ ...sources, pledgeData: input.pledgeData });
  const { workbook } = await exported(input), pdf = revenueGoalExport(input, exportTime);
  const summary = workbook.getWorksheet("Summary"), sheet = workbook.getWorksheet("Pledged");
  expect(["L7", "M7", "N7", "O7", "P7", "Q7"].map(cell => sheet.getCell(cell).value)).toEqual([80000, 10000, 70000, 200000, 20000, 180000]);
  expect(["F7", "I7", "J7"].map(cell => sheet.getCell(cell).value)).toEqual([100000, 40000, 60000]);
  for (const [column, field] of [["D", "conservativeCents"], ["E", "projectedCents"], ["F", "highEndCents"]]) {
    expect(summary.getCell(`${column}13`).value.result).toBe(totals.unrestricted[field] / 100);
    expect(summary.getCell(`${column}21`).value.result).toBe(totals.salary[field] / 100);
  }
  expect(pdf.blocks.find(block => block.title === "P&L goal").rows.find(row => row.label === "Projected year-end total").cents).toBe(totals.unrestricted.projectedCents);
});
it("puts current-year manual revenue in its own PDF and Excel category without changing either goal", async () => {
  const input = revenueExportFixture(), before = await exported(input);
  const current = input.data.goal.fixedContributions[0], prior = input.data.goal.fixedContributions[1];
  current.fundingSource = "other_current_year";
  input.data.goal.manual = { entries: [...input.data.goal.fixedContributions,
    { ...current, key: "archived-current", label: "Archived current-year item", archived: true }] };
  const pdf = revenueGoalExport(input, exportTime), { workbook } = await exported(input);
  const currentSheet = workbook.getWorksheet("Other Current-Year Revenue"), priorSheet = workbook.getWorksheet("Prior-Year Funds");
  expect(JSON.stringify(currentSheet.model)).toContain(current.label);
  expect(JSON.stringify(currentSheet.model)).not.toContain(prior.label);
  expect(JSON.stringify(currentSheet.model)).not.toContain("Archived current-year item");
  expect(JSON.stringify(priorSheet.model)).toContain(prior.label);
  expect(JSON.stringify(priorSheet.model)).not.toContain(current.label);
  expect(pdf.blocks.find(block => block.title === "Other Current-Year Revenue").rows.map(row => row.label)).toEqual([current.label]);
  expect(pdf.blocks.find(block => block.title === "Prior-Year Funds Available").rows.map(row => row.label)).toEqual([prior.label]);
  for (const cell of ["D13", "E13", "F13", "D21", "E21", "F21"])
    expect(workbook.getWorksheet("Summary").getCell(cell).value).toEqual(before.workbook.getWorksheet("Summary").getCell(cell).value);
});
it("reconciles fallback funding in PDF and Excel without changing the main plan, with safe text and missing-data handling", async () => {
  const input = revenueExportFixture();
  input.data.contingency = contingencyFixture([contingencyEntry, { ...contingencyEntry, key: "salary", goal: "salary", label: '=HYPERLINK("https://example.org")' },
    { ...contingencyEntry, key: "old", archived: true, label: "Archived reserve" }]);
  const pdf = revenueGoalExport(input, exportTime), { workbook } = await exported(input);
  expect(pdf.blocks.find(block => block.title === "P&L goal").rows.find(row => row.label === "Projected year-end total").cents).toBe(123000000);
  expect(pdf.blocks.find(block => block.title === "P&L goal: fallback comparison").rows.find(row => row.label === "Year-end total with contingency").cents).toBe(123200000);
  expect(workbook.getWorksheet("Summary").getCell("E13").value.result).toBe(1230000);
  const fallback = workbook.getWorksheet("With Contingency");
  expect(fallback.getCell("E9").value).toEqual({ formula: 'IF(COUNT(E7:E8)=2,SUM(E7:E8),"")', result: 1232000 });
  expect(fallback.getCell("E14").value.result).toBe(850000);
  expect(workbook.getWorksheet("Contingency Entries").getCell("B8").type).toBe(ExcelJS.ValueType.String);
  expect(workbook.getWorksheet("Contingency Entries").rowCount).toBe(8);
  input.data.contingency = null;
  const held = await exported(input); expect(held.workbook.getWorksheet("With Contingency").getCell("E9").value).toBeNull();
  expect(held.workbook.getWorksheet("Summary").getCell("E13").value.result).toBe(1230000);
  expect(revenueGoalExport(input, exportTime).blocks.find(block => block.title === "Contingency entries").notes.join(" ")).toContain("unavailable, not zero");
});
it("reconciles reviewed overlaps across screen math, PDF and workbook and preserves current funding", async () => {
  const input = revenueExportFixture(), { sources, input: draft } = revenueOverlapFixture();
  input.data.goal = sources.config; input.opportunityForecast = sources.opportunityForecast;
  input.data.goal.overlaps.entries = [editForecastOverlap([], "save", draft, sources.comparison, sources.opportunityForecast)];
  const pdf = revenueGoalExport(input, exportTime), { workbook } = await exported(input);
  const row = (title, label) => pdf.blocks.find(block => block.title === title).rows.find(item => item.label === label).cents;
  expect(row("P&L goal", "Projected year-end total")).toBe(119000000);
  expect(row("P&L goal", "Counted toward goal")).toBe(81000000);
  expect(row("Historical cash overlap adjustments", "Net historical cash estimate")).toBe(26000000);
  expect(row("Campaign funding obligation", "Still to cover with current funding")).toBe(35000000);
  expect(workbook.getWorksheet("Summary").getCell("E13").value.result).toBe(1190000);
  expect(workbook.getWorksheet("Comparison Estimates").getCell("E8").value).toBe(260000);
  expect(workbook.getWorksheet("Forecast Overlaps").getCell("F9").value).toBe(260000);
  input.opportunityForecast.entries[0].opportunityVersion = "changed";
  const held = await exported(input);
  expect(held.workbook.getWorksheet("Summary").getCell("E13").value).toBeNull();
  expect(held.workbook.getWorksheet("Forecast Overlaps").getCell("F9").value).toBeNull();
});
it("exports all categories/scenarios with correct formulas, frozen headings, numeric amounts and supporting tabs", async () => {
  const input = revenueExportFixture(), original = structuredClone(input), { workbook, result } = await exported(input);
  expect(input).toEqual(original); expect(result.filename).toBe("JU-FY27-Revenue-Goals-2026-12-07.xlsx");
  expect(workbook.worksheets.map(sheet => sheet.name)).toEqual(["Summary", "Funding Statement", "With Contingency", "Contingency Entries", "Prior-Year Funds", "Other Current-Year Revenue", "Pledged", "Opportunities", "Savings", "Cash Sources", "Comparison Estimates", "Projection Settings", "Forecast Overlaps", "Campaign Funding Obligation", "Allocations", "Sources and Notes"]);
  const sheet = workbook.getWorksheet("Summary");
  expect(sheet.getCell("B2").value).toBe("Revenue for P+L and Campaign Goals");
  expect(sheet.getCell("D13").value).toEqual({ formula: "SUM(D8:D9,D12)", result: 1100000 });
  expect(sheet.getCell("E13").value).toEqual({ formula: "SUM(E8:E9,E12)", result: 1230000 });
  expect(sheet.getCell("F13").value).toEqual({ formula: "SUM(F8:F9,F12)", result: 1280000 });
  expect(sheet.getCell("E14").value).toEqual({ formula: "MAX(0,E7-E13)", result: 5270000 });
  expect(sheet.getCell("E10").value).toEqual({ formula: "SUM(E8:E9)", result: 910000 });
  expect(sheet.getCell("E11").value).toEqual({ formula: "MAX(0,E7-E10)", result: 5590000 });
  expect(sheet.getCell("E18").value.result).toBe(700000);
  expect(sheet.getCell("E21").value.result).toBe(850000);
  expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 6 });
  expect(sheet.getColumn(5).numFmt).toContain("$");
  expect(workbook.getWorksheet("Comparison Estimates").getCell("D7").value).toBe(80000);
});
it("reconciles custom percentages after overlaps across screen, PDF and Excel, including both goals", async () => {
  const input = revenueExportFixture(), { sources, input: draft } = revenueOverlapFixture();
  input.data.goal = sources.config; input.opportunityForecast = sources.opportunityForecast;
  sources.config.overlaps.entries = [editForecastOverlap([], "save", draft, sources.comparison, sources.opportunityForecast)];
  sources.config.comparisonPercentages = { rates: parseComparisonPercentages({ taxConservativePercent: '50', taxHighEndPercent: '120', cashConservativePercent: '60', cashHighEndPercent: '150' }),
    reason: 'Fictional forecast review', updatedBy: 'Fictional Admin', updatedAt: exportTime.toISOString() };
  const screen = previewGoalTotals(sources), pdf = revenueGoalExport(input, exportTime), { workbook } = await exported(input);
  expect(screen.unrestricted).toMatchObject({ conservativeCents: 100600000, projectedCents: 119000000, highEndCents: 139000000 });
  expect(pdf.blocks.find(block => block.title === "P&L year-end scenarios").rows.map(row => row.cents)).toEqual([100600000, 119000000, 139000000]);
  const summary = workbook.getWorksheet("Summary");
  expect(['D13', 'E13', 'F13'].map(cell => summary.getCell(cell).value.result)).toEqual([1006000, 1190000, 1390000]);
  expect(['D21', 'E21', 'F21'].map(cell => summary.getCell(cell).value.result)).toEqual([830000, 850000, 850000]);
  const comparison = workbook.getWorksheet("Comparison Estimates");
  expect(['D7', 'E7', 'F7'].map(cell => comparison.getCell(cell).value)).toEqual([50000, 100000, 120000]);
  expect(['D8', 'E8', 'F8'].map(cell => comparison.getCell(cell).value)).toEqual([156000, 260000, 390000]);
  const settings = workbook.getWorksheet("Projection Settings");
  expect(['C7', 'D7', 'E7'].map(cell => settings.getCell(cell).value)).toEqual(['50%', '100%', '120%']);
  expect(JSON.stringify(settings.model)).toContain('Fictional forecast review');
  const pdfText = JSON.stringify(pdf); expect(pdfText).toContain('50% / 100% / 120%'); expect(pdfText).toContain('60% / 100% / 150%');
});
it("retains full donor/item detail beyond a visible page and keeps malicious-looking text inert", async () => {
  const input = revenueExportFixture();
  input.pledgeData.rows = Array.from({ length: 75 }, (_, index) => ({ name: index ? `Fictional donor ${index}` : '=HYPERLINK("https://evil.test","click")',
    fundName: "Example", dueDate: "2027-01-01", outstandingCents: 100, countableCents: index === 74 ? 0 : 100, giftId: String(index + 1) }));
  input.opportunityForecast.entries = [{ constituentName: "Fictional donor", title: "Held item", countedCents: 0, countedConservativeCents: 0, countedHighEndCents: 0, issue: "Needs review" }];
  input.opportunityForecast.history = [{ reason: "PRIVATE EDIT HISTORY" }];
  const { workbook } = await exported(input), sheet = workbook.getWorksheet("Pledged");
  expect(sheet.rowCount).toBe(81); expect(sheet.getCell("B7").value).toBe(input.pledgeData.rows[0].name);
  expect(sheet.getCell("B7").formula).toBeUndefined(); expect(sheet.getCell("F81").value).toBe(0);
  expect(workbook.getWorksheet("Opportunities").getCell("G7").value).toBe("Needs review");
  expect(JSON.stringify(workbook.model)).not.toContain("PRIVATE EDIT HISTORY");
});
it("shows missing totals as blanks rather than zero or a partial summation formula", async () => {
  const input = revenueExportFixture(); input.cashData = null;
  const { workbook } = await exported(input), sheet = workbook.getWorksheet("Summary");
  expect(sheet.getCell("E8").value).toBeNull(); expect(sheet.getCell("E11").value).toBeNull();
  expect(sheet.getCell("E11").formula).toBeUndefined();
  expect(JSON.stringify(workbook.getWorksheet("Sources and Notes").model)).toContain("Blank totals are not zero");
});
it("includes manual conservative/high-end amounts, excludes archived items and uses revised goal targets", async () => {
  const input = revenueExportFixture(); input.data.goal.cents = 700000000;
  input.data.goal.fixedContributions[0].conservativeCents = 0; input.data.goal.fixedContributions[0].highEndCents = 20000000;
  input.data.goal.manual = { entries: [...input.data.goal.fixedContributions, { label: "Archived should not appear", cents: 100, archived: true }] };
  const { workbook } = await exported(input), sheet = workbook.getWorksheet("Summary");
  expect(sheet.getCell("E7").value).toBe(7000000);
  expect(sheet.getCell("D8").value).toBe(710000); expect(sheet.getCell("F8").value).toBe(910000);
  expect(JSON.stringify(workbook.getWorksheet("Prior-Year Funds").model)).not.toContain("Archived should not appear");
});
it("exports per-installment goal splits and includes expected savings in bar subtotals without double counting", async () => {
  const input = revenueExportFixture();
  input.pledgeData.snapshot.fundTotals[0] = { fundName: "Impact", countableCents: 20000000, manualSalaryCents: 4000000, manualRevenueCents: 16000000, automaticCents: 0 };
  input.pledgeData.rows = [{ name: "Fictional donor", fundName: "Impact", countableCents: 20000000,
    salaryAllocationCents: 4000000, revenueAllocationCents: 16000000, allocation: { reason: "Approved split" } }];
  const { workbook } = await exported(input);
  expect(workbook.getWorksheet("Summary").getCell("E10").value.result).toBe(1070000);
  expect(workbook.getWorksheet("Summary").getCell("E18").value.result).toBe(540000);
  const pledged = workbook.getWorksheet("Pledged");
  expect(pledged.getCell("I7").value).toBe(40000); expect(pledged.getCell("J7").value).toBe(160000);
  expect(pledged.getCell("K7").value).toBe("Approved split");
  const allocations = workbook.getWorksheet("Allocations");
  const rows = []; allocations.eachRow(row => rows.push(row.values));
  expect(rows.some(row => row[3] === "Campaign funding: counted + pledged + expected savings" && row[4] === 560000)).toBe(true);
});
it.each([false, true])("reconciles every Funding Statement line and formula with the screen and PDF (missing opportunity: %s)", async missing => {
  const input = revenueExportFixture();
  input.data.goal.fixedContributions[0].conservativeCents = 0;
  input.data.goal.fixedContributions[0].highEndCents = 20000000;
  if (missing) input.opportunityForecast = null;
  const config = input.data.goal;
  const goal = unrestrictedRevenueGoal(config, input.data.snapshot, input.cashData.snapshot, exportTime, input.cashData.source.fundNames, input.data.savings);
  const expected = projectedRevenueGoal(config, goal, input.pledgeData.snapshot, input.opportunityForecast, samePeriodEstimates(input.samePeriodData, exportTime, config.salaryGoal.fundName));
  const groups = revenueFundingStatement(config, goal, expected), pdf = revenueGoalExport(input, exportTime);
  const { workbook } = await exported(input), sheet = workbook.getWorksheet("Funding Statement");
  const allocations = workbook.getWorksheet("Allocations").getSheetValues().filter(row => row?.[2] === "Expected");
  expect(allocations.find(row => row[3] === "Campaign: Projected gift re-investment (10%)")[4]).toBe(100000);
  expect(allocations.find(row => row[3] === "Campaign: Projected Impact Fund cash")[4]).toBe(30000);
  let offset = 7;
  for (const group of groups) {
    const start = pdf.blocks.findIndex(block => block.title === `${group.label}: funding statement`);
    const pdfRows = pdf.blocks.slice(start + 1, start + 5).flatMap(block => block.rows);
    expect(pdfRows.map(row => [row.label, row.cents])).toEqual(group.rows.map(row => [row.label, row.values.expected]));
    for (const row of group.rows) {
      expect(sheet.getCell(offset, 3).value).toBe(row.label);
      ['conservative','expected','highEnd'].forEach((key, i) => {
        const cell = sheet.getCell(offset, i + 4);
        expect(cell.formula ? cell.result : cell.value).toBe(row.values[key] === null ? null : row.values[key] / 100);
        if (row.components && row.values[key] !== null) expect(cell.formula).toMatch(/^IF\(COUNT\(/);
        if (row.values[key] === null) expect(cell.formula).toBeUndefined();
      });
      if (row.kind === 'total') expect(sheet.getCell(offset, 5).border.bottom.style).toBe('double');
      offset++;
    }
  }
  expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 6 });
});

it("keeps gross cash visible but excludes the third portion from both goals in both exports", async () => {
  const input = revenueExportFixture(), snapshot = input.cashData.snapshot;
  snapshot.impactPeriod = input.data.goal.startsOn;
  snapshot.impactPlan = { manualCents: 40000000, revenueCents: 20000000, campaignCents: 15000000, excludedCents: 5000000 };
  const { workbook } = await exported(input);
  const summary = workbook.getWorksheet("Summary");
  expect(summary.getCell("E8").value).toBe(1010000);
  expect(summary.getCell("E16").value).toBe(250000);
  const cash = workbook.getWorksheet("Cash Sources").getSheetValues();
  expect(cash.some(row => row?.[2] === "Impact Fund: excluded from both goals" && row[3] === 50000)).toBe(true);
  const block = revenueGoalExport(input, exportTime).blocks.find(item => item.title === "Impact Fund allocation");
  expect(block.rows.map(row => row.cents)).toEqual([15000000, 20000000, 5000000]);
  expect(snapshot.receivedCents).toBe(90000000);
});
