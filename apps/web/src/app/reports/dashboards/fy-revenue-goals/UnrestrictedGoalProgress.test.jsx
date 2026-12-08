import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import UnrestrictedGoalProgress from "./UnrestrictedGoalProgress";

const config = { cents: 10000 };
const goal = { activeFiscalYear: true, totalCents: 6000, receivedCents: 3000, remainingCents: 4000, aboveGoalCents: 0,
  manual: { expectedCents: 2000, unclassifiedCents: 1000, unclassifiedCount: 1 } };
const bar = () => screen.getByRole("progressbar", { name: "Unrestricted revenue goal progress" });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("shows named, patterned segments with always-visible amounts rather than hover-only detail", () => {
  vi.stubGlobal("fetch", vi.fn());
  render(<UnrestrictedGoalProgress config={config} goal={goal} />);
  expect(bar()).toHaveAttribute("aria-valuenow", "60");
  expect(bar()).toHaveAttribute("aria-valuetext", "60% of goal; $60.00 counted toward $100.00. Received: $30.00; Prior-Year Funds Available: $20.00; Needs review: $10.00; To go: $40.00. The Prior-Year Funds Available segment contains manual entries marked Expected, not received cash.");
  expect([...bar().children].map(item => [item.dataset.status, item.style.width])).toEqual([
    ["received", "30%"], ["expected", "20%"], ["unclassified", "10%"], ["remaining", "40%"],
  ]);
  for (const item of bar().children) expect(item).toHaveAttribute("aria-hidden", "true");
  for (const amount of ["$30.00", "$20.00", "$10.00", "$40.00"]) expect(screen.getByText(amount)).toBeVisible();
  for (const item of document.querySelector('[aria-label="Receipt status of cash counted toward goal"]').children) {
    expect([...item.children].map(child => child.tagName)).toEqual(["DT", "DD"]);
    expect(item.querySelector("dd small")).not.toBeNull();
  }
  expect(screen.getByText("Prior-Year Funds Available")).toBeVisible();
  expect(screen.getByText(/manual entries marked Expected, not received cash/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Choose Received or Expected for each item." })).toHaveAttribute("href", "#manual-cash-heading");
  expect(fetch).not.toHaveBeenCalled();
});
it("updates the segments in place when staff reclassifies an item, without increasing the total", () => {
  const { rerender } = render(<UnrestrictedGoalProgress config={config} goal={goal} />);
  rerender(<UnrestrictedGoalProgress config={config} goal={{ ...goal, receivedCents: 5000, manual: { ...goal.manual, expectedCents: 0 } }} />);
  expect(bar()).toHaveAttribute("aria-valuenow", "60");
  expect(bar().querySelector('[data-status="received"]')).toHaveStyle({ width: "50%" });
  expect(bar().querySelector('[data-status="expected"]')).toBeNull();
  expect(screen.getByText("$0.00")).toBeVisible();
  expect(screen.getByText("$40.00")).toBeVisible();
});
it("removes Needs review when all manual items have been classified", () => {
  render(<UnrestrictedGoalProgress config={config} goal={{ ...goal, receivedCents: 4000, manual: { ...goal.manual, unclassifiedCents: 0, unclassifiedCount: 0 } }} />);
  expect(screen.queryByText("Needs review")).not.toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(bar().children).toHaveLength(3);
});
it("retains the actual surplus and expected amounts when the bar fills to its limit", () => {
  render(<UnrestrictedGoalProgress config={config} goal={{ ...goal, receivedCents: 12000, totalCents: 15000, remainingCents: 0, aboveGoalCents: 5000 }} />);
  expect(bar()).toHaveAttribute("aria-valuenow", "100");
  expect(bar()).toHaveAttribute("aria-valuetext", expect.stringContaining("150% of goal"));
  expect(bar().children).toHaveLength(1);
  expect(screen.getByText("$120.00")).toBeVisible();
  expect(screen.getByText("$20.00")).toBeVisible();
  expect(screen.getByText("$0.00")).toBeVisible();
  expect(screen.getByText(/bar stops at the annual goal/)).toBeVisible();
});
it("shows net progress and exact negative amounts instead of drawing misleading receipt segments", () => {
  render(<UnrestrictedGoalProgress config={config} goal={{ ...goal, receivedCents: -500, totalCents: 2500, remainingCents: 7500 }} />);
  expect(bar()).toHaveAttribute("aria-valuenow", "25");
  expect(bar().querySelector('[data-status="net"]')).toHaveStyle({ width: "25%" });
  expect(bar().querySelector('[data-status="received"]')).toBeNull();
  expect(screen.getByText("-$5.00")).toBeVisible();
  expect(screen.getByText(/Received includes a negative adjustment/)).toBeVisible();
});
it("does not draw a false zero progress bar for incomplete totals", () => {
  render(<UnrestrictedGoalProgress config={config} goal={{ ...goal, totalCents: null }} />);
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(screen.getByText(/progress breakdown is unavailable/)).toBeVisible();
});
