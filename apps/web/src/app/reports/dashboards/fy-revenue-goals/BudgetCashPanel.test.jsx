import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BUDGET_CASH_GROUPS, budgetFundGroup, defaultBudgetFundNames } from "@/utils/fyBudgetCash";
import BudgetCashPanel from "./BudgetCashPanel";
import { RevenuePreviewContext } from "./RevenueChangePreview";
import { setImpactSplit } from "@/utils/impactGiftAllocations";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
const source = { queryId: "31075", queryName: "Budget Cash", mode: "gift", confirmed: true, fundNames: defaultBudgetFundNames(),
  columns: { giftId: "System Record ID", amount: "Gift Amount", fundId: "Fund System Record ID", fundName: "Fund Description" } };
const saved = { revision: "one", canManage: true, source, snapshot: { receivedCents: 100000, giftCount: 12, rawRows: 13, duplicateRows: 1, refreshedAt: "2026-10-19T12:00:00Z",
  groups: BUDGET_CASH_GROUPS.map((group, i) => ({ ...group, receivedCents: i === 0 ? 75000 : i === 5 ? 25000 : 0, fundCount: i === 0 || i === 5 ? 1 : 0 })),
  funds: [{ id: "101", name: "JU's Greatest Needs", groupKey: "greatest_needs", receivedCents: 75000, giftCount: 10 }, { id: "102", name: "Named Scholarship", groupKey: "other", receivedCents: 25000, giftCount: 2 }] } };
const json = (data, ok = true, status = 200) => ({ ok, status, json: async () => data });
beforeEach(() => vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(saved))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("shows only nonzero fund rows and the reconciled total without refreshing the source", async () => {
  render(<BudgetCashPanel />);
  await screen.findAllByText("$1,000.00");
  const table = screen.getByRole("table", { name: "Budget-relieving cash received by fund" });
  expect(within(table).getAllByRole("row")).toHaveLength(4);
  expect(within(table).getByRole("row", { name: "JU's Greatest Needs $750.00" })).toBeVisible();
  expect(within(table).getByRole("row", { name: "Other Scholarships $250.00" })).toBeVisible();
  expect(within(table).getByRole("row", { name: "Total budget-relieving cash received $1,000.00" })).toBeVisible();
  expect(screen.getByText(/only the 10% re-investment amount/)).toBeVisible();
  expect(screen.queryByText(/JU Parents Fund|matching fund returned|six amounts/i)).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1); expect(fetch.mock.calls[0][0]).toBe("/api/reports/fy-revenue-goals/budget-cash");
  expect(fetch.mock.calls[0][1].method).toBeUndefined();
  fireEvent.click(screen.getByText("View included funds and calculation details"));
  expect(screen.getByText("Named Scholarship")).toBeVisible();
  expect(screen.getByText("System ID 102")).toBeVisible();
});
it("restores a funded row on refresh, hides it again at zero and keeps credits visible", async () => {
  const refreshed = receivedCents => ({
    ...saved, canManage: false,
    snapshot: { ...saved.snapshot, receivedCents: saved.snapshot.receivedCents + receivedCents,
      groups: saved.snapshot.groups.map(group => group.key === "parent" ? { ...group, fundCount: 1, receivedCents } : group),
      funds: [...saved.snapshot.funds, { id: "103", name: "JU Parents Fund", groupKey: "parent", receivedCents }] },
  });
  fetch.mockResolvedValueOnce(json(refreshed(0)));
  const { rerender } = render(<BudgetCashPanel />);
  fireEvent.click(await screen.findByText("View included funds and calculation details"));
  expect(screen.queryByText(/JU Parents Fund/)).not.toBeInTheDocument();
  rerender(<BudgetCashPanel refreshResult={refreshed(1)} />);
  expect(screen.getByRole("row", { name: "JU Parents Fund $0.01" })).toBeVisible();
  expect(screen.getByRole("row", { name: "Total budget-relieving cash received $1,000.01" })).toBeVisible();
  expect(screen.getByText("System ID 103")).toBeVisible();
  rerender(<BudgetCashPanel refreshResult={refreshed(0)} />);
  expect(screen.queryByText(/JU Parents Fund/)).not.toBeInTheDocument();
  rerender(<BudgetCashPanel refreshResult={refreshed(-500)} />);
  expect(screen.getByRole("row", { name: "JU Parents Fund -$5.00" })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("shows a neutral message rather than an empty table or missing-fund warning when all rows net to zero", async () => {
  fetch.mockResolvedValueOnce(json({ ...saved, snapshot: { ...saved.snapshot, receivedCents: 0, funds: [],
    groups: saved.snapshot.groups.map(group => ({ ...group, receivedCents: 0, fundCount: 0 })) } }));
  render(<BudgetCashPanel />);
  expect(await screen.findByText(/No net cash received to date/)).toBeVisible();
  expect(screen.getByText("$0.00")).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
it("keeps the last successful total when refreshing fails and uses saved cash settings", async () => {
  render(<BudgetCashPanel />); await screen.findAllByText("$1,000.00");
  fetch.mockResolvedValueOnce(json({ error: "Query unavailable; previous totals are unchanged." }, false, 503));
  fireEvent.click(screen.getByRole("button", { name: "Refresh cash totals" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("previous totals");
  expect(screen.getAllByText("$1,000.00")).toHaveLength(2);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ operation: "refresh", input: source, revision: "one" });
});
it("connects the cash query with suggested fields and one explicit confirmation", async () => {
  fetch.mockResolvedValueOnce(json({ revision: null, source: null, snapshot: null, canManage: true }));
  render(<BudgetCashPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Connect cash query" }));
  expect(screen.getByText("Not refreshed")).toBeVisible();
  expect(screen.queryByText(/No net cash/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save cash source and refresh" })).toBeDisabled();
  fetch.mockResolvedValueOnce(json({ fields: Object.values(source.columns), queryName: source.queryName }));
  fireEvent.click(screen.getByRole("button", { name: "Load cash query fields" }));
  await waitFor(() => expect(screen.getByLabelText("Fund system record ID")).toHaveValue("Fund System Record ID"));
  expect(screen.getByLabelText("Whole-gift amount")).toHaveValue("Gift Amount");
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json(saved));
  fireEvent.click(screen.getByRole("button", { name: "Save cash source and refresh" }));
  await screen.findAllByText("$1,000.00");
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ operation: "refresh", input: { ...source, columns: { ...source.columns, splitId: "" } }, revision: null });
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});
it("requires a fresh confirmation when fund names or amount basis change", async () => {
  render(<BudgetCashPanel />); fireEvent.click(await screen.findByRole("button", { name: "Manage cash source" }));
  fetch.mockResolvedValueOnce(json({ fields: [...Object.values(source.columns), "Gift Split Amount", "Gift Split System Record ID"], queryName: source.queryName }));
  fireEvent.click(screen.getByRole("button", { name: "Load cash query fields" }));
  await waitFor(() => expect(screen.getByLabelText("Whole-gift amount")).not.toBeDisabled());
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("NXT fund name for JU Parents Fund"), { target: { value: "Parents Fund" } });
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Amount basis"), { target: { value: "split" } });
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(screen.getByLabelText("Fund-split amount")).toHaveValue("Gift Split Amount");
  expect(screen.getByLabelText("Gift split system record ID")).toHaveValue("Gift Split System Record ID");
});
it("hides management from viewers and removes cash data after access is revoked", async () => {
  fetch.mockResolvedValueOnce(json({ ...saved, canManage: false }));
  const view = render(<BudgetCashPanel />); await screen.findAllByText("$1,000.00");
  expect(screen.queryByRole("button")).not.toBeInTheDocument(); view.unmount();
  render(<BudgetCashPanel />); await screen.findByRole("button", { name: "Refresh cash totals" });
  fetch.mockResolvedValueOnce(json({ error: "No longer shared." }, false, 403));
  fireEvent.click(screen.getByRole("button", { name: "Refresh cash totals" }));
  await screen.findByRole("alert");
  expect(screen.queryByText("$1,000.00")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Manage cash source" })).not.toBeInTheDocument();
});
it("recovers initial loading failures with the saved source, not blank defaults", async () => {
  fetch.mockResolvedValueOnce(json({ error: "Temporarily unavailable" }, false, 503));
  render(<BudgetCashPanel />); await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Reload saved cash totals" }));
  fireEvent.click(await screen.findByRole("button", { name: "Manage cash source" }));
  expect(screen.getByLabelText("Gift system record ID")).toHaveValue(source.columns.giftId);
});

it("saves corrected fund names without loading metadata and shows persisted labels and regrouped totals", async () => {
  const funds = [
    { id: "101", name: "JU Parents Fund", receivedCents: 75000, giftCount: 10 },
    { id: "102", name: "Future. Rising. Scholarship Fund", receivedCents: 25000, giftCount: 2 },
  ];
  const regroup = (fundNames, revision) => {
    const assigned = funds.map(fund => ({ ...fund, groupKey: budgetFundGroup(fund.name, fundNames) }));
    return { ...saved, revision, source: { ...source, fundNames }, snapshot: { ...saved.snapshot, funds: assigned,
      groups: BUDGET_CASH_GROUPS.map(group => ({ ...group, fundCount: assigned.filter(fund => fund.groupKey === group.key).length,
        receivedCents: assigned.filter(fund => fund.groupKey === group.key).reduce((sum, fund) => sum + fund.receivedCents, 0) })) } };
  };
  let persisted = regroup({ ...source.fundNames, parent: "JU Parent Fund", future_rising: "Future Rising Scholarship Fund" }, "one");
  fetch.mockImplementation(async (_url, options) => {
    if (options?.method === "POST") {
      const body = JSON.parse(options.body);
      expect(body.operation).toBe("refresh");
      expect(body.input.fundNames).toEqual(defaultBudgetFundNames());
      persisted = regroup(body.input.fundNames, "two");
    }
    return json(structuredClone(persisted));
  });
  const view = render(<BudgetCashPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Manage cash source" }));
  expect(screen.getByLabelText("Gift system record ID")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Save cash source and refresh" })).toBeEnabled();
  fireEvent.change(screen.getByLabelText("NXT fund name for JU Parents Fund"), { target: { value: "JU Parents Fund" } });
  fireEvent.change(screen.getByLabelText("NXT fund name for Future. Rising. Scholarship Fund"), { target: { value: "Future. Rising. Scholarship Fund" } });
  expect(screen.getByText("Matches 1 saved fund: JU Parents Fund (ID 101).")).toBeVisible();
  expect(screen.getByText("Matches 1 saved fund: Future. Rising. Scholarship Fund (ID 102).")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("unsaved cash-source changes");
  expect(screen.getByRole("button", { name: "Refresh cash totals" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Save cash source and refresh" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Save cash source and refresh" }));
  await screen.findByText(/Cash source saved and totals refreshed/);
  const table = screen.getByRole("table", { name: "Budget-relieving cash received by fund" });
  expect(within(table).getByRole("row", { name: "JU Parents Fund $750.00" })).toBeVisible();
  expect(within(table).getByRole("row", { name: "Future. Rising. Scholarship Fund $250.00" })).toBeVisible();
  expect(within(table).queryByRole("row", { name: /Other Scholarships/ })).not.toBeInTheDocument();
  expect(within(table).getByRole("row", { name: "Total budget-relieving cash received $1,000.00" })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2);
  view.unmount(); render(<BudgetCashPanel />);
  expect(await screen.findByRole("row", { name: "JU Parents Fund $750.00" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Manage cash source" }));
  expect(screen.getByLabelText("NXT fund name for Future. Rising. Scholarship Fund")).toHaveValue("Future. Rising. Scholarship Fund");
});

it("offers the exact legacy-name correction without silently changing saved data or custom names", async () => {
  fetch.mockResolvedValue(json({ ...saved, source: { ...source, fundNames: { ...source.fundNames,
    parent: "JU Parent Fund", future_rising: "Future Rising Scholarship Fund", impact: "Custom Impact Fund" } } }));
  render(<BudgetCashPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Manage cash source" }));
  fireEvent.click(screen.getByRole("button", { name: "Use corrected standard names" }));
  expect(screen.getByLabelText("NXT fund name for JU Parents Fund")).toHaveValue("JU Parents Fund");
  expect(screen.getByLabelText("NXT fund name for Future. Rising. Scholarship Fund")).toHaveValue("Future. Rising. Scholarship Fund");
  expect(screen.getByLabelText("NXT fund name for Future. Made. Impact Fund")).toHaveValue("Custom Impact Fund");
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Manage cash source" }));
  expect(screen.getByRole("button", { name: "Refresh cash totals" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Continue editing cash source" }));
  expect(screen.getByLabelText("NXT fund name for JU Parents Fund")).toHaveValue("JU Parents Fund");
});

it("keeps all named funds available for setup even when their balances are zero", async () => {
  render(<BudgetCashPanel />); await screen.findAllByText("$1,000.00");
  expect(screen.queryByText(/JU Parents Fund|Future. Rising. Scholarship Fund/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Manage cash source" }));
  for (const name of Object.values(source.fundNames))
    expect(screen.getByLabelText("NXT fund name for " + name)).toHaveValue(name);
  expect(screen.queryByRole("button", { name: "Use corrected standard names" })).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps draft name corrections after a refresh failure and never relabels old amounts as newly saved", async () => {
  render(<BudgetCashPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Manage cash source" }));
  fireEvent.change(screen.getByLabelText("NXT fund name for JU Parents Fund"), { target: { value: "Named Scholarship" } });
  expect(screen.getByText("Matches 1 saved fund: Named Scholarship (ID 102).")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ error: "NXT unavailable; previous totals are unchanged." }, false, 503));
  fireEvent.click(screen.getByRole("button", { name: "Save cash source and refresh" }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("NXT fund name for JU Parents Fund")).toHaveValue("Named Scholarship");
  expect(screen.queryByRole("row", { name: /JU Parents Fund/ })).not.toBeInTheDocument();
  expect(screen.getByRole("row", { name: "Other Scholarships $250.00" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Save cash source and refresh" })).toBeEnabled();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("explains an unconfirmed pledge match and lets a manager accept the default without a new NXT read", async () => {
  const fiscal = getStandingsPeriods().fiscalYear;
  const config = { ...fiscal, cents: 2000000, fixedContributions: [], salaryGoal: {
    cents: 500000, includeReinvestment: true, fundGroup: "impact", fundName: source.fundNames.impact } };
  const initial = { ...saved, snapshot: { ...saved.snapshot, impactPeriod: fiscal.startsOn, receivedCents: 110000,
    groups: saved.snapshot.groups.map(group => group.key === "impact" ? { ...group, receivedCents: 10000 } : group),
    impactGifts: [{ key: "51", giftId: "51", fundId: "105", cents: 10000, type: "Pledge Payment", donor: "Fictional donor",
      pendingPledge: true, needsReview: true }] } };
  const next = { ...initial, revision: "two", snapshot: setImpactSplit(initial.snapshot, "51", null) };
  fetch.mockResolvedValueOnce(json(initial)).mockResolvedValueOnce(json(next));
  render(<BudgetCashPanel goalConfig={config} reinvestmentSnapshot={{ receivedCents: 0 }} />);
  fireEvent.click(await screen.findByRole("button", { name: /View gifts & payments/ }));
  expect(screen.getByText(/could not confirm the pledge split/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Adjust allocation" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Use automatic allocation" }));
  fireEvent.change(screen.getByLabelText(/Reason for this split/), { target: { value: "Use default" } });
  fireEvent.click(screen.getByRole("button", { name: "Restore automatic allocation" }));
  expect(await screen.findByText("Automatic")).toBeVisible();
  expect(screen.queryByText(/could not confirm the pledge split/)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ operation: "reset-impact", revision: "one", input: { key: "51", reason: "Use default" } });
});

it("previews and saves the split on a received Impact payment without refreshing NXT or editing the pledge", async () => {
  const fiscal = getStandingsPeriods().fiscalYear;
  const config = { ...fiscal, cents: 2000000, fixedContributions: [], salaryGoal: {
    cents: 500000, includeReinvestment: true, fundGroup: "impact", fundName: source.fundNames.impact } };
  const initial = { ...saved, snapshot: { ...saved.snapshot, impactPeriod: fiscal.startsOn, receivedCents: 110000,
    groups: saved.snapshot.groups.map(group => group.key === "impact" ? { ...group, receivedCents: 10000 } : group),
    impactGifts: [{ key: "51", giftId: "51", fundId: "105", cents: 10000, type: "Pledge Payment", donor: "Fictional donor" }] } };
  const next = { ...initial, revision: "two", snapshot: setImpactSplit(initial.snapshot, "51", { revenueCents: 4500, campaignCents: 4000, excludedCents: 1500, reason: "Approved split", updatedBy: "Test" }) };
  fetch.mockResolvedValueOnce(json(initial)).mockResolvedValueOnce(json(next));
  const reinvestmentSnapshot = { receivedCents: 0 };
  const preview = { config, reinvestmentSnapshot, cashSnapshot: initial.snapshot, now: new Date(),
    pledgeData: { snapshot: { period: fiscal, outstandingCents: 0, fundTotals: [] } } };
  render(<RevenuePreviewContext.Provider value={preview}><BudgetCashPanel goalConfig={config} reinvestmentSnapshot={reinvestmentSnapshot} /></RevenuePreviewContext.Provider>);
  fireEvent.click(await screen.findByRole("button", { name: /View gifts & payments/ }));
  expect(screen.getByText("Fictional donor")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Adjust allocation" }));
  expect(screen.getByRole("button", { name: "Refresh cash totals" })).toBeDisabled();
  const field = screen.getByLabelText("Campaign amount ($)");
  fireEvent.change(field, { target: { value: "110" } });
  expect(screen.getByRole("button", { name: "Save allocation" })).toBeDisabled();
  fireEvent.change(field, { target: { value: "40" } });
  expect(screen.getByText("$60.00 left to allocate.")).toBeVisible();
  fireEvent.change(screen.getByLabelText("P&L amount ($)"), { target: { value: "45" } });
  fireEvent.change(screen.getByLabelText("Excluded amount ($)"), { target: { value: "15" } });
  expect(screen.getByText("Before you save")).toBeVisible();
  expect(screen.getByText("All funds allocated.")).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText(/Reason for this split/), { target: { value: "Approved split" } });
  fireEvent.click(screen.getByRole("button", { name: "Save allocation" }));
  expect(await screen.findByText(/Impact Fund allocation saved/)).toBeVisible();
  expect(screen.getByText(/Cash toward the P&L goal:/)).toHaveTextContent("$1,045.00");
  expect(screen.getByText(/Impact Fund cash excluded from both goals/)).toHaveTextContent("$15.00");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ operation: "allocate-impact", revision: "one",
    input: { key: "51", reason: "Approved split", revenueAmount: "45", campaignAmount: "40", excludedAmount: "15" } });
});
