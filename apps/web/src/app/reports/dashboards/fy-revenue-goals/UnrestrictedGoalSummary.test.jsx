import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import UnrestrictedGoalSummary from "./UnrestrictedGoalSummary";
import { UNRESTRICTED_GOAL_CONFIG as config } from "@/app/api/utils/fyUnrestrictedGoal";
import { revenueExportFixture, exportTime } from "../../../../../test/fixtures/revenueExport.mjs";
import { contingencyEntry, contingencyFixture } from "../../../../../test/fixtures/contingency.mjs";
import { samePeriodEstimates } from "@/utils/fySamePeriod";
const now = new Date("2026-10-19T15:00:00Z");
const noPledges = { period: config, outstandingCents: 0, countableCents: 0, fundTotals: [] };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const snapshots = { reinvestmentSnapshot: { receivedCents: 425000000, projectedCents: 382500000, refreshedAt: "2026-10-19T12:00:00Z" }, cashSnapshot: { receivedCents: 32500000, groups: [{ key: "impact", receivedCents: 0 }], refreshedAt: "2026-10-18T12:00:00Z" } };
it("shows the full cash roll-up, remaining amount, five components and their saved dates", () => {
  render(<UnrestrictedGoalSummary config={config} {...snapshots} pledgeSnapshot={noPledges} now={now} />);
  fireEvent.click(screen.getByText("View P&L breakdown"));
  fireEvent.click(screen.getByText("View campaign breakdown"));
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$3,355,000.00");
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByText("Remaining after pledges").nextElementSibling).toHaveTextContent("$3,145,000.00");
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByText("$6,500,000.00")).toBeVisible();
  expect(within(screen.getByRole("region", { name: "Campaign goal" })).getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$425,000.00");
  expect(screen.getByText("$425,000.00 applied to Campaign. Any excess goes to P&L.")).toBeVisible();
  expect(screen.queryByText("$3,825,000.00")).not.toBeInTheDocument();
  expect(screen.getByText("$2,300,000.00")).toBeVisible();
  expect(screen.getByText("$230,000.00")).toBeVisible();
  expect(screen.getByText("$500,000.00")).toBeVisible();
  expect(screen.getAllByText(/Saved 10\/1[89]\/2026/)).toHaveLength(2);
  expect(screen.getByRole("progressbar", { name: "P&L goal progress" })).toHaveAttribute("aria-valuetext", expect.stringContaining("51.6% of goal; $3,355,000.00 counted + pledged toward $6,500,000.00."));
  expect(screen.getByRole("progressbar", { name: "P&L goal progress" })).toHaveAttribute("aria-valuetext", expect.stringContaining("This-Year Cash Received: $325,000.00; Prior-Year Funds: $3,030,000.00; Remaining: $3,145,000.00"));
  expect(screen.getAllByText("Counted toward goal")).toHaveLength(2);
  expect(screen.queryByText("CASH BASIS")).not.toBeInTheDocument();
  expect(screen.queryByText("Cash received to date")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Budget-relieving cash received" })).toHaveAttribute("href", "#budget-cash-heading");
});
it("does not show a misleading full total or progress when a query is missing", () => {
  render(<UnrestrictedGoalSummary config={config} reinvestmentSnapshot={snapshots.reinvestmentSnapshot} now={now} />);
  fireEvent.click(screen.getByText("View P&L breakdown"));
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByRole("status")).toHaveTextContent("Waiting for saved budget-relieving cash totals");
  expect(screen.getAllByText("Awaiting source totals")).toHaveLength(1);
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(screen.getByText("$2,300,000.00")).toBeVisible();
});
it("clamps the visual progress bar but reports the actual surplus and percentage", () => {
  render(<UnrestrictedGoalSummary config={config} pledgeSnapshot={noPledges} reinvestmentSnapshot={{ receivedCents: 0 }} cashSnapshot={{ receivedCents: 400000000, groups: [{ key: "impact", receivedCents: 0 }] }} now={now} />);
  expect(screen.getByText("$530,000.00 above goal including pledges")).toBeVisible();
  const summary = within(screen.getByRole("region", { name: "P&L goal" }));
  expect(summary.getByText("Remaining after pledges").nextElementSibling).toHaveTextContent("$0.00");
  expect(summary.getByRole("link", { name: "Gift re-investment (10%)" }).closest("dt").nextElementSibling).toHaveTextContent("$0.00");
  const legend = within(document.querySelector('[aria-label="Goal progress sources"]'));
  expect(legend.queryByText("Remaining")).not.toBeInTheDocument();
  expect(legend.getByText("Prior-Year Funds").nextElementSibling.querySelector("span")).toHaveTextContent("$3,030,000.00");
  expect(screen.getByRole("progressbar", { name: "P&L goal progress" })).toHaveAttribute("aria-valuenow", "100");
  expect(screen.getByRole("progressbar", { name: "P&L goal progress" })).toHaveAttribute("aria-valuetext", expect.stringContaining("108.2%"));
});
it("keeps all prior-year funds separate from this-year cash without changing the headline or adding them twice to the pledge projection", () => {
  const classified = { ...config, fixedContributions: [{ key: "r", label: "Received contribution", cents: 100000, status: "received" }, { key: "e", label: "Expected contribution", cents: 200000, status: "expected" }] };
  render(<UnrestrictedGoalSummary config={classified} reinvestmentSnapshot={{ receivedCents: 0 }} cashSnapshot={{ receivedCents: 50000, groups: [{ key: "impact", receivedCents: 0 }] }}
    pledgeSnapshot={{ period: { startsOn: config.startsOn, endsOn: config.endsOn }, outstandingCents: 25000, fundTotals: [{ fundName: "Other Scholarship", countableCents: 25000 }] }} now={now} />);
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByText("$3,500.00")).toBeVisible();
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,750.00");
  const status = document.querySelector('[aria-label="Goal progress sources"]');
  expect(status).toHaveTextContent("This-Year Cash Received$500.00");
  expect(status).toHaveTextContent("Prior-Year Funds$3,000.00");
  expect(screen.queryByText("Needs review")).not.toBeInTheDocument();
  expect(screen.getByRole("progressbar", { name: "P&L goal progress" })).toHaveAttribute("aria-valuetext", expect.stringContaining("Prior-Year Funds: $3,000.00"));
});
it("keeps FY27 labeled and requires a new configuration rather than carrying cash forward", () => {
  render(<UnrestrictedGoalSummary config={config} {...snapshots} now={new Date("2027-07-02T12:00:00Z")} />);
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByRole("status")).toHaveTextContent("apply to FY27 only");
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(screen.queryByText("$3,355,000.00")).not.toBeInTheDocument();
});
it("caps Campaign and gives the excess set-aside to P&L", () => {
  render(<UnrestrictedGoalSummary config={config} pledgeSnapshot={noPledges} reinvestmentSnapshot={{ receivedCents: 900000000 }}
    cashSnapshot={{ receivedCents: 10000000, groups: [{ key: "impact", receivedCents: 10000000 }] }} now={now} />);
  const salary = within(screen.getByRole("region", { name: "Campaign goal" }));
  expect(salary.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  expect(salary.getByRole("progressbar")).toHaveAttribute("aria-valuetext", expect.stringContaining("100%"));
  expect(salary.getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$850,000.00");
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,180,000.00");
});

it("puts unrestricted first with matching goal metrics and closed, accessible breakdowns", () => {
  vi.stubGlobal("fetch", vi.fn());
  render(<UnrestrictedGoalSummary config={config} {...snapshots} now={now} />);
  const overview = document.querySelector('[aria-label="Fiscal year goals"]');
  expect([...overview.children].map(card => card.getAttribute("aria-labelledby"))).toEqual(["unrestricted-goal-heading", "salary-goal-heading"]);
  for (const card of overview.children) {
    const scope = within(card);
    for (const label of ["Annual goal", "Counted + pledged", "Remaining after pledges", "Projected year-end total"]) expect(scope.getByText(label)).toBeVisible();
    expect(card.querySelector("details")).not.toHaveAttribute("open");
    fireEvent.click(card.querySelector("summary"));
    expect(card.querySelector("details")).toHaveAttribute("open");
    fireEvent.click(card.querySelector("summary"));
    expect(card.querySelector("details")).not.toHaveAttribute("open");
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the projection pending, not zero, when opportunity totals are unavailable", () => {
  const pledges = { period: config, outstandingCents: 10000, fundTotals: [{ fundName: "Other Scholarship", countableCents: 10000 }] };
  const props = { config, ...snapshots, now, pledgeSnapshot: pledges, opportunityForecast: null };
  const { rerender } = render(<UnrestrictedGoalSummary {...props} />);
  const scope = within(screen.getByRole("region", { name: "P&L goal" }));
  expect(scope.getByText("Projected year-end total").nextElementSibling).toHaveTextContent("Awaiting projection");
  expect(scope.getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,355,000.00");
  fireEvent.click(scope.getByText("View P&L breakdown"));
  const forecast = { period: config, activeFiscalYear: true, totalCents: 50000, pledgeRefreshedAt: undefined };
  rerender(<UnrestrictedGoalSummary {...props} opportunityForecast={forecast} />);
  expect(scope.getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,355,600.00");
  expect(scope.getByText("View P&L breakdown").parentElement).toHaveAttribute("open");
});
it("shows three alternative year-end forecasts without changing counted cash", () => {
  const pledges = { period: config, outstandingCents: 10000, refreshedAt: "saved", fundTotals: [{ fundName: "Other Scholarship", countableCents: 10000 }] };
  const forecast = { period: config, activeFiscalYear: true, totalCents: 50000, conservativeTotalCents: 0, highEndTotalCents: 100000, pledgeRefreshedAt: "saved" };
  const { rerender } = render(<UnrestrictedGoalSummary config={config} {...snapshots} now={now} pledgeSnapshot={pledges} opportunityForecast={forecast} />);
  const scenarios = within(screen.getByRole("region", { name: "Funding scenarios" }));
  const totals = scenarios.getAllByRole("rowheader", { name: "Year-end total" })[0].parentElement;
  expect([...totals.querySelectorAll("td")].map(cell => cell.textContent)).toEqual(["$3,355,100.00", "$3,355,600.00", "$3,356,100.00"]);
  expect(within(screen.getByRole("region", { name: "P&L goal" })).getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,355,000.00");
  rerender(<UnrestrictedGoalSummary config={config} {...snapshots} now={now} pledgeSnapshot={pledges} opportunityForecast={null} />);
  expect([...totals.querySelectorAll("td")].map(cell => cell.textContent)).toEqual(["Awaiting source", "Awaiting source", "Awaiting source"]);
});

const contingencyProps = () => {
  const input = revenueExportFixture();
  return { config: input.data.goal, savings: input.data.savings, reinvestmentSnapshot: input.data.snapshot,
    cashSnapshot: input.cashData.snapshot, cashFundNames: input.cashData.source.fundNames, pledgeSnapshot: input.pledgeData.snapshot,
    opportunityForecast: input.opportunityForecast, comparison: samePeriodEstimates(input.samePeriodData, exportTime, input.data.goal.salaryGoal.fundName), now: exportTime };
};
const goalCard = name => within(screen.getByRole("region", { name }));
const metric = (card, label) => card.getByText(label).nextElementSibling.textContent;
it("shows the Campaign excess and equal P&L credit and reverses them when the goal rises", () => {
  const props = contingencyProps();
  const original = structuredClone(props);
  const capped = { ...props.config, salaryGoal: { ...props.config.salaryGoal, cents: 50000000 } };
  const { rerender } = render(<UnrestrictedGoalSummary {...props} config={capped} />);
  const revenue = goalCard("P&L goal"), campaign = goalCard("Campaign goal");
  expect(metric(campaign, "Projected year-end total")).toBe("$500,000.00");
  expect(metric(revenue, "Projected year-end total")).toBe("$1,580,000.00");
  expect(campaign.getByRole("rowheader", { name: "Less: excess applied to P&L" }).nextElementSibling).toHaveTextContent("-$120,000.00");
  expect(revenue.getByRole("rowheader", { name: "Excess above the Campaign goal" }).nextElementSibling).toHaveTextContent("$120,000.00");
  rerender(<UnrestrictedGoalSummary {...props} />);
  expect(metric(revenue, "Projected year-end total")).toBe("$1,230,000.00");
  expect(metric(campaign, "Projected year-end total")).toBe("$850,000.00");
  expect(revenue.queryByText("Excess above the Campaign goal")).not.toBeInTheDocument();
  expect(props).toEqual(original);
});
it("updates both prominent year-end totals and sources from either toggle, and restores them without any writes", () => {
  vi.stubGlobal("fetch", vi.fn());
  const props = { ...contingencyProps(), contingency: contingencyFixture([contingencyEntry,
    { ...contingencyEntry, key: "campaign", goal: "salary", cents: 200000, conservativeCents: 0, highEndCents: 300000 }]) }, before = structuredClone(props);
  render(<UnrestrictedGoalSummary {...props} />);
  const revenue = goalCard("P&L goal"), salary = goalCard("Campaign goal");
  const counted = metric(revenue, "Counted + pledged"), salaryCounted = metric(salary, "Counted + pledged");
  const bars = screen.getAllByRole("progressbar").map(bar => bar.outerHTML);
  const toggles = screen.getAllByLabelText("With contingency funding");
  expect(toggles).toHaveLength(2); expect(toggles[0]).not.toBeChecked();
  expect(metric(revenue, "Projected year-end total")).toBe("$1,230,000.00");
  fireEvent.click(toggles[1]);
  expect(toggles[0]).toBeChecked();
  expect(metric(revenue, "Year-end total with contingency")).toBe("$1,233,000.00");
  expect(metric(salary, "Year-end total with contingency")).toBe("$850,000.00");
  expect(revenue.getByText("Without contingency: $1,230,000.00")).toBeVisible();
  expect(salary.getByText("$0.00 remaining with contingency")).toBeVisible();
  expect(revenue.getByRole("link", { name: "Additional contingency funding" }).closest("tr")).toHaveTextContent("$3,000.00");
  expect(metric(revenue, "Total from these sources")).toBe("$1,233,000.00");
  expect(metric(salary, "Total from these sources")).toBe("$850,000.00");
  expect(metric(revenue, "Counted + pledged")).toBe(counted); expect(metric(salary, "Counted + pledged")).toBe(salaryCounted);
  expect(screen.getAllByRole("progressbar").map(bar => bar.outerHTML)).toEqual(bars);
  fireEvent.click(toggles[0]); expect(toggles[1]).not.toBeChecked();
  expect(metric(revenue, "Projected year-end total")).toBe("$1,230,000.00");
  expect(metric(salary, "Projected year-end total")).toBe("$850,000.00");
  expect(fetch).not.toHaveBeenCalled(); expect(props).toEqual(before);
});
it("keeps the selected view current after saved entries change, explains zero entries, and holds unavailable totals", () => {
  const props = contingencyProps();
  const { rerender } = render(<UnrestrictedGoalSummary {...props} contingency={contingencyFixture()} />);
  fireEvent.click(screen.getAllByLabelText("With contingency funding")[0]);
  const revenue = goalCard("P&L goal"), salary = goalCard("Campaign goal");
  expect(salary.getByText("No contingency funding entered for this goal.")).toBeVisible();
  rerender(<UnrestrictedGoalSummary {...props} contingency={contingencyFixture([{ ...contingencyEntry, cents: 200000, highEndCents: 300000 }])} />);
  expect(metric(revenue, "Year-end total with contingency")).toBe("$1,232,000.00");
  rerender(<UnrestrictedGoalSummary {...props} contingency={contingencyFixture([])} />);
  expect(metric(revenue, "Year-end total with contingency")).toBe("$1,230,000.00");
  expect(revenue.getByText("No contingency funding entered for this goal.")).toBeVisible();
  expect(revenue.queryByRole("link", {name:"Additional contingency funding"})).not.toBeInTheDocument();
  rerender(<UnrestrictedGoalSummary {...props} contingency={null} />);
  expect(metric(revenue, "Year-end total with contingency")).toBe("Awaiting projection");
  expect(metric(revenue, "Total from these sources")).toBe("Awaiting source");
  expect(revenue.getByText(/Contingency funding is unavailable/)).toBeVisible();
  fireEvent.click(screen.getAllByLabelText("With contingency funding")[0]);
  expect(metric(revenue, "Projected year-end total")).toBe("$1,230,000.00");
});
