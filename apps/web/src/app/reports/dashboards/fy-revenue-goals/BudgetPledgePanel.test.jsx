import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BudgetPledgePanel from "./BudgetPledgePanel";
import { suggestPledgeColumns } from "@/utils/fyBudgetPledges";
import { createPledgePlan, plannedInstallment } from "@/utils/pledgePlanning";
const API = "/api/reports/fy-revenue-goals/budget-pledges";
const fields = ["System Record ID", "Name", "Installment Amount Due", "Installment Date Due", "Fund Description"];
const source = { queryId: "31076", queryName: "FY27 Budget Relieving Payments Due - JUMGOGPT", columns: suggestPledgeColumns(fields), confirmed: true };
const snapshot = { outstandingCents: 45000, installmentCount: 2, pledgeCount: 2, checkedPledges: 3, settledCount: 1, duplicateRows: 2, outsidePeriodRows: 1,
  refreshedAt: "2026-10-19T12:00:00Z", period: { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" } };
const rows = [{ key: "1:11", giftId: "1", name: "Fictional Donor", fundName: "Fictional Scholarship", dueDate: "2026-12-01", outstandingCents: 40000, scheduledCents: 50000 },
  { key: "2:22", giftId: "2", name: "Example Foundation", fundName: "Fictional Impact Fund", dueDate: "2027-01-01", outstandingCents: 5000, scheduledCents: 5000 }];
const saved = { revision: "one", source, snapshot, canManage: true, job: null, rows, page: 1, pages: 2, matchedCount: 51 };
const empty = { revision: null, source: null, snapshot: null, canManage: true, job: null, rows: [], page: 1, pages: 1, matchedCount: 0 };
const job = { status: "running", completed: 0, total: 4, source, error: null, resumeAfter: null };
const json = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
const scenarioInputs = { conservative: { amount: "100", salaryAmount: "25" }, expected: { amount: "200", salaryAmount: "100" }, highEnd: { amount: "400", salaryAmount: "50" } };
const fillPlan = () => {
  for (const [label, key] of [["Conservative", "conservative"], ["Expected", "expected"], ["High-end", "highEnd"]]) {
    fireEvent.change(screen.getByLabelText(`${label} amount counted`), { target: { value: scenarioInputs[key].amount } });
    fireEvent.change(screen.getByLabelText(`${label} campaign support`), { target: { value: scenarioInputs[key].salaryAmount } });
  }
  fireEvent.change(screen.getByLabelText("Reason for this plan"), { target: { value: "Reviewed eligible portions" } });
};
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-10-19T15:00:00Z")); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(saved))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it("saves all scenario amounts in one request, displays splits and does not call NXT", async () => {
  const onDataChange = vi.fn(), editing = vi.fn(); render(<BudgetPledgePanel onDataChange={onDataChange} onEntryEditingChange={editing} />);
  await screen.findByText("$450.00"); fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fireEvent.click(screen.getByRole("button", { name: "Plan pledge payment: Fictional Donor" }));
  expect(screen.getByRole("button", { name: "Save pledge plan" })).toBeDisabled();
  expect(screen.getByLabelText("Expected campaign support")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Refresh pledge installments" })).toBeDisabled();
  expect(editing).toHaveBeenLastCalledWith(true);
  fillPlan(); expect(screen.getByLabelText("Conservative overall revenue")).toHaveTextContent("$75.00");
  expect(screen.getByLabelText("Expected overall revenue")).toHaveTextContent("$100.00");
  expect(screen.getByLabelText("High-end overall revenue")).toHaveTextContent("$350.00");
  const planned = plannedInstallment(rows[0], { ...createPledgePlan(rows[0], scenarioInputs), reason: "Reviewed eligible portions", updatedAt: snapshot.refreshedAt, updatedBy: "Fictional Admin" });
  const response = { ...saved, revision: "two", rows: [planned, rows[1]], snapshot: { ...snapshot, countableCents: 25000, planCount: 1 } };
  fetch.mockResolvedValueOnce(json(response)); fireEvent.click(screen.getByRole("button", { name: "Save pledge plan" }));
  await screen.findByText(/Both goals now use your pledge amounts/);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ operation: "plan", revision: "one", input: { key: "1:11", scenarios: scenarioInputs, reason: "Reviewed eligible portions" } });
  expect(screen.queryByRole("form", { name: "Pledge payment plan" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Adjust Fictional Donor" })).not.toBeInTheDocument();
  expect(onDataChange).toHaveBeenLastCalledWith(response); expect(fetch).toHaveBeenCalledTimes(2);
});
it("blocks excessive or inverted plans, keeps failed drafts, and cancels without writing", async () => {
  render(<BudgetPledgePanel />); await screen.findByText("$450.00"); fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fireEvent.click(screen.getByRole("button", { name: "Plan pledge payment: Fictional Donor" })); fillPlan();
  fireEvent.change(screen.getByLabelText("High-end amount counted"), { target: { value: "401" } });
  expect(screen.getByRole("button", { name: "Save pledge plan" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("High-end amount counted"), { target: { value: "199" } });
  expect(screen.getByRole("button", { name: "Save pledge plan" })).toBeDisabled();
  fillPlan(); fetch.mockResolvedValueOnce(json({ error: "Saved amounts changed. Reload saved installments." }, 409));
  fireEvent.click(screen.getByRole("button", { name: "Save pledge plan" })); await screen.findByRole("alert");
  expect(screen.getByLabelText("Expected amount counted")).toHaveValue("200");
  fireEvent.click(screen.getByRole("button", { name: "Cancel plan" })); expect(fetch).toHaveBeenCalledTimes(2);
});
it("blocks stale plans after a new saved revision arrives and hides controls from viewers", async () => {
  const { rerender } = render(<BudgetPledgePanel />); await screen.findByText("$450.00"); fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fireEvent.click(screen.getByRole("button", { name: "Plan pledge payment: Fictional Donor" })); fillPlan();
  rerender(<BudgetPledgePanel refreshResult={{ ...saved, revision: "changed" }} />);
  expect(screen.getByRole("button", { name: "Save pledge plan" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel plan" }));
  rerender(<BudgetPledgePanel refreshResult={{ ...saved, canManage: false }} />);
  expect(screen.queryByRole("button", { name: /Plan pledge payment:/ })).not.toBeInTheDocument(); expect(fetch).toHaveBeenCalledTimes(1);
});
it("loads saved totals and the donor list without automatically calling NXT", async () => {
  const onDataChange = vi.fn(); render(<BudgetPledgePanel onDataChange={onDataChange} />);
  await screen.findByText("$450.00");
  fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  expect(screen.getByText("Fictional Donor")).toBeVisible(); expect(screen.getByText("Fictional Scholarship")).toBeVisible();
  expect(screen.getAllByText("$400.00")).toHaveLength(2); expect(screen.getByText("Dec 1, 2026")).toBeVisible();
  expect(screen.getByText("Scheduled: $500.00")).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1); expect(fetch.mock.calls[0][1].method).toBeUndefined();
  await waitFor(() => expect(onDataChange).toHaveBeenLastCalledWith(saved));
});
it("loads and suggests all five fields on Connect, then saves only after confirmation", async () => {
  fetch.mockResolvedValueOnce(json(empty)); render(<BudgetPledgePanel />);
  await screen.findByRole("button", { name: "Connect pledge query" });
  fetch.mockResolvedValueOnce(json({ queryName: source.queryName, fields, suggested: source.columns }));
  fireEvent.click(screen.getByRole("button", { name: "Connect pledge query" }));
  await waitFor(() => expect(screen.getByLabelText("Scheduled installment amount")).toHaveValue("Installment Amount Due"));
  expect(screen.getByRole("button", { name: "Save and refresh pledge installments" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox")); fetch.mockResolvedValueOnce(json(saved));
  fireEvent.click(screen.getByRole("button", { name: "Save and refresh pledge installments" }));
  await screen.findByText("$450.00");
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ operation: "refresh", revision: null, input: source });
});
it("continues small batches automatically after an explicit refresh", async () => {
  render(<BudgetPledgePanel />); await screen.findByText("$450.00");
  fetch.mockResolvedValueOnce(json({ ...saved, revision: "two", job })).mockResolvedValueOnce(json({ ...saved, revision: "three", job: { ...job, completed: 3 } })).mockResolvedValueOnce(json({ ...saved, revision: "four", snapshot: { ...snapshot, outstandingCents: 60000 } }));
  fireEvent.click(screen.getByRole("button", { name: "Refresh pledge installments" }));
  await screen.findByText("$600.00", {}, { timeout: 3000 });
  expect(fetch.mock.calls.slice(1).map(([, options]) => JSON.parse(options.body).operation)).toEqual(["refresh", "continue", "continue"]);
  expect(fetch.mock.calls.slice(1).map(([, options]) => JSON.parse(options.body).revision)).toEqual(["one", "two", "three"]);
});
it("does not resume a saved job merely by viewing the dashboard", async () => {
  fetch.mockResolvedValue(json({ ...saved, job })); render(<BudgetPledgePanel />);
  await screen.findByRole("button", { name: "Resume balance checks" });
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("preserves a user's pause even if an in-flight read subsequently finishes", async () => {
  fetch.mockResolvedValueOnce(json({ ...saved, job })); render(<BudgetPledgePanel />);
  await screen.findByRole("button", { name: "Resume balance checks" });
  let finish; fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(screen.getByRole("button", { name: "Resume balance checks" }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Pause balance checks" }));
  await act(async () => finish(json({ ...saved, revision: "two", job: { ...job, completed: 3 } })));
  expect(screen.getByRole("button", { name: "Resume balance checks" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Pause balance checks" })).not.toBeInTheDocument();
});
it("does not loop after a failed check, and retains the last successful totals", async () => {
  render(<BudgetPledgePanel />); await screen.findByText("$450.00");
  fetch.mockResolvedValueOnce(json({ error: "NXT unavailable; previous totals are unchanged." }, 503));
  fireEvent.click(screen.getByRole("button", { name: "Refresh pledge installments" }));
  await screen.findByRole("alert"); expect(screen.getByText("$450.00")).toBeVisible(); expect(fetch).toHaveBeenCalledTimes(2);
});
it("shows blocking guidance without offering an unsafe continuation", async () => {
  fetch.mockResolvedValue(json({ ...saved, job: { ...job, status: "blocked", error: "Pledge 1 has multiple funds." } }));
  render(<BudgetPledgePanel />); await screen.findByText("Pledge 1 has multiple funds.");
  expect(screen.queryByRole("button", { name: "Resume balance checks" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Start a new pledge refresh" })).toBeEnabled();
});
it("pages and searches without refreshing NXT or changing the overall total", async () => {
  render(<BudgetPledgePanel />); await screen.findByText("$450.00");
  fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fetch.mockResolvedValueOnce(json({ ...saved, page: 2, rows: [rows[1]] }));
  fireEvent.click(screen.getByRole("button", { name: "Next installments" }));
  await screen.findByText("Page 2 of 2"); expect(fetch.mock.calls[1][0]).toBe(`${API}?page=2&search=`);
  fireEvent.change(screen.getByLabelText("Find a donor, fund, or pledge ID"), { target: { value: "Example" } });
  fetch.mockResolvedValueOnce(json({ ...saved, page: 1, pages: 1, rows: [rows[1]], matchedCount: 1 }));
  fireEvent.click(screen.getByRole("button", { name: "Search installments" }));
  await screen.findByText("1 installments match your search. Searching does not change the dashboard totals.");
  expect(fetch.mock.calls[2][0]).toBe(`${API}?page=1&search=Example`); expect(screen.getByText("$450.00")).toBeVisible();
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("hides manager controls from viewers and removes donor data on lost access", async () => {
  fetch.mockResolvedValueOnce(json({ ...saved, canManage: false })); render(<BudgetPledgePanel />); await screen.findByText("$450.00");
  expect(screen.queryByRole("button", { name: "Refresh pledge installments" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Manage pledge source" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fetch.mockResolvedValueOnce(json({ error: "Please sign in." }, 401));
  fireEvent.click(screen.getByRole("button", { name: "Next installments" }));
  await screen.findByRole("alert"); expect(screen.queryByText("Fictional Donor")).not.toBeInTheDocument(); expect(screen.queryByText("$450.00")).not.toBeInTheDocument();
});
it("labels a prior-year snapshot rather than presenting it as current", async () => {
  vi.setSystemTime(new Date("2027-07-01T12:00:00Z")); render(<BudgetPledgePanel />);
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("belong to FY27, not FY28"));
});
it("places a counted column beside the balance and saves an adjustment without refreshing NXT", async () => {
  const onDataChange = vi.fn(); render(<BudgetPledgePanel onDataChange={onDataChange} />); await screen.findByText("$450.00");
  fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  expect(screen.getAllByRole("columnheader").map(item => item.textContent)).toEqual(["Donor", "Fund description", "Due date", "Amount still due", "Count toward goal"]);
  fireEvent.click(screen.getByRole("button", { name: "Adjust Fictional Donor" }));
  expect(screen.getByRole("button", { name: "Save counted amount" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Amount counted toward goal"), { target: { value: "200" } });
  fireEvent.change(screen.getByLabelText("Reason for this adjustment"), { target: { value: "Half eligible" } });
  const updated = { ...saved, snapshot: { ...snapshot, countableCents: 25000 }, rows: [{ ...rows[0], countableCents: 20000 }, rows[1]] };
  fetch.mockResolvedValueOnce(json(updated)); fireEvent.click(screen.getByRole("button", { name: "Save counted amount" }));
  await screen.findByText(/Saved. Pledged totals/);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ operation: "adjust", revision: "one", input: { key: "1:11", amount: "200", reason: "Half eligible" } });
  expect(screen.getByText("$450.00")).toBeVisible(); expect(screen.getByText("$200.00")).toBeVisible(); expect(onDataChange).toHaveBeenLastCalledWith(updated);
});
it("offers a full-balance reset with a reason and leaves the draft intact on conflict", async () => {
  fetch.mockResolvedValueOnce(json({ ...saved, rows: [{ ...rows[0], countableCents: 20000, adjustment: { reason: "Half eligible", updatedAt: "2026-10-19T12:00:00Z", updatedBy: "Admin" } }] }));
  render(<BudgetPledgePanel />); await screen.findByText("$450.00"); fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fireEvent.click(screen.getByRole("button", { name: "Adjust Fictional Donor" }));
  fireEvent.click(screen.getByRole("button", { name: "Preview full unpaid balance" }));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Save full unpaid balance" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Reason for this adjustment"), { target: { value: "Full balance qualifies" } });
  fetch.mockResolvedValueOnce(json({ error: "Pledge data changed." }, 409)); fireEvent.click(screen.getByRole("button", { name: "Save full unpaid balance" }));
  await screen.findByRole("alert"); expect(screen.getByLabelText("Reason for this adjustment")).toHaveValue("Full balance qualifies");
  expect(JSON.parse(fetch.mock.calls[1][1].body).operation).toBe("reset-adjustment");
});
it("previews the remainder, validates the split, protects drafts and saves only in the app", async () => {
  const blocked = vi.fn(), changed = vi.fn();
  render(<BudgetPledgePanel goalConfig={{ salaryGoal: {} }} onEntryEditingChange={blocked} onDataChange={changed} />);
  await screen.findByText("$450.00"); fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fireEvent.click(screen.getByRole("button", { name: "Split between goals: Fictional Donor" }));
  expect(blocked).toHaveBeenLastCalledWith(true);
  expect(screen.getByRole("button", { name: "Refresh pledge installments" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Amount for campaign funding goal"), { target: { value: "401" } });
  fireEvent.change(screen.getByLabelText("Reason for this split"), { target: { value: "Approved campaign funding portion" } });
  expect(screen.getByRole("button", { name: "Save goal split" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Amount for campaign funding goal"), { target: { value: "100" } });
  expect(screen.getByLabelText("Amount for unrestricted revenue goal")).toHaveTextContent("$300.00");
  fetch.mockResolvedValueOnce(json({ error: "Pledge data changed." }, 409));
  fireEvent.click(screen.getByRole("button", { name: "Save goal split" }));
  await screen.findByRole("alert"); expect(screen.getByLabelText("Amount for campaign funding goal")).toHaveValue("100");
  fetch.mockResolvedValueOnce(json({ ...saved, revision: "two" }));
  fireEvent.click(screen.getByRole("button", { name: "Save goal split" }));
  await screen.findByText(/Both goals and projections now use/);
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ operation: "allocate", revision: "one", input: { key: "1:11", salaryAmount: "100", reason: "Approved campaign funding portion" } });
  expect(screen.queryByRole("form", { name: "Pledge goal allocation" })).toBeNull();
  expect(blocked).toHaveBeenLastCalledWith(false); expect(changed).toHaveBeenLastCalledWith({ ...saved, revision: "two" });
});
it("can restore automatic allocation with a reason, and hides split controls from viewers", async () => {
  fetch.mockResolvedValueOnce(json({ ...saved, rows: [{ ...rows[0], countableCents: 40000, salaryAllocationCents: 10000,
    revenueAllocationCents: 30000, allocation: { reason: "Original split", updatedBy: "Admin", updatedAt: "2026-10-19" } }] }));
  const view = render(<BudgetPledgePanel goalConfig={{ salaryGoal: {} }} />);
  await screen.findByText("$450.00"); fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fireEvent.click(screen.getByRole("button", { name: "Split between goals: Fictional Donor" }));
  fireEvent.click(screen.getByRole("button", { name: "Preview automatic allocation" }));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Save automatic allocation" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Reason for this split"), { target: { value: "Use default policy" } });
  fireEvent.click(screen.getByRole("button", { name: "Save automatic allocation" }));
  await screen.findByText(/Both goals and projections now use/);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ operation: "reset-allocation", input: { key: "1:11", reason: "Use default policy" } });
  view.unmount(); fetch.mockResolvedValue(json({ ...saved, canManage: false }));
  render(<BudgetPledgePanel goalConfig={{ salaryGoal: {} }} />); await screen.findByText("$450.00");
  fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  expect(screen.queryByRole("button", { name: /Split between goals/ })).toBeNull();
});
