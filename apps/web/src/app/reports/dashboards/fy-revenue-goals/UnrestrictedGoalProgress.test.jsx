import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import UnrestrictedGoalProgress from "./UnrestrictedGoalProgress";

const config = { cents: 10000 };
const goal = { activeFiscalYear: true, totalCents: 6000, receivedCents: 4000, remainingCents: 4000, aboveGoalCents: 0,
  budgetCashCents: 3000, unrestrictedReinvestmentCents: 0, fixedTotalCents: 2000, operatingSavingsCents: 1000,
  manual: { receivedCents: 1000, expectedCents: 1000, unclassifiedCents: 0, unclassifiedCount: 0 } };
const bar = () => screen.getByRole("progressbar", { name: "Unrestricted revenue goal progress" });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("shows named, patterned source segments with visible amounts and accessible descriptions", () => {
  vi.stubGlobal("fetch", vi.fn());
  render(<UnrestrictedGoalProgress config={config} goal={goal} />);
  expect(bar()).toHaveAttribute("aria-valuenow", "60");
  expect(bar()).toHaveAttribute("aria-valuetext", "60% of goal; $60.00 counted toward $100.00. This-Year Cash Received: $30.00; Prior-Year Funds: $20.00; Operating Savings: $10.00; Remaining: $40.00. Prior-year funds are not new gifts received this year. Operating savings are costs avoided, not cash.");
  expect([...bar().children].map(item => [item.dataset.status, item.style.width])).toEqual([
    ["cash", "30%"], ["priorYear", "20%"], ["savings", "10%"], ["remaining", "40%"],
  ]);
  for (const item of bar().children) expect(item).toHaveAttribute("aria-hidden", "true");
  for (const amount of ["$30.00", "$20.00", "$10.00", "$40.00"]) expect(screen.getByText(amount)).toBeVisible();
  for (const item of document.querySelector('[aria-label="Goal progress sources"]').children) {
    expect([...item.children].map(child => child.tagName)).toEqual(["DT", "DD"]);
    expect(item.querySelector("dd small")).not.toBeNull();
  }
  expect(screen.getByText(/unused funding from earlier years/)).toBeVisible();
  expect(screen.queryByText("Received")).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});
it("does not move prior-year funds into this-year cash when receipt status changes", () => {
  const { rerender } = render(<UnrestrictedGoalProgress config={config} goal={goal} />);
  const before = bar().outerHTML;
  rerender(<UnrestrictedGoalProgress config={config} goal={{ ...goal, receivedCents: 5000, manual: { ...goal.manual, receivedCents: 2000, expectedCents: 0 } }} />);
  expect(bar().outerHTML).toBe(before);
  expect(screen.getByText("$20.00")).toBeVisible();
});
it("hides zero categories while preserving the underlying totals", () => {
  render(<UnrestrictedGoalProgress config={config} goal={{ ...goal, operatingSavingsCents: 0, totalCents: 5000, remainingCents: 5000 }} />);
  expect(screen.queryByText("Operating Savings")).not.toBeInTheDocument();
  expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  expect(bar().querySelector('[data-status="savings"]')).toBeNull();
});
it("retains the actual surplus and prior-year amounts when the bar fills to its limit", () => {
  render(<UnrestrictedGoalProgress config={config} goal={{ ...goal, budgetCashCents: 12000, totalCents: 15000, remainingCents: 0, aboveGoalCents: 5000 }} />);
  expect(bar()).toHaveAttribute("aria-valuenow", "100");
  expect(bar()).toHaveAttribute("aria-valuetext", expect.stringContaining("150% of goal"));
  expect(bar().children).toHaveLength(1);
  for (const amount of ["$120.00", "$20.00"]) expect(screen.getByText(amount)).toBeVisible();
  expect(screen.queryByText("Remaining")).not.toBeInTheDocument();
  expect(screen.getByText(/bar stops at the annual goal/)).toBeVisible();
});
it("shows net progress and exact negative cash even when manual receipts make received cash positive", () => {
  render(<UnrestrictedGoalProgress config={config} goal={{ ...goal, budgetCashCents: -500, totalCents: 2500, remainingCents: 7500 }} />);
  expect(bar()).toHaveAttribute("aria-valuenow", "25");
  expect(bar().querySelector('[data-status="net"]')).toHaveStyle({ width: "25%" });
  expect(bar().querySelector('[data-status="cash"]')).toBeNull();
  expect(screen.getByText("-$5.00")).toBeVisible();
  expect(screen.getByText(/This-year cash includes a negative adjustment/)).toBeVisible();
});
it("does not draw a false zero progress bar for incomplete totals", () => {
  render(<UnrestrictedGoalProgress config={config} goal={{ ...goal, totalCents: null }} />);
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(screen.getByText(/progress breakdown is unavailable/)).toBeVisible();
});
