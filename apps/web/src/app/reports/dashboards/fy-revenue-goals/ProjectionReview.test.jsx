import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import UnrestrictedGoalSummary from "./UnrestrictedGoalSummary";
import { manualSavingsTotals } from "@/utils/manualRevenueSavings";

const period = { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" };
const refreshedAt = "2026-12-07T15:00:00Z";
const window = { active: true, empty: false, startsOn: "2025-12-08", endsOn: "2026-06-30" };
const entries = [
  { key: "a", category: "operating", status: "realized", cents: 1000000 },
  { key: "b", category: "operating", status: "expected", cents: 500000 },
  { key: "c", category: "salary", status: "expected", cents: 2000000 },
];
const props = {
  config: { ...period, cents: 650000000, salaryGoal: { cents: 85000000, fundGroup: "impact", fundName: "Future. Made. Impact Fund", includeReinvestment: true },
    fixedContributions: [{ key: "r", label: "Fictional receipt", status: "received", cents: 10000000 },
      { key: "e", label: "Fictional expected receipt", status: "expected", cents: 20000000 },
      { key: "u", label: "Fictional unclassified receipt", cents: 300000 }] },
  savings: { period, activeFiscalYear: true, entries, totals: manualSavingsTotals(entries) },
  reinvestmentSnapshot: { receivedCents: 100000000, refreshedAt },
  cashSnapshot: { receivedCents: 90000000, groups: [{ key: "impact", receivedCents: 40000000 }], refreshedAt },
  pledgeSnapshot: { period, refreshedAt, outstandingCents: 30000000, countableCents: 30000000,
    fundTotals: [{ fundName: "Future. Made. Impact Fund", countableCents: 20000000 }, { fundName: "Other", countableCents: 10000000 }] },
  opportunityForecast: { period, activeFiscalYear: true, totalCents: 5000000, pledgeRefreshedAt: refreshedAt },
  comparison: { ready: true, period, tax: { cents: 10000000, window, refreshedAt }, cash: { cents: 30000000, impactCents: 10000000, window, refreshedAt } },
  now: new Date("2026-12-07T15:00:00Z"),
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function reviews(overrides = {}) {
  const result = render(<UnrestrictedGoalSummary {...props} {...overrides} />);
  fireEvent.click(screen.getByText("View unrestricted breakdown"));
  const salaryToggle = screen.queryByText("View salary breakdown");
  if (salaryToggle) fireEvent.click(salaryToggle);
  return { ...result, unrestricted: within(screen.getByRole("region", { name: "Unrestricted projection review" })),
    salary: salaryToggle ? within(screen.getByRole("region", { name: "Salary projection review" })) : null };
}
const value = (scope, label) => scope.getByText(label).closest("dt").nextElementSibling.textContent;
const numeric = text => Math.round(Number(text.replace(/[^\d.-]/g, "")) * 100);

it("reconciles every displayed component to the existing headline and projection without counting expected manual cash twice", () => {
  const { unrestricted, salary } = reviews();
  expect(value(unrestricted, "Received cash")).toBe("$600,000.00");
  expect(value(unrestricted, "Prior-Year Funds Available: expected")).toBe("$200,000.00");
  expect(value(unrestricted, "Manual cash: status needs review")).toBe("$3,000.00");
  expect(value(unrestricted, "Realized operating savings")).toBe("$10,000.00");
  expect(value(unrestricted, "Pledge installments due")).toBe("$100,000.00");
  expect(value(unrestricted, "Opportunity forecasts")).toBe("$50,000.00");
  expect(value(unrestricted, "Expected operating savings")).toBe("$5,000.00");
  expect(value(unrestricted, "Budget-relieving cash estimate")).toBe("$270,000.00");
  expect(unrestricted.getByText("Starting total: $813,000.00")).toBeVisible();
  expect(unrestricted.getByText("Projected total: $1,238,000.00")).toBeVisible();
  expect(value(salary, "Pledge installments allocated to salaries")).toBe("$200,000.00");
  expect(value(salary, "Expected salary savings")).toBe("$20,000.00");
  expect(value(salary, "Estimates allocated to salaries")).toBe("$130,000.00");
  for (const name of ["Unrestricted", "Salary"]) {
    const region = screen.getByRole("region", { name: `${name} projection review` });
    const card = within(region.closest("details").parentElement);
    const groups = region.querySelectorAll("dl");
    const sum = nodes => [...nodes].reduce((total, node) => total + numeric(node.textContent), 0);
    expect(sum(groups[0].querySelectorAll("dd"))).toBe(numeric(card.getByText("Counted toward goal").nextElementSibling.textContent));
    expect(sum(region.querySelectorAll("dd"))).toBe(numeric(card.getByText("Projected year-end total").nextElementSibling.textContent));
  }
});

it("shows source dates, moving comparison window and an honest overlap review without changing data or making requests", () => {
  vi.stubGlobal("fetch", vi.fn());
  const before = JSON.stringify(props);
  const { unrestricted } = reviews();
  expect(unrestricted.getByText(/Dec 8, 2025 through Jun 30, 2026/)).toBeVisible();
  expect(unrestricted.getByText(/Gift tax source: Dec 7, 2026, 10:00 AM Eastern/)).toBeVisible();
  expect(unrestricted.getByText(/Budget-relieving cash source: Dec 7, 2026, 10:00 AM Eastern/)).toBeVisible();
  const overlap = within(unrestricted.getByRole("complementary", { name: "Review possible overlap" }));
  expect(overlap.getByText(/Excluding pledge payments does not rule out overlap/)).toBeVisible();
  expect(overlap.getByText(/No overlap has been automatically deducted/)).toBeVisible();
  expect(overlap.getByRole("link", { name: "Review manual entries" })).toHaveAttribute("href", "#manual-cash-heading");
  expect(overlap.getByRole("link", { name: "Review opportunity forecasts" })).toHaveAttribute("href", "#opportunity-installments-heading");
  expect(overlap.getByRole("link", { name: "Review comparison sources" })).toHaveAttribute("href", "#same-period-heading");
  expect(overlap.queryByRole("button")).not.toBeInTheDocument();
  expect(overlap.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
  expect(JSON.stringify(props)).toBe(before);
});

it("shows missing comparison and opportunity sources as pending instead of zero", () => {
  const { unrestricted, salary } = reviews({ comparison: { ...props.comparison, ready: false, cash: { window } }, opportunityForecast: null });
  expect(value(unrestricted, "Budget-relieving cash estimate")).toBe("Awaiting source");
  expect(value(unrestricted, "Opportunity forecasts")).toBe("Awaiting source");
  expect(value(salary, "Estimates allocated to salaries")).toBe("Awaiting source");
  expect(value(salary, "Expected salary savings")).toBe("Awaiting source");
  expect(unrestricted.getByText("Projected total: Awaiting projection")).toBeVisible();
  expect(unrestricted.getByText("Budget-relieving cash source: not yet saved")).toBeVisible();
  expect(unrestricted.getByText("Starting total: $813,000.00")).toBeVisible();
});

it("does not imply received cash or a complete forecast when current cash is unavailable", () => {
  const { unrestricted, salary } = reviews({ cashSnapshot: null });
  expect(value(unrestricted, "Received cash")).toBe("Awaiting source");
  expect(unrestricted.getByText("Starting total: Awaiting source")).toBeVisible();
  expect(salary.getByText("Starting total: Awaiting source")).toBeVisible();
  expect(unrestricted.getByText("Projected total: Awaiting projection")).toBeVisible();
});

it("does not carry a prior fiscal year's amounts into the projection review", () => {
  const { unrestricted, salary } = reviews({ now: new Date("2027-07-02T12:00:00Z") });
  expect(value(unrestricted, "Prior-Year Funds Available: expected")).toBe("Awaiting source");
  expect(value(unrestricted, "Pledge installments due")).toBe("Awaiting source");
  expect(value(salary, "Impact Fund cash allocated to salaries")).toBe("Awaiting source");
  expect(unrestricted.getByText("Projected total: Awaiting projection")).toBeVisible();
});

it("preserves legitimate zero estimates and negative net receipts instead of hiding them", () => {
  const comparison = { ...props.comparison, tax: { ...props.comparison.tax, cents: 0 }, cash: { ...props.comparison.cash, cents: -100000, impactCents: 0 } };
  const { unrestricted, salary } = reviews({ comparison });
  expect(value(unrestricted, "Budget-relieving cash estimate")).toBe("-$1,000.00");
  expect(value(salary, "Estimates allocated to salaries")).toBe("$0.00");
  expect(unrestricted.getByText("Projected total: $967,000.00")).toBeVisible();
});

it("keeps gift tax in unrestricted only when the existing salary configuration does not allocate it", () => {
  const { unrestricted } = reviews({ config: { ...props.config, salaryGoal: undefined } });
  expect(value(unrestricted, "Gift tax estimate (10%)")).toBe("$100,000.00");
  expect(value(unrestricted, "Budget-relieving cash estimate")).toBe("$300,000.00");
  expect(unrestricted.queryByText(/gift tax estimate supports the salary goal/)).not.toBeInTheDocument();
});

it("omits comparison claims for legacy inputs and preserves the existing projection", () => {
  const { unrestricted } = reviews({ comparison: undefined });
  expect(unrestricted.queryByText("3. Prior-year estimates")).not.toBeInTheDocument();
  expect(unrestricted.queryByRole("complementary")).not.toBeInTheDocument();
  expect(unrestricted.getByText("Projected total: $968,000.00")).toBeVisible();
});
