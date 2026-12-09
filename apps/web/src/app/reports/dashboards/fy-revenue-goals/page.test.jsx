import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/app/reports/SharedReportHeader", () => ({ default: ({ title, action }) => <header><h1>{title}</h1>{action}</header> }));
vi.mock("./BudgetCashPanel", () => ({ default: () => <section aria-label="Independent budget cash panel" /> }));
vi.mock("./BudgetPledgePanel", () => ({ default: () => <section aria-label="Independent pledge panel" /> }));
vi.mock("./OpportunityInstallmentsPanel", () => ({ default: () => <section aria-label="Independent expected opportunities panel" /> }));
vi.mock("./UnrestrictedGoalSummary", () => ({ default: () => <section aria-label="Unrestricted revenue goal" /> }));
import Page from "./page";
import { contingencyFixture } from "../../../../../test/fixtures/contingency.mjs";
const source = { queryId: "31074", queryName: "Eligible gifts", columns: { giftId: "System Record ID", amount: "Gift Amount" }, projection: "remaining", confirmed: true };
const savings = { revision: null, entries: [], totals: { operating: { realizedCents: 0, expectedCents: 0, totalCents: 0 }, salary: { realizedCents: 0, expectedCents: 0, totalCents: 0 } },
  period: { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" }, activeFiscalYear: true, history: [], historyCount: 0 };
const saved = { revision: "one", title: "FY Revenue Goals", canManage: true, source, savings, contingency: contingencyFixture([]),
  snapshot: { receivedCents: 100000, projectedCents: 90000, giftCount: 12, rawRows: 13, duplicateRows: 1, refreshedAt: "2026-10-19T12:00:00Z" } };
const json = (data, ok = true) => ({ ok, json: async () => data });
const show = label => fireEvent.click(screen.getByRole("navigation", { name: "FY Revenue Goals views" }).querySelector(`a[href="#revenue-${label}"]`));
beforeEach(() => { window.history.replaceState(null, "", "/"); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(saved))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("opens saved totals without querying NXT and labels the formula", async () => {
  render(<Page />);
  await screen.findByRole("navigation");
  expect(screen.getByRole("link", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
  expect(screen.getByText("$1,000.00")).not.toBeVisible();
  show("funding");
  expect(await screen.findByText("$1,000.00")).toBeVisible(); expect(screen.getByText("$900.00")).toBeVisible();
  expect(screen.getByRole("region", { name: "Independent budget cash panel" })).toBeInTheDocument();
  expect(screen.getByText("Eligible gifts received minus 10% (90% remaining).")).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1); expect(fetch.mock.calls[0][1].method).toBeUndefined();
  expect(screen.queryByRole("button", { name: "Load query fields" })).not.toBeInTheDocument();
});
it("uses a single explicit refresh with saved settings and preserves totals on failure", async () => {
  render(<Page />); await screen.findByText("$900.00"); show("funding");
  fetch.mockResolvedValueOnce(json({ error: "Query unavailable; previous totals are unchanged." }, false));
  fireEvent.click(screen.getByRole("button", { name: "Refresh re-investment totals" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("previous totals");
  expect(screen.getByText("$900.00")).toBeVisible();
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ operation: "refresh", revision: "one", input: source });
});
it("keeps unknown totals distinct from zero, loads mappings, and saves only on confirmation", async () => {
  fetch.mockResolvedValueOnce(json({ revision: null, source: null, snapshot: null, canManage: true, savings, contingency: contingencyFixture([]) }));
  render(<Page />); await screen.findByRole("navigation"); show("funding"); await screen.findByRole("button", { name: "Load query fields" });
  expect(screen.getAllByText("Not refreshed")).toHaveLength(2);
  expect(screen.getByLabelText("Projected re-investment calculation")).toHaveValue("set_aside");
  expect(screen.getByRole("button", { name: "Save source and refresh totals" })).toBeDisabled();
  fetch.mockResolvedValueOnce(json({ fields: ["System Record ID", "Gift Amount"], queryName: source.queryName, suggested: source.columns }));
  fireEvent.click(screen.getByRole("button", { name: "Load query fields" }));
  await waitFor(() => expect(screen.getByLabelText("Gift system record ID")).toHaveValue("System Record ID"));
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ ...saved, source: { ...source, projection: "set_aside" }, snapshot: { ...saved.snapshot, projectedCents: 10000 } }));
  fireEvent.click(screen.getByRole("button", { name: "Save source and refresh totals" }));
  expect(await screen.findByText("$100.00")).toBeVisible();
  expect(JSON.parse(fetch.mock.calls[2][1].body).input).toMatchObject({ ...source, projection: "set_aside" });
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});
it("hides configuration and refresh from shared viewers", async () => {
  fetch.mockResolvedValue(json({ ...saved, canManage: false }));
  render(<Page />); await screen.findByText("$900.00");
  show("funding");
  expect(screen.queryByRole("link", { name: "Manage Entries", exact: true })).not.toBeInTheDocument();
  expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "Download PDF" }), screen.getByRole("button", { name: "Download Excel" }), screen.getByRole("button", { name: "Reload saved totals" })]);
});
it("removes saved figures if access is revoked", async () => {
  render(<Page />); await screen.findByText("$900.00"); show("funding");
  fetch.mockResolvedValueOnce({ ...json({ error: "No longer shared." }, false), status: 403 });
  fireEvent.click(screen.getByRole("button", { name: "Refresh re-investment totals" }));
  await screen.findByRole("alert"); expect(screen.queryByText("$900.00")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Manage source" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Download PDF" })).not.toBeInTheDocument();
});
it("retains a setup draft and recovers the latest revision after a conflict", async () => {
  render(<Page />); await screen.findByText("$900.00");
  fireEvent.click(screen.getByRole("button", { name: "Manage source" }));
  fetch.mockResolvedValueOnce(json({ fields: ["System Record ID", "Gift Amount"], queryName: source.queryName, suggested: source.columns }));
  fireEvent.click(screen.getByRole("button", { name: "Load query fields" }));
  await waitFor(() => expect(screen.getByLabelText("Gift system record ID")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Projected re-investment calculation"), { target: { value: "set_aside" } });
  expect(screen.getByRole("button", { name: "Refresh re-investment totals" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ error: "Another refresh finished first. Reload saved totals." }, false));
  fireEvent.click(screen.getByRole("button", { name: "Save source and refresh totals" }));
  await screen.findByRole("alert");
  fetch.mockResolvedValueOnce(json({ ...saved, revision: "newer" }));
  fireEvent.click(screen.getByRole("button", { name: "Reload saved totals" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(screen.getByLabelText("Projected re-investment calculation")).toHaveValue("set_aside");
});

it("honors section links, navigation history, and focuses the revealed heading without reads", async () => {
  window.history.replaceState(null, "", "/#reinvestment-totals");
  render(<Page />); await screen.findByRole("navigation");
  expect(screen.getByRole("region", { name: "Gift re-investment totals" })).toBeVisible();
  await waitFor(() => expect(document.activeElement).toBe(document.getElementById("reinvestment-totals")));
  show("manage");
  expect(screen.getByRole("button", { name: "Add savings" })).toBeVisible();
  show("overview");
  expect(screen.queryByRole("button", { name: "Add savings" })).not.toBeInTheDocument();
  window.history.replaceState(null, "", "/#revenue-manage");
  fireEvent(window, new HashChangeEvent("hashchange"));
  expect(screen.getByRole("button", { name: "Add savings" })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("routes a viewer's management deep link to readable details without edit controls", async () => {
  window.history.replaceState(null, "", "/#revenue-manage");
  fetch.mockResolvedValue(json({ ...saved, canManage: false }));
  render(<Page />); await screen.findByRole("navigation");
  expect(screen.getByText("$900.00")).toBeVisible();
  expect(screen.getByRole("link", { name: "Funding Details", exact: true })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("link", { name: "Manage Entries", exact: true })).not.toBeInTheDocument();
  expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "Download PDF" }), screen.getByRole("button", { name: "Download Excel" }), screen.getByRole("button", { name: "Reload saved totals" })]);
});

it("keeps a source mapping draft and recovery link when navigating away", async () => {
  render(<Page />); await screen.findByRole("navigation");
  fireEvent.click(screen.getByRole("button", { name: "Manage source" }));
  fireEvent.change(screen.getByLabelText("Projected re-investment calculation"), { target: { value: "set_aside" } });
  show("overview");
  expect(screen.getByRole("button", { name: "Refresh all dashboard sources" })).toBeDisabled();
  fireEvent.click(screen.getByRole("link", { name: "Return to Funding Details" }));
  expect(screen.getByLabelText("Projected re-investment calculation")).toHaveValue("set_aside");
  expect(fetch).toHaveBeenCalledTimes(1);
});
