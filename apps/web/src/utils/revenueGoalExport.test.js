import { expect, it } from "vitest";
import { revenueGoalExport, revenueExportStamp } from "./revenueGoalExport";
import { revenueExportFixture, exportTime } from "../../test/fixtures/revenueExport.mjs";
import { goalPledgedCoverage, revenuePledgedCoverage } from "./revenueGoalDisplay";
const block = (report, title) => report.blocks.find(b => b.title === title);
const amount = (report, title, label) => block(report, title).rows.find(r => r.label === label)?.cents;

it("matches both goals, full 10% campaign funding allocation and distinct forecast scenarios without modifying sources", () => {
  const input = revenueExportFixture(), before = structuredClone(input), report = revenueGoalExport(input, exportTime);
  expect(report.warning).toBe(""); expect(input).toEqual(before);
  expect(amount(report, "Unrestricted revenue goal", "Counted toward goal")).toBe(81000000);
  expect(amount(report, "Unrestricted revenue goal", "Counted + pledged")).toBe(91000000);
  expect(amount(report, "Unrestricted revenue goal", "Remaining after pledges")).toBe(559000000);
  expect(amount(report, "Campaign funding goal", "Counted + pledged")).toBe(70000000);
  expect(amount(report, "Campaign funding goal", "Remaining after pledges")).toBe(15000000);
  expect(amount(report, "Unrestricted revenue goal", "Projected year-end total")).toBe(123000000);
  expect(amount(report, "Campaign funding goal", "Counted toward goal")).toBe(50000000);
  expect(amount(report, "Campaign funding goal", "Projected year-end total")).toBe(85000000);
  expect(block(report, "Unrestricted year-end scenarios").rows.map(r => r.cents)).toEqual([110000000, 123000000, 128000000]);
  expect(report.blocks.flatMap(b => b.rows).find(r => r.label === "Gift re-investment allocated to campaign funding").cents).toBe(10000000);
  expect(report.filename).toBe("JU-FY27-Revenue-Goals-2026-12-07.pdf");
});
it("exports the expected-savings bar subtotals separately, with manual goal splits applied once", () => {
  const input = revenueExportFixture();
  input.data.savings.entries.push({ category: "operating", status: "expected", cents: 3000000, label: "Fictional expected saving" });
  input.pledgeData.snapshot.fundTotals[0] = { fundName: "Impact", countableCents: 20000000,
    manualSalaryCents: 4000000, manualRevenueCents: 16000000, automaticCents: 0 };
  const report = revenueGoalExport(input, exportTime), bars = "Progress bars including expected savings";
  expect(amount(report, "Unrestricted revenue goal", "Counted + pledged")).toBe(107000000);
  expect(amount(report, "Campaign funding goal", "Counted + pledged")).toBe(54000000);
  expect(amount(report, bars, "Unrestricted: counted + pledged + expected savings")).toBe(110000000);
  expect(amount(report, bars, "Campaign funding: counted + pledged + expected savings")).toBe(56000000);
  expect(amount(report, bars, "Unrestricted: remaining after expected savings")).toBe(540000000);
});

it.each(["pledges", "history"])("withholds both combined headlines when %s needed for campaign funding allocation is missing", key => {
  const input = revenueExportFixture();
  if (key === "pledges") input.pledgeData = null;
  else input.samePeriodData.cash.snapshot = null;
  const report = revenueGoalExport(input, exportTime);
  for (const title of ["Unrestricted revenue goal", "Campaign funding goal"]) {
    expect(amount(report, title, "Counted + pledged")).toBeNull();
    expect(amount(report, title, "Remaining after pledges")).toBeNull();
    expect(amount(report, title, "Counted toward goal")).not.toBeNull();
  }
});
it("shows verified pledged coverage without waiting on an opportunity forecast", () => {
  const input = revenueExportFixture(); input.opportunityForecast = null;
  const report = revenueGoalExport(input, exportTime);
  expect(amount(report, "Unrestricted revenue goal", "Counted + pledged")).toBe(91000000);
  expect(amount(report, "Unrestricted revenue goal", "Projected year-end total")).toBeNull();
});
it("recomputes both PDF headlines and pledge allocation using changed targets and manual entries", () => {
  const input = revenueExportFixture(); input.data.goal.cents = 700000000;
  input.data.goal.salaryGoal.cents = 55000000;
  input.data.goal.fixedContributions[1].cents += 10000000;
  const report = revenueGoalExport(input, exportTime);
  // The existing allocation sends the historical gift-tax estimate to salaries first.
  expect(amount(report, "Campaign funding goal", "Pledged toward this goal")).toBe(0);
  expect(amount(report, "Unrestricted revenue goal", "Counted + pledged")).toBe(121000000);
  expect(amount(report, "Unrestricted revenue goal", "Remaining after pledges")).toBe(579000000);
  expect(amount(report, "Campaign funding goal", "Annual goal")).toBe(55000000);
});
it("handles zero pledges, negative adjustments, surplus, unsafe sums and wrong-year coverage", () => {
  expect(goalPledgedCoverage(100, 80, 0)).toMatchObject({ totalCents: 80, remainingCents: 20 });
  expect(goalPledgedCoverage(100, -20, 130)).toMatchObject({ totalCents: 110, remainingCents: 0, aboveGoalCents: 10 });
  expect(goalPledgedCoverage(100, Number.MAX_SAFE_INTEGER, 1)).toBeNull();
  expect(goalPledgedCoverage(100, 80, null)).toBeNull();
  expect(goalPledgedCoverage(100, 80, -1)).toBeNull();
  expect(revenuePledgedCoverage({ cents: 100 }, { activeFiscalYear: false, totalCents: 80 }, { expectedCents: 20 }).unrestricted).toBeNull();
});
it("keeps expected manual entries in counted totals, with status labels and distinct savings", () => {
  const report = revenueGoalExport(revenueExportFixture(), exportTime);
  expect(block(report, "Prior-Year Funds Available").rows.map(r => r.note)).toEqual(["Received", "Expected"]);
  expect(block(report, "Operating and salary savings").rows.map(r => r.note)).toEqual(["Operating savings / Realized", "Salary savings / Expected"]);
  expect(amount(report, "1. Counted", "This-year cash received after campaign funding allocation")).toBe(50000000);
  expect(amount(report, "1. Counted", "Prior-year funds approved by Finance")).toBe(30000000);
  expect(amount(report, "1. Counted", "Realized operating savings")).toBe(1000000);
});
it("keeps PDF source totals unchanged when prior-year receipt statuses change", () => {
  const input = revenueExportFixture();
  const before = revenueGoalExport(input, exportTime);
  input.data.goal.fixedContributions[1].status = "received";
  const after = revenueGoalExport(input, exportTime);
  expect(block(after, "1. Counted")).toEqual(block(before, "1. Counted"));
  expect(block(after, "Unrestricted revenue goal")).toEqual(block(before, "Unrestricted revenue goal"));
  expect(block(after, "Prior-Year Funds Available").rows.map(r => r.note)).toEqual(["Received", "Received"]);
});
it.each(["cash", "pledges", "savings", "opportunities", "history"])("withholds incomplete totals when %s is unavailable", key => {
  const input = revenueExportFixture();
  if (key === "cash") input.cashData = null;
  if (key === "pledges") input.pledgeData = null;
  if (key === "savings") input.data.savings = null;
  if (key === "opportunities") input.opportunityForecast = null;
  if (key === "history") input.samePeriodData.cash.snapshot = null;
  const report = revenueGoalExport(input, exportTime);
  expect(report.warning).toMatch(/awaiting/);
  expect(amount(report, "Unrestricted revenue goal", "Projected year-end total")).toBeNull();
  expect(block(report, "Unrestricted year-end scenarios").rows.every(r => r.cents === null)).toBe(true);
});
it("does not label a stale forecast or wrong-year rollup as verified", () => {
  const input = revenueExportFixture(); input.opportunityForecast.pledgeRefreshedAt = "old";
  expect(amount(revenueGoalExport(input, exportTime), "Unrestricted revenue goal", "Projected year-end total")).toBeNull();
  const future = revenueGoalExport(revenueExportFixture(), new Date("2027-07-02T12:00:00Z"));
  expect(future.warning).toMatch(/Fiscal-year settings/);
  expect(amount(future, "Unrestricted revenue goal", "Counted toward goal")).toBeNull();
});
it("advances the historical window at export time, not when the page first opened", () => {
  const report = revenueGoalExport(revenueExportFixture(), new Date("2026-12-09T04:59:00Z"));
  expect(amount(report, "Unrestricted revenue goal", "Projected year-end total")).toBe(96000000);
  expect(block(report, "Source dates and reporting basis").notes.join(" ")).toContain("2025-12-09 through 2026-06-30");
  expect(report.filename).toContain("2026-12-08.pdf");
});
it("excludes archived entries, donor-level opportunity lists and private edit history", () => {
  const input = revenueExportFixture();
  input.data.savings.entries.push({ key: "old", label: "Archived expense", archived: true, cents: 999 });
  input.opportunityForecast.history = [{ reason: "PRIVATE HISTORY" }];
  input.opportunityForecast.entries = [{ constituentName: "PRIVATE DONOR" }];
  const report = revenueGoalExport(input, exportTime), text = JSON.stringify(report);
  expect(text).not.toMatch(/Archived expense|PRIVATE/);
  expect(revenueExportStamp("invalid")).toBe("Not available");
  expect(revenueExportStamp("2026-12-07T13:00:00Z")).toContain("8:00 AM Eastern");
});
it("keeps legacy no-comparison/no-salary configurations readable and rejects absent goals", () => {
  const input = revenueExportFixture(); input.samePeriodData = undefined; input.data.goal.salaryGoal = null;
  const report = revenueGoalExport(input, exportTime);
  expect(block(report, "Campaign funding goal")).toBeUndefined();
  expect(block(report, "3. Prior-year estimates")).toBeUndefined();
  expect(() => revenueGoalExport({ data: null })).toThrow(/Load the saved goals/);
});
