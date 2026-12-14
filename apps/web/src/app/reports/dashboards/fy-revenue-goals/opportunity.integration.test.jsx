import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/app/reports/SharedReportHeader", () => ({ default: ({ title, action }) => <header><h1>{title}</h1>{action}</header> }));
import Page from "./page";
import { defaultBudgetFundNames, BUDGET_CASH_GROUPS } from "@/utils/fyBudgetCash";
import { manualSavingsTotals } from "@/utils/manualRevenueSavings";
const API = "/api/reports/fy-revenue-goals", OPP = `${API}/opportunity-installments`, period = { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" };
const revenue = { revision: "r1", canManage: true, source: { projection: "set_aside", columns: {}, queryName: "Eligible" },
  goal: { ...period, cents: 650000000, fixedContributions: [] },
  savings: { revision: null, entries: [], period, activeFiscalYear: true, totals: manualSavingsTotals([]), history: [] },
  snapshot: { receivedCents: 100000, projectedCents: 10000, giftCount: 1, rawRows: 1, duplicateRows: 0, refreshedAt: "2026-12-02T12:00:00Z" } };
const cash = { revision: "c1", canManage: true, source: { columns: {}, mode: "gift", confirmed: true, fundNames: defaultBudgetFundNames() },
  snapshot: { receivedCents: 200000, giftCount: 1, rawRows: 1, duplicateRows: 0, funds: [], refreshedAt: "2026-12-02T12:00:00Z",
    groups: BUDGET_CASH_GROUPS.map((group, index) => ({ ...group, receivedCents: index === 0 ? 200000 : 0, fundCount: index === 0 ? 1 : 0 })) } };
let pledge, forecast;
const scope = () => within(screen.getByRole("region", { name: "P&L goal" }));
const show = label => fireEvent.click(within(screen.getByRole("navigation", { name: "FY Revenue Goals views" })).getByRole("link", { name: label }));
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-02T17:00:00Z"));
  pledge = { revision: "p1", canManage: true, source: { queryName: "Pledges", columns: {} }, rows: [], page: 1, pages: 1, matchedCount: 0, job: null,
    snapshot: { period, outstandingCents: 50000, countableCents: 50000, fundTotals: [], installmentCount: 1, pledgeCount: 1,
      checkedPledges: 1, settledCount: 0, duplicateRows: 0, outsidePeriodRows: 0, refreshedAt: "2026-12-02T12:00:00Z" } };
  forecast = { revision: "f1", period, activeFiscalYear: true, totalCents: 25000, pledgeRefreshedAt: pledge.snapshot.refreshedAt, history: [],
    entries: [{ opportunityId: "1", nxtOpportunityId: "900", constituentName: "Fictional Donor", title: "Fictional opportunity", cents: 25000, countedCents: 25000, fundraisers: [], issue: "" }] };
  vi.stubGlobal("fetch", vi.fn(async url => Response.json(url === OPP ? { forecast, canManage: true } : url.endsWith("/budget-pledges") ? pledge : url.endsWith("/budget-cash") ? cash : revenue)));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it("keeps existing unsplit opportunities entirely in the P&L projection", async () => {
  render(<Page />);
  await waitFor(() => expect(scope().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$2,850.00"));
  expect(scope().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$2,100.00");
  expect(scope().getByRole("progressbar")).not.toHaveAttribute("aria-valuetext", expect.stringContaining("$2,850.00"));
  show("Funding Details");
  expect(within(screen.getByRole("region", { name: "Opportunity forecasts" })).getByText(/Fictional Donor/)).toBeVisible();
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("shows each share once in its own projection, without changing counted or pledged amounts", async () => {
  const next = { ...revenue, goal: { ...revenue.goal, salaryGoal: {
    cents: 85000000, fundGroup: "impact", fundName: defaultBudgetFundNames().impact, includeReinvestment: true,
  } } };
  pledge.snapshot.fundTotals = [{ fundName: "Other", countableCents: 50000 }];
  Object.assign(forecast, { campaignTotalCents: 10000, conservativeCampaignTotalCents: 10000, highEndCampaignTotalCents: 10000 });
  forecast.entries[0].countedCampaignCents = 10000;
  const original = fetch.getMockImplementation();
  fetch.mockImplementation(async (url, options) => url === API ? Response.json(next) : original(url, options));
  render(<Page />);
  await waitFor(() => expect(scope().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$2,650.00"));
  const campaign = within(screen.getByRole("region", { name: "Campaign goal" }));
  expect(campaign.getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$200.00");
  expect(scope().getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$2,500.00");
  expect(campaign.getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$100.00");
  show("Funding Details");
  const table = screen.getByRole("table", { name: "FY27 opportunity projections by goal" });
  expect(within(table).getByRole("row", { name: /Expected/ })).toHaveTextContent("Expected$100.00$150.00$250.00");
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("preserves cash while holding the projection on forecast failure, then recovers from a saved-only reload", async () => {
  const original = fetch.getMockImplementation();
  fetch.mockImplementation(async (url, options) => url === OPP ? Response.json({ error: "Saved planning unavailable" }, { status: 503 }) : original(url, options));
  render(<Page />); await screen.findByText(/Saved planning unavailable/);
  await waitFor(() => expect(scope().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$2,100.00"));
  expect(scope().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("Awaiting projection");
  show("Funding Details");
  fetch.mockImplementation(original); fireEvent.click(await screen.findByRole("button", { name: "Reload opportunity installments" }));
  show("Overview");
  await waitFor(() => expect(scope().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$2,850.00"));
});
it("rechecks saved overlaps after pledge refresh and removes held opportunity amounts from the projection", async () => {
  const original = fetch.getMockImplementation();
  fetch.mockImplementation(async (url, options) => {
    if (url.endsWith("/budget-pledges") && options.method === "POST") {
      pledge = { ...pledge, revision: "p2", snapshot: { ...pledge.snapshot, refreshedAt: "2026-12-02T17:00:00Z" } };
      forecast = { ...forecast, totalCents: 0, pledgeRefreshedAt: pledge.snapshot.refreshedAt,
        entries: forecast.entries.map(entry => ({ ...entry, countedCents: 0, issue: "Linked pledge already counted" })) };
    }
    return original(url, options);
  });
  render(<Page />); await waitFor(() => expect(scope().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$2,850.00"));
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Refresh pledge installments" }));
  await screen.findByText("Linked pledge already counted");
  show("Overview");
  await waitFor(() => expect(scope().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$2,600.00"));
  expect(scope().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$2,100.00");
});
it("removes a planned amount with an app-only confirmation while preserving cash and prior source totals", async () => {
  const original = fetch.getMockImplementation();
  fetch.mockImplementation(async (url, options) => {
    if (url === OPP && options.method === "POST") {
      expect(JSON.parse(options.body)).toMatchObject({ operation: "exclude", revision: "f1", input: { nxtOpportunityId: "900", reason: "Now counted elsewhere" } });
      forecast = { ...forecast, revision: "f2", totalCents: 0, entries: [] };
    }
    return original(url, options);
  });
  render(<Page />); await waitFor(() => expect(scope().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$2,850.00"));
  show("Manage Entries");
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove from projection" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Remove from projection" }));
  fireEvent.change(screen.getByLabelText("Reason for removal"), { target: { value: "Now counted elsewhere" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm removal" }));
  show("Overview");
  await waitFor(() => expect(scope().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$2,600.00"));
  expect(scope().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$2,100.00");
  expect(fetch.mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(1);
});
