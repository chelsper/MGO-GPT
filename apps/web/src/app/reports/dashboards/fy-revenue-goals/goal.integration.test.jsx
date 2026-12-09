import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/app/reports/SharedReportHeader", () => ({ default: ({ title, action }) => <header><h1>{title}</h1>{action}</header> }));
// This suite exercises the existing cash/savings workflows. The real fourth-source
// read, stale checks, and combined roll-up are covered in opportunity.integration.test.jsx.
vi.mock("./OpportunityInstallmentsPanel", async () => {
  const { useEffect } = await import("react");
  return { default: ({ onChange, onRefreshBlockedChange }) => {
    useEffect(() => { onChange({ period: { startsOn: "2026-07-01", endsOn: "2027-06-30" }, activeFiscalYear: true,
      totalCents: 0, pledgeRefreshedAt: "2026-10-19T12:00:00Z" }); onRefreshBlockedChange(false); }, [onChange, onRefreshBlockedChange]);
    return null;
  } };
});
import Page from "./page";
import { BUDGET_CASH_GROUPS, defaultBudgetFundNames } from "@/utils/fyBudgetCash";
import { UNRESTRICTED_GOAL_CONFIG } from "@/app/api/utils/fyUnrestrictedGoal";
import { manualSavingsTotals } from "@/utils/manualRevenueSavings";
const savings = (entries = [], revision = null) => ({ revision, entries, totals: manualSavingsTotals(entries),
  period: { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" }, activeFiscalYear: true, history: [], historyCount: 0 });
const API = "/api/reports/fy-revenue-goals", CASH_API = `${API}/budget-cash`, PLEDGE_API = `${API}/budget-pledges`;
const pledgeFunds = countableCents => [{ fundName: "Other Scholarship", countableCents }];
const initialPledges = { revision: "pledge-one", source: { queryName: "Pledges", columns: {} }, canManage: true, job: null, rows: [], page: 1, pages: 1, matchedCount: 0,
  snapshot: { outstandingCents: 10000000, fundTotals: pledgeFunds(10000000), installmentCount: 10, pledgeCount: 5, checkedPledges: 5, settledCount: 0, duplicateRows: 0, outsidePeriodRows: 0,
    refreshedAt: "2026-10-19T12:00:00Z", period: { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" } } };
const initialRevenue = { revision: "revenue-one", canManage: true, goal: UNRESTRICTED_GOAL_CONFIG, savings: savings(), source: { projection: "remaining", queryName: "Eligible gifts" },
  snapshot: { receivedCents: 100000000, projectedCents: 90000000, giftCount: 100, rawRows: 100, duplicateRows: 0, refreshedAt: "2026-10-19T12:00:00Z" } };
const initialCash = { revision: "cash-one", canManage: true, source: { mode: "gift", confirmed: true, columns: {}, fundNames: defaultBudgetFundNames() }, snapshot: { receivedCents: 50000000, giftCount: 50, rawRows: 50, duplicateRows: 0, refreshedAt: "2026-10-18T12:00:00Z",
  groups: BUDGET_CASH_GROUPS.map((group, i) => ({ ...group, receivedCents: i === 5 ? 50000000 : 0, fundCount: i === 5 ? 1 : 0 })), funds: [] } };
const json = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
const goal = () => within(screen.getByRole("region", { name: "Unrestricted revenue goal" }));
const show = label => fireEvent.click(within(screen.getByRole("navigation", { name: "FY Revenue Goals views" })).getByRole("link", { name: label }));
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-10-19T15:00:00Z"));
  vi.stubGlobal("fetch", vi.fn(async url => json(url === PLEDGE_API ? initialPledges : url === CASH_API ? initialCash : initialRevenue)));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function attentionRevenue(canManage = true) {
  const entries = initialRevenue.goal.fixedContributions.map((item, index) => ({ ...item,
    status: index ? "received" : "expected", expectedDate: index ? null : "2026-10-18" }));
  return { ...initialRevenue, canManage, goal: { ...initialRevenue.goal,
    fixedContributions: entries, manual: { revision: "manual-one", entries, history: [], historyCount: 0 } } };
}
it("takes an attention item to its editable row without writes, refetching, or discarding a draft", async () => {
  const revenue = attentionRevenue(), entry = revenue.goal.manual.entries[0];
  fetch.mockImplementation(async url => json(url === PLEDGE_API ? initialPledges : url === CASH_API ? initialCash : revenue));
  render(<Page />);
  const attention = within(await screen.findByRole("region", { name: "Needs attention" }));
  fireEvent.click(await attention.findByRole("link", { name: `Review ${entry.label}` }));
  const row = screen.getByRole("row", { name: new RegExp(entry.label) });
  await waitFor(() => expect(row).toHaveFocus());
  expect(screen.getByRole("link", { name: "Manage Entries", current: "page" })).toBeVisible();
  fireEvent.click(within(row).getByRole("button", { name: `Edit ${entry.label}` }));
  fireEvent.change(screen.getByLabelText("Description or receipt reference"), { target: { value: "Unsaved review draft" } });
  show("Overview");
  expect(goal().getByText("$3,530,000.00")).toBeVisible();
  fireEvent.click(attention.getByRole("link", { name: `Review ${entry.label}` }));
  expect(screen.getByLabelText("Description or receipt reference")).toHaveValue("Unsaved review draft");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("keeps attention links read-only for shared viewers and opens pledge review details", async () => {
  const revenue = attentionRevenue(false), entry = revenue.goal.manual.entries[0];
  const pledges = { ...initialPledges, canManage: false, snapshot: { ...initialPledges.snapshot, adjustmentsNeedingReview: 4 } };
  fetch.mockImplementation(async url => json(url === PLEDGE_API ? pledges : url === CASH_API ? { ...initialCash, canManage: false } : revenue));
  render(<Page />);
  const attention = within(await screen.findByRole("region", { name: "Needs attention" }));
  fireEvent.click(await attention.findByRole("link", { name: `Review ${entry.label}` }));
  await waitFor(() => expect(screen.getByRole("row", { name: new RegExp(entry.label) })).toHaveFocus());
  expect(screen.getByRole("link", { name: "Funding Details", current: "page" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Manage Entries" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit", exact: true })).toBeNull();
  show("Overview"); fireEvent.click(attention.getByRole("link", { name: "Review 4 pledge adjustments need review" }));
  await waitFor(() => expect(document.getElementById("revenue-pledge-adjustments")).toHaveFocus());
  expect(document.getElementById("revenue-pledge-adjustments")).toHaveAttribute("open");
  expect(fetch).toHaveBeenCalledTimes(3);
});
it("removes a resolved attention item after saving its status without changing counted funding", async () => {
  const revenue = attentionRevenue(), entry = revenue.goal.manual.entries[0];
  fetch.mockImplementation(async url => json(url === PLEDGE_API ? initialPledges : url === CASH_API ? initialCash : revenue));
  render(<Page />);
  const attention = within(await screen.findByRole("region", { name: "Needs attention" }));
  fireEvent.click(await attention.findByRole("link", { name: `Review ${entry.label}` }));
  fireEvent.click(within(screen.getByRole("row", { name: new RegExp(entry.label) })).getByRole("button", { name: `Edit ${entry.label}` }));
  fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "received" } });
  fireEvent.change(screen.getByLabelText("Receipt date"), { target: { value: "2026-10-19" } });
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Receipt confirmed" } });
  fireEvent.click(screen.getByRole("checkbox"));
  const entries = revenue.goal.manual.entries.map(item => ({ ...item, status: "received" }));
  fetch.mockResolvedValueOnce(json({ goal: { ...revenue.goal, fixedContributions: entries,
    manual: { ...revenue.goal.manual, revision: "manual-two", entries } } }));
  fireEvent.click(screen.getByRole("button", { name: "Save contribution" }));
  show("Overview");
  await waitFor(() => expect(attention.queryByRole("link", { name: `Review ${entry.label}` })).toBeNull());
  expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,530,000.00");
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(fetch.mock.calls[3][0]).toBe(`${API}/manual-cash`);
});
it("saves and archives operating savings with immediate goal and bar updates and no NXT refresh", async () => {
  render(<Page />); await waitFor(() => expect(goal().getByText("$3,530,000.00")).toBeVisible());
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: "Add savings" }));
  expect(screen.getByRole("button", { name: "Refresh all dashboard sources" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Savings description"), { target: { value: "Fictional contract reduction" } });
  fireEvent.change(screen.getByLabelText("Savings type"), { target: { value: "operating" } });
  fireEvent.change(screen.getByLabelText("Savings amount"), { target: { value: "1000" } });
  fireEvent.change(screen.getByLabelText("Savings status"), { target: { value: "realized" } });
  fireEvent.change(screen.getByLabelText("Date realized"), { target: { value: "2026-10-18" } });
  fireEvent.change(screen.getByLabelText("Savings note or reason"), { target: { value: "Verified expense reduction" } });
  fireEvent.click(screen.getByRole("checkbox"));
  const item = { key: "saving-one", label: "Fictional contract reduction", category: "operating", status: "realized", cents: 100000, date: "2026-10-18", reason: "Verified expense reduction" };
  fetch.mockResolvedValueOnce(json({ savings: savings([item], "savings-one") }));
  fireEvent.click(screen.getByRole("button", { name: "Save savings" }));
  show("Overview");
  await waitFor(() => expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,531,000.00"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Download PDF" })).toBeEnabled());
  expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,631,000.00");
  expect(goal().getByRole("progressbar")).toHaveTextContent("");
  expect(goal().getByRole("progressbar")).toHaveAttribute("aria-valuetext", expect.stringContaining("Operating Savings: $1,000.00"));
  expect(goal().getByRole("progressbar").querySelector('[data-status="savings"]')).not.toBeNull();
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: "Archive savings: Fictional contract reduction" }));
  fireEvent.change(screen.getByLabelText("Savings note or reason"), { target: { value: "No longer applies" } });
  fetch.mockResolvedValueOnce(json({ savings: savings([{ ...item, archived: true }], "savings-two") }));
  fireEvent.click(screen.getByRole("button", { name: "Archive savings", exact: true }));
  show("Overview");
  await waitFor(() => expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,530,000.00"));
  expect(goal().getByRole("progressbar").querySelector('[data-status="savings"]')).toBeNull();
  expect(fetch.mock.calls.slice(3).map(([url]) => url)).toEqual([`${API}/manual-savings`, `${API}/manual-savings`]);
  expect(JSON.parse(fetch.mock.calls[4][1].body)).toMatchObject({ revision: "savings-one", operation: "archive", input: { key: item.key } });
});
it("updates salary and cash allocation together without labeling savings cash received", async () => {
  const impactCash = { ...initialCash, snapshot: { ...initialCash.snapshot, receivedCents: 110000000,
    groups: initialCash.snapshot.groups.map(group => group.key === "impact" ? { ...group, receivedCents: 60000000 } : group) } };
  fetch.mockImplementation(async url => json(url === CASH_API ? impactCash : url === PLEDGE_API ? initialPledges : initialRevenue));
  render(<Page />); await waitFor(() => expect(goal().getByText("$3,530,000.00")).toBeVisible());
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: "Add savings" }));
  fireEvent.change(screen.getByLabelText("Savings description"), { target: { value: "Fictional vacancy savings" } });
  fireEvent.change(screen.getByLabelText("Savings type"), { target: { value: "salary" } });
  fireEvent.change(screen.getByLabelText("Savings amount"), { target: { value: "200000" } });
  fireEvent.change(screen.getByLabelText("Savings status"), { target: { value: "realized" } });
  fireEvent.change(screen.getByLabelText("Date realized"), { target: { value: "2026-10-18" } });
  fireEvent.change(screen.getByLabelText("Savings note or reason"), { target: { value: "Verified payroll expense reduction" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ savings: savings([{ key: "salary-one", label: "Fictional vacancy savings", category: "salary", status: "realized", cents: 20000000, date: "2026-10-18" }], "salary-revision") }));
  fireEvent.click(screen.getByRole("button", { name: "Save savings" }));
  show("Overview");
  const salary = within(screen.getByRole("region", { name: "Campaign funding obligation" }));
  await waitFor(() => expect(salary.getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$850,000.00"));
  expect(within(salary.getByRole("region", { name: "Campaign funding obligation projected funding sources" })).getByRole("link", { name: "Impact Fund cash allocated to campaign funding" }).closest("th").nextElementSibling).toHaveTextContent("$550,000.00");
  expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,580,000.00");
  expect(salary.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  show("Funding Details");
  expect(screen.getByText(/Cash toward the unrestricted goal: \$550,000.00/)).toBeVisible();
  expect(fetch.mock.calls.slice(3).map(([url]) => url)).toEqual([`${API}/manual-savings`]);
});
it("holds combined goals when savings cannot load, then restores them from a saved-only reload", async () => {
  fetch.mockImplementation(async url => json(url === CASH_API ? initialCash : url === PLEDGE_API ? initialPledges : { ...initialRevenue, savings: null, savingsError: "Savings temporarily unavailable." }));
  render(<Page />); await screen.findByText("Savings temporarily unavailable.");
  expect(goal().queryByRole("progressbar")).not.toBeInTheDocument();
  // The opportunity source can show its own loading status at the same time.
  expect(goal().getByText(/^Waiting for saved savings/)).toHaveAttribute("role", "status");
  show("Funding Details");
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Budget-relieving cash received" })).getAllByText("$500,000.00").length).toBeGreaterThan(0));
  fetch.mockResolvedValueOnce(json({ savings: savings() }));
  fireEvent.click(screen.getByRole("button", { name: "Reload saved savings" }));
  show("Overview");
  await waitFor(() => expect(goal().getByText("$3,530,000.00")).toBeVisible());
  expect(fetch.mock.calls[3][0]).toBe(`${API}/manual-savings`); expect(fetch.mock.calls[3][1].method).toBeUndefined();
});
it("keeps a newly saved entry when a slower source refresh returns older savings", async () => {
  render(<Page />); await waitFor(() => expect(goal().getByText("$3,530,000.00")).toBeVisible());
  let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(json({ ...initialRevenue, revision: "refreshed" })); }));
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Refresh re-investment totals", exact: true }));
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: "Add savings" }));
  fireEvent.change(screen.getByLabelText("Savings description"), { target: { value: "Fictional subscription saving" } });
  fireEvent.change(screen.getByLabelText("Savings type"), { target: { value: "operating" } });
  fireEvent.change(screen.getByLabelText("Savings amount"), { target: { value: "1000" } });
  fireEvent.change(screen.getByLabelText("Savings status"), { target: { value: "realized" } });
  fireEvent.change(screen.getByLabelText("Date realized"), { target: { value: "2026-10-18" } });
  fireEvent.change(screen.getByLabelText("Savings note or reason"), { target: { value: "Verified reduction" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ savings: savings([{ key: "newer", label: "Fictional subscription saving", category: "operating", status: "realized", cents: 100000, date: "2026-10-18" }], "newer-savings") }));
  fireEvent.click(screen.getByRole("button", { name: "Save savings" }));
  await screen.findByText("Savings saved. Nothing changed in NXT.");
  finish();
  show("Funding Details");
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh re-investment totals", exact: true })).toBeEnabled());
  show("Overview");
  expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,531,000.00");
  show("Manage Entries");
  expect(screen.getByRole("button", { name: "Edit savings: Fictional subscription saving" })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(5);
});
it("combines cached snapshots, keeping expected receipts separate without running NXT queries", async () => {
  render(<Page />);
  await waitFor(() => expect(goal().getByText("$3,530,000.00")).toBeVisible());
  expect(goal().getByText("Remaining after pledges").nextElementSibling).toHaveTextContent("$2,870,000.00");
  expect(goal().getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$3,630,000.00");
  expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,630,000.00");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([API, CASH_API, PLEDGE_API]);
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
  const overview = document.querySelector('[aria-label="Fiscal year goals"]');
  const refresh = screen.getByRole("region", { name: "Refresh dashboard sources" });
  expect(overview.compareDocumentPosition(refresh) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(overview.querySelectorAll("details[open]")).toHaveLength(0);
});
it("automatically updates the roll-up after either source refresh, without reloading the other query", async () => {
  render(<Page />); await waitFor(() => expect(goal().getByText("$3,530,000.00")).toBeVisible());
  fetch.mockResolvedValueOnce(json({ ...initialCash, revision: "cash-two", snapshot: { ...initialCash.snapshot, receivedCents: 60000000 } }));
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Refresh cash totals" }));
  show("Overview");
  await waitFor(() => expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,630,000.00"));
  expect(fetch.mock.calls[3][0]).toBe(CASH_API);
  fetch.mockResolvedValueOnce(json({ ...initialRevenue, revision: "revenue-two", snapshot: { ...initialRevenue.snapshot, receivedCents: 200000000, projectedCents: 180000000 } }));
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Refresh re-investment totals", exact: true }));
  show("Overview");
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Campaign funding obligation" })).getByRole("progressbar")).toHaveAttribute("aria-valuetext", "23.5% of campaign funding goal; $200,000.00 counted, $0.00 pledged, and $0.00 expected salary savings toward $850,000.00. Pledged amounts are not received cash; expected savings are not yet realized."));
  expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,630,000.00");
  expect(fetch.mock.calls[4][0]).toBe(API); expect(fetch).toHaveBeenCalledTimes(5);
});
it("preserves the last roll-up on a failed refresh but removes it on lost access", async () => {
  render(<Page />); await waitFor(() => expect(goal().getByText("$3,530,000.00")).toBeVisible());
  fetch.mockResolvedValueOnce(json({ error: "Previous totals unchanged." }, 503));
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Refresh cash totals" }));
  await screen.findByRole("alert"); show("Overview"); expect(goal().getByText("$3,530,000.00")).toBeVisible();
  fetch.mockResolvedValueOnce(json({ error: "Please sign in." }, 401));
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Refresh cash totals" }));
  show("Overview");
  await waitFor(() => expect(goal().queryByText("$3,530,000.00")).not.toBeInTheDocument());
  expect(goal().getByRole("status")).toHaveTextContent("Waiting for saved budget-relieving cash");
  fetch.mockResolvedValueOnce(json({ error: "Please sign in." }, 401));
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Refresh re-investment totals", exact: true }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Unrestricted revenue goal" })).not.toBeInTheDocument());
});
it("shows no full total if cash has not been initialized", async () => {
  fetch.mockImplementation(async url => json(url === PLEDGE_API ? initialPledges : url === CASH_API ? { revision: null, source: null, snapshot: null, canManage: true } : initialRevenue));
  render(<Page />); await screen.findByRole("navigation"); show("Funding Details"); await screen.findByRole("button", { name: "Connect cash query" }); show("Overview");
  expect(goal().queryByRole("progressbar")).not.toBeInTheDocument();
  expect(goal().getByRole("status")).toHaveTextContent("budget-relieving cash");
});
it("shows separate salary progress and routes Impact Fund cash and installments without counting either twice", async () => {
  const impactCash = { ...initialCash, snapshot: { ...initialCash.snapshot, receivedCents: 110000000,
    groups: initialCash.snapshot.groups.map(group => group.key === "impact" ? {...group,receivedCents:60000000,fundCount:1} : group) } };
  const impactPledges = { ...initialPledges, snapshot: { ...initialPledges.snapshot, outstandingCents:40000000, countableCents:40000000,
    fundTotals:[{fundName:"Future. Made. Impact Fund",countableCents:30000000},...pledgeFunds(10000000)] } };
  fetch.mockImplementation(async url=>json(url===CASH_API?impactCash:url===PLEDGE_API?impactPledges:initialRevenue));
  render(<Page/>);
  const salary = within(await screen.findByRole("region", {name:"Campaign funding obligation"}));
  await waitFor(()=>expect(salary.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "100% of campaign funding goal; $700,000.00 counted, $150,000.00 pledged, and $0.00 expected salary savings toward $850,000.00. Pledged amounts are not received cash; expected savings are not yet realized."));
  expect(goal().getByText("$3,530,000.00")).toBeVisible();
  expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,780,000.00");
  fireEvent.click(screen.getByText("View unrestricted breakdown"));
  fireEvent.click(screen.getByText("View campaign funding breakdown"));
  expect(goal().getByText("Pledged toward this goal").nextElementSibling).toHaveTextContent("$250,000.00");
  expect(salary.getByText("Pledged toward this goal").nextElementSibling).toHaveTextContent("$150,000.00");
  show("Funding Details");
  expect(screen.getByText(/Cash toward the unrestricted goal: \$500,000.00/)).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(3);
  fetch.mockResolvedValueOnce(json({...impactCash,snapshot:{...impactCash.snapshot,receivedCents:140000000,
    groups:impactCash.snapshot.groups.map(group=>group.key==="impact"?{...group,receivedCents:90000000}:group)}}));
  fireEvent.click(screen.getByRole("button",{name:"Refresh cash totals"}));
  show("Overview");
  await waitFor(()=>expect(salary.getByRole("progressbar")).toHaveAttribute("aria-valuenow","100"));
  await waitFor(() => expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,680,000.00"));
  expect(salary.getByText("$150,000.00")).toBeVisible();
});
it("refreshes pledged installments in the headline and bar without modifying counted cash", async () => {
  render(<Page />); await waitFor(() => expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,630,000.00"));
  expect(goal().getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$3,630,000.00");
  fetch.mockResolvedValueOnce(json({ ...initialPledges, snapshot: { ...initialPledges.snapshot, outstandingCents: 20000000, fundTotals: pledgeFunds(20000000) } }));
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Refresh pledge installments" }));
  show("Overview");
  await waitFor(() => expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,730,000.00"));
  expect(goal().getByText("$3,530,000.00")).toBeVisible();
  expect(goal().getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$3,730,000.00");
  expect(goal().getByRole("progressbar")).toHaveAttribute("aria-valuetext", expect.stringContaining("Pledged: $200,000.00"));
  expect(fetch.mock.calls[3][0]).toBe(PLEDGE_API);
});
it("uses the adjusted installment total instead of the NXT balance without changing cash", async () => {
  fetch.mockImplementation(async url => json(url === PLEDGE_API ? { ...initialPledges, snapshot: { ...initialPledges.snapshot, countableCents: 7500000, fundTotals: pledgeFunds(7500000) } } : url === CASH_API ? initialCash : initialRevenue));
  render(<Page />); await waitFor(() => expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,605,000.00"));
  expect(goal().getByText("$3,530,000.00")).toBeVisible();
  fireEvent.click(screen.getByText("View unrestricted breakdown"));
  expect(goal().getByText("Pledged toward this goal").nextElementSibling).toHaveTextContent("$75,000.00");
});
it("rolls a manual receipt immediately into both projections without refreshing either NXT query", async () => {
  const config = { ...UNRESTRICTED_GOAL_CONFIG, manual: { revision: null, entries: UNRESTRICTED_GOAL_CONFIG.fixedContributions.map(item => ({ ...item, archived: false, origin: "initial", receivedDate: null, reason: "Existing" })), history: [], historyCount: 0 } };
  fetch.mockImplementation(async url => json(url === PLEDGE_API ? initialPledges : url === CASH_API ? initialCash : { ...initialRevenue, goal: config }));
  render(<Page />); await waitFor(() => expect(goal().getByText("$3,530,000.00")).toBeVisible());
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: "Add contribution" }));
  expect(screen.getByRole("button", { name: "Refresh all dashboard sources" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Description or receipt reference"), { target: { value: "Additional receipt" } });
  fireEvent.change(screen.getByLabelText("Funding source"), { target: { value: "other_current_year" } });
  fireEvent.change(screen.getByLabelText("Contribution amount"), { target: { value: "1000" } });
  fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "received" } });
  fireEvent.change(screen.getByLabelText("Receipt date"), { target: { value: "2026-10-18" } });
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Separate receipt" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ goal: { ...config, fixedContributions: [...config.fixedContributions, { key: "extra", label: "Additional receipt", cents: 100000 }] } }));
  fireEvent.click(screen.getByRole("button", { name: "Save contribution" }));
  show("Overview");
  await waitFor(() => expect(goal().getByText("$3,531,000.00")).toBeVisible());
  expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,631,000.00"); expect(fetch).toHaveBeenCalledTimes(4);
  expect(fetch.mock.calls[3][0]).toBe(`${API}/manual-cash`);
});

it("reclassifies a manual item without changing either roll-up or refreshing NXT sources", async () => {
  const item = { key: "separate", label: "Fictional separate contribution", cents: 100000, archived: false, origin: "manual", receivedDate: "2026-10-01", reason: "Previously entered" };
  const makeGoal = (entry, revision) => ({ ...UNRESTRICTED_GOAL_CONFIG, fixedContributions: [entry],
    manual: { revision, entries: [entry], history: [], historyCount: 0 } });
  const config = makeGoal(item, "manual-one");
  fetch.mockImplementation(async url => json(url === PLEDGE_API ? initialPledges : url === CASH_API ? initialCash : { ...initialRevenue, goal: config }));
  render(<Page />);
  await waitFor(() => expect(goal().getByText("$501,000.00")).toBeVisible());
  const assertTotals = () => {
    expect(goal().getByText("$501,000.00")).toBeVisible();
    expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$601,000.00");
    expect(goal().getByText("Remaining after pledges").nextElementSibling).toHaveTextContent("$5,899,000.00");
  };
  const receiptLegend = () => within(document.querySelector('[aria-label="Goal progress sources"]'));
  const statusAmount = label => receiptLegend().getByText(label).nextElementSibling.querySelector("span").textContent;
  expect(statusAmount("Prior-Year Funds")).toBe("$1,000.00");
  expect(statusAmount("This-Year Cash Received")).toBe("$500,000.00");
  const initialProgress = goal().getByRole("progressbar").getAttribute("aria-valuenow");
  const initialSegments = goal().getByRole("progressbar").innerHTML;
  show("Manage Entries");
  expect(screen.getByRole("heading", { name: "Finance-Approved Funding" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: `Edit ${item.label}` }));
  fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "expected" } });
  fireEvent.change(screen.getByLabelText("Expected date (optional)"), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Confirmed expected, separate from queries" } });
  fireEvent.click(screen.getByRole("checkbox"));
  const expected = { ...item, status: "expected", receivedDate: null, expectedDate: "2026-12-01" };
  fetch.mockResolvedValueOnce(json({ goal: makeGoal(expected, "manual-two") }));
  fireEvent.click(screen.getByRole("button", { name: "Save contribution" }));
  show("Overview");
  await waitFor(() => expect(screen.queryByRole("button", { name: "Save contribution" })).not.toBeInTheDocument());
  assertTotals();
  expect(statusAmount("This-Year Cash Received")).toBe("$500,000.00");
  expect(statusAmount("Prior-Year Funds")).toBe("$1,000.00");
  expect(goal().getByRole("progressbar")).toHaveAttribute("aria-valuenow", initialProgress);
  expect(goal().getByRole("progressbar").innerHTML).toBe(initialSegments);
  expect(JSON.parse(fetch.mock.calls[3][1].body)).toMatchObject({ revision: "manual-one", input: { key: item.key, status: "expected", receivedDate: "", expectedDate: "2026-12-01" } });
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: `Edit ${item.label}` }));
  fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "received" } });
  fireEvent.change(screen.getByLabelText("Receipt date"), { target: { value: "2026-10-19" } });
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Receipt verified, still separate from queries" } });
  fireEvent.click(screen.getByRole("checkbox"));
  const received = { ...expected, status: "received", receivedDate: "2026-10-19", expectedDate: null };
  fetch.mockResolvedValueOnce(json({ goal: makeGoal(received, "manual-three") }));
  fireEvent.click(screen.getByRole("button", { name: "Save contribution" }));
  show("Overview");
  await waitFor(() => expect(screen.queryByRole("button", { name: "Save contribution" })).not.toBeInTheDocument());
  expect(statusAmount("Prior-Year Funds")).toBe("$1,000.00");
  expect(statusAmount("This-Year Cash Received")).toBe("$500,000.00");
  expect(goal().getByRole("progressbar")).toHaveAttribute("aria-valuenow", initialProgress);
  expect(goal().getByRole("progressbar").innerHTML).toBe(initialSegments);
  expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$501,000.00");
  expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$601,000.00");
  expect(JSON.parse(fetch.mock.calls[4][1].body)).toMatchObject({ revision: "manual-two", input: { key: item.key, status: "received", receivedDate: "2026-10-19", expectedDate: "" } });
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(fetch.mock.calls.slice(3).map(([url]) => url)).toEqual([`${API}/manual-cash`, `${API}/manual-cash`]);
});

const allButton = () => screen.getByRole("button", { name: "Refresh all dashboard sources" });
it("saving both annual goals immediately reallocates cash and pledges across both cards and funding details", async () => {
  const config = { ...initialRevenue.goal, manual: { revision: "manual-one", entries: initialRevenue.goal.fixedContributions, history: [] } };
  const cash = { ...initialCash, snapshot: { ...initialCash.snapshot, receivedCents: 110000000,
    groups: initialCash.snapshot.groups.map(group => group.key === "impact" ? { ...group, receivedCents: 60000000 } : group) } };
  const pledges = { ...initialPledges, snapshot: { ...initialPledges.snapshot, outstandingCents: 40000000, countableCents: 40000000,
    fundTotals: [{ fundName: "Future. Made. Impact Fund", countableCents: 30000000 }, ...pledgeFunds(10000000)] } };
  fetch.mockImplementation(async url => json(url === CASH_API ? cash : url === PLEDGE_API ? pledges : { ...initialRevenue, goal: config, canEditGoals: true }));
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  expect(goal().getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$3,780,000.00");
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: "Edit annual goals" }));
  fireEvent.change(screen.getByLabelText("Unrestricted annual goal"), { target: { value: "7000000" } });
  fireEvent.change(screen.getByLabelText("Campaign funding annual goal"), { target: { value: "600000" } });
  fireEvent.change(screen.getByLabelText("Reason for change"), { target: { value: "Fictional revised budget" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ goal: { ...config, cents: 700000000, salaryGoal: { ...config.salaryGoal, cents: 60000000 } } }));
  fireEvent.click(screen.getByRole("button", { name: "Save annual goals" }));
  await screen.findByText(/Goals saved/); show("Overview");
  expect(goal().getByText("Annual goal").nextElementSibling).toHaveTextContent("$7,000,000.00");
  expect(goal().getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$4,030,000.00");
  expect(goal().getByText("Remaining after pledges").nextElementSibling).toHaveTextContent("$2,970,000.00");
  expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$4,030,000.00");
  const salary = within(screen.getByRole("region", { name: "Campaign funding obligation" }));
  expect(salary.getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$600,000.00");
  expect(salary.getByText("Pledged toward this goal").nextElementSibling).toHaveTextContent("$0.00");
  expect(salary.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  show("Funding Details");
  expect(screen.getByText(/Cash toward the unrestricted goal: \$600,000.00/)).toBeVisible();
  expect(fetch.mock.calls.filter(([, options]) => options.method)).toHaveLength(1);
  expect(fetch.mock.calls.at(-1)[0]).toBe(`${API}/targets`);
});
it("reloads changed saved goals, manual entries and panel data without refreshing NXT", async () => {
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  const updated = { ...initialRevenue, goal: { ...initialRevenue.goal, cents: 700000000,
    fixedContributions: [...initialRevenue.goal.fixedContributions, { key: "new", label: "Fictional new prior-year allocation", cents: 10000000 }] } };
  updated.goal.manual = { revision: "updated", entries: updated.goal.fixedContributions, history: [], historyCount: 0 };
  const opportunities = { forecast: { entries: [], totalCents: 0, period: initialPledges.snapshot.period, activeFiscalYear: true,
    pledgeRefreshedAt: initialPledges.snapshot.refreshedAt } };
  fetch.mockImplementation(async url => json(url === CASH_API ? initialCash : url === PLEDGE_API ? initialPledges : url.endsWith("opportunity-installments") ? opportunities : updated));
  fireEvent.click(screen.getByRole("button", { name: "Reload saved totals" }));
  await screen.findByText(/Saved totals are up to date/);
  expect(goal().getByText("Annual goal").nextElementSibling).toHaveTextContent("$7,000,000.00");
  expect(goal().getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$3,730,000.00");
  expect(goal().getByText("Remaining after pledges").nextElementSibling).toHaveTextContent("$3,270,000.00");
  show("Funding Details"); expect(screen.getByRole("row", { name: /Fictional new prior-year allocation/ })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(7); expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
const zeroComparison = { canManage: true, revision: "comparison-one", source: { queryName: "Fictional comparison", columns: {}, confirmed: true },
  snapshot: { period: { startsOn: "2025-07-01", endsOn: "2026-06-30" }, coverageStartsOn: "2025-07-01", days: [], refreshedAt: "2026-10-19T12:00:00Z" } };
it("restores comparison estimates with saved totals after lost-access recovery", async () => {
  const revenue = { ...initialRevenue, samePeriod: { tax: { ...zeroComparison, snapshot: { ...zeroComparison.snapshot,
    days: [{ date: "2025-12-08", cents: 100000000 }] } }, cash: zeroComparison } };
  const saved = async url => json(url === CASH_API ? initialCash : url === PLEDGE_API ? initialPledges : revenue);
  fetch.mockImplementation(saved);
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  const before = within(screen.getByRole("region", { name: "Campaign funding obligation" })).getByText("Projected year-end total").nextElementSibling.textContent;
  expect(before).toBe("$200,000.00");
  fetch.mockResolvedValueOnce(json({}, 401));
  fireEvent.click(screen.getByRole("button", { name: "Reload saved totals" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Unrestricted revenue goal" })).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Reload saved totals" }));
  await waitFor(() => expect(allButton()).toBeEnabled());
  expect(screen.getByRole("region", { name: "FY26-based estimates" })).toBeVisible();
  await waitFor(() => expect(within(screen.getByRole("region", { name: "Campaign funding obligation" })).getByText("Projected year-end total").nextElementSibling.textContent).toBe(before));
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("lets a read-only viewer reload saved configuration when no source existed on opening", async () => {
  const revenue = { ...initialRevenue, canManage: false, source: null, snapshot: null };
  fetch.mockImplementation(async url => json(url === CASH_API ? { ...initialCash, canManage: false } : url === PLEDGE_API ? { ...initialPledges, canManage: false } : revenue));
  render(<Page />);
  const reload = await screen.findByRole("button", { name: "Reload saved totals" });
  await waitFor(() => expect(reload).toBeEnabled());
  fetch.mockImplementation(async url => json(url === CASH_API ? { ...initialCash, canManage: false } : url === PLEDGE_API ? { ...initialPledges, canManage: false }
    : url.endsWith("opportunity-installments") ? { forecast: { entries: [], totalCents: 0, period: initialPledges.snapshot.period,
      activeFiscalYear: true, pledgeRefreshedAt: initialPledges.snapshot.refreshedAt } } : { ...initialRevenue, canManage: false }));
  fireEvent.click(reload); await screen.findByText(/Saved totals are up to date/);
  expect(goal().getByText("Counted + pledged").nextElementSibling).toHaveTextContent("$3,630,000.00");
  expect(screen.queryByRole("button", { name: "Refresh all dashboard sources" })).toBeNull();
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("keeps a savings draft across views without refetching or exposing edits in Funding Details", async () => {
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: "Add savings" }));
  fireEvent.change(screen.getByLabelText("Savings description"), { target: { value: "Keep this unsaved draft" } });
  show("Funding Details");
  expect(screen.getByRole("heading", { name: "Operating & salary savings" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add savings" })).not.toBeInTheDocument();
  expect(screen.queryByRole("form", { name: "Savings entry" })).not.toBeInTheDocument();
  expect(allButton()).toBeDisabled();
  show("Overview");
  fireEvent.click(screen.getByRole("link", { name: "Return to Manage Entries" }));
  expect(screen.getByLabelText("Savings description")).toHaveValue("Keep this unsaved draft");
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(allButton()).toBeEnabled();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("preserves installment adjustments across views and keeps changes in Manage Entries", async () => {
  const rows = [{ key: "installment-one", name: "Fictional donor", giftId: "100", fundName: "Other Scholarship", dueDate: "2026-12-20", scheduledCents: 100000, outstandingCents: 100000 }];
  fetch.mockImplementation(async url => json(url === PLEDGE_API ? { ...initialPledges, rows, matchedCount: 1 } : url === CASH_API ? initialCash : initialRevenue));
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  show("Funding Details");
  fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  expect(screen.getByRole("rowheader", { name: /Fictional donor/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Adjust Fictional donor" })).not.toBeInTheDocument();
  show("Manage Entries");
  fireEvent.click(screen.getByRole("button", { name: "Adjust Fictional donor" }));
  fireEvent.change(screen.getByLabelText("Amount counted toward goal"), { target: { value: "50" } });
  fireEvent.change(screen.getByLabelText("Reason for this adjustment"), { target: { value: "Keep this reason" } });
  show("Overview");
  expect(allButton()).toBeDisabled();
  fireEvent.click(screen.getByRole("link", { name: "Return to Manage Entries" }));
  expect(screen.getByLabelText("Amount counted toward goal")).toHaveValue("50");
  expect(screen.getByLabelText("Reason for this adjustment")).toHaveValue("Keep this reason");
  fireEvent.click(screen.getByRole("button", { name: "Cancel adjustment" }));
  expect(allButton()).toBeEnabled();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("refreshes all five sources and updates the panels and roll-up without changing manual entries", async () => {
  const posts = [];
  fetch.mockImplementation(async (url, options) => {
    const state = url.includes("/same-period/") ? zeroComparison : url === CASH_API ? initialCash : url === PLEDGE_API ? initialPledges : initialRevenue;
    if (!options.method) return json(state);
    posts.push({ url, body: JSON.parse(options.body) });
    const snapshot = url.includes("/same-period/") ? state.snapshot : url === CASH_API ? { ...state.snapshot, receivedCents: 60000000 }
      : url === PLEDGE_API ? { ...state.snapshot, outstandingCents: 20000000, fundTotals: pledgeFunds(20000000) }
        : { ...state.snapshot, receivedCents: 200000000, projectedCents: 180000000 };
    return json({ ...state, revision: "updated", snapshot });
  });
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  fireEvent.click(allButton());
  await screen.findByText("All dashboard sources updated.");
  expect(posts.map(post => post.url)).toEqual([API, CASH_API, PLEDGE_API, `${API}/same-period/tax`, `${API}/same-period/cash`]);
  expect(posts.map(post => post.body.revision)).toEqual(["revenue-one", "cash-one", "pledge-one", "comparison-one", "comparison-one"]);
  expect(goal().getByText("Counted toward goal").nextElementSibling).toHaveTextContent("$3,630,000.00");
  expect(goal().getByText("Projected year-end total").nextElementSibling).toHaveTextContent("$3,830,000.00");
  show("Funding Details");
  expect(within(screen.getByRole("region", { name: "Budget-relieving cash received" })).getAllByText("$600,000.00")).not.toHaveLength(0);
  expect(within(screen.getByRole("region", { name: "Pledge installments due" })).getByText("$200,000.00")).toBeVisible();
  expect(allButton()).toBeEnabled();
});

it("locks source actions during refresh and prevents double clicks", async () => {
  let finish;
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  fetch.mockImplementation(async (url, options) => {
    if (options.method && url === API) return new Promise(resolve => { finish = () => resolve(json(initialRevenue)); });
    if (url.includes("/same-period/")) return json(zeroComparison);
    return json(url === CASH_API ? initialCash : url === PLEDGE_API ? initialPledges : initialRevenue);
  });
  fireEvent.click(allButton());
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  expect(screen.getByRole("button", { name: "Refreshing dashboard sources..." })).toBeDisabled();
  show("Funding Details");
  expect(screen.getByRole("button", { name: "Refresh cash totals" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Refresh pledge installments" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Manage source" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Refreshing dashboard sources..." }));
  finish();
  await screen.findByText("All dashboard sources updated.");
  expect(fetch.mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(5);
});

it("preserves unsaved cash settings rather than discarding them on refresh all", async () => {
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  show("Funding Details");
  fireEvent.click(screen.getByRole("button", { name: "Manage cash source" }));
  expect(allButton()).toBeDisabled();
  fireEvent.change(screen.getByLabelText("NXT fund name for JU Parents Fund"), { target: { value: "Custom parents fund" } });
  fireEvent.click(screen.getByRole("button", { name: "Manage cash source" }));
  expect(allButton()).toBeDisabled();
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Continue editing cash source" }));
  expect(screen.getByLabelText("NXT fund name for JU Parents Fund")).toHaveValue("Custom parents fund");
});

it("shows partial failure and keeps the previous cash result while other sources finish", async () => {
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  fetch.mockImplementation(async (url, options) => url === CASH_API && options.method
    ? json({ error: "Cash query unavailable. Previous totals are unchanged." }, 503)
    : json(url.includes("/same-period/") ? zeroComparison : url === CASH_API ? initialCash : url === PLEDGE_API ? initialPledges : initialRevenue));
  fireEvent.click(allButton());
  await screen.findByText("4 of 5 sources updated. Review the details below.");
  expect(screen.getByText(/Cash query unavailable/)).toBeVisible();
  expect(screen.getByText(/Sources may have different refresh dates/)).toBeVisible();
  expect(goal().getByText("$3,530,000.00")).toBeVisible();
});

it("waits for pledge continuations and does not run the panel's automatic loop at the same time", async () => {
  const operations = [];
  fetch.mockImplementation(async (url, options) => {
    if (url.includes("/same-period/")) return json(zeroComparison);
    if (url !== PLEDGE_API || !options.method) return json(url === CASH_API ? initialCash : url === PLEDGE_API ? initialPledges : initialRevenue);
    const body = JSON.parse(options.body); operations.push(body.operation);
    return json(body.operation === "refresh" ? { ...initialPledges, revision: "job-started", job: { status: "running", source: initialPledges.source, completed: 0, total: 5 } } : { ...initialPledges, revision: "job-done" });
  });
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  fireEvent.click(allButton());
  await screen.findByText(/Checking pledge balances: 0 of 5/);
  expect(screen.queryByText("All dashboard sources updated.")).not.toBeInTheDocument();
  await screen.findByText("All dashboard sources updated.");
  expect(operations).toEqual(["refresh", "continue"]);
});

it("removes all dashboard totals and stops further refreshes on lost access", async () => {
  render(<Page />); await waitFor(() => expect(allButton()).toBeEnabled());
  fetch.mockImplementation(async url => url === CASH_API ? json({ error: "Please sign in." }, 401) : json(initialRevenue));
  fireEvent.click(allButton());
  await screen.findByRole("alert");
  expect(screen.queryByRole("region", { name: "Unrestricted revenue goal" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Refresh all dashboard sources" })).not.toBeInTheDocument();
  expect(fetch.mock.calls.filter(([url, options]) => url === PLEDGE_API && options.method)).toHaveLength(0);
});
