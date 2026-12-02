import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import FundingSummary from "./FundingSummary";
let fetch;
const base = () => ({ opportunityId: "1", source: "saved_app_records", fundedAmount: 250, fundedDate: "2026-12-02",
  confirmation: { state: "confirmed", confirmedAt: "2026-12-03T01:00:00Z" }, pendingFunding: null,
  gifts: [{ id: "555", date: "2026-12-02", amount: 500, appliedAmount: 250, type: "Pledge payment", fund: "Scholarship", selectedForFunding: true }] });
const row = { id: "1", savedAt: "2026-12-02T20:00:00Z", pendingChange: false };
beforeEach(() => { fetch = vi.fn(async () => Response.json({ summary: base() })); vi.stubGlobal("fetch", fetch); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("shows gift amount separately from applied amount, with a dated saved confirmation", async () => {
  render(<FundingSummary row={row} />);
  expect(await screen.findByText("Funding confirmed in NXT")).toBeInTheDocument();
  expect(screen.getByText(/Dec 2, 2026, 8:00 PM EST/)).toBeInTheDocument();
  expect(screen.getByText("Gift 555 / Selected when funding")).toBeInTheDocument();
  const gift = within(screen.getByRole("listitem"));
  expect(gift.getByText("$500.00")).toBeInTheDocument(); expect(gift.getByText("$250.00")).toBeInTheDocument();
  expect(screen.getByText(/links inside NXT have not been verified/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reload summary" }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls.every(([url, options]) => url.endsWith("/funding-summary") && !options.method && !options.body && options.cache === "no-store")).toBe(true);
});
it("keeps pending intent separate and explains recovery without offering another funding submission", async () => {
  fetch.mockResolvedValueOnce(Response.json({ summary: { ...base(), gifts: [], confirmation: { state: "pending", confirmedAt: null },
    pendingFunding: { amount: 250, date: "2026-12-02", gift: base().gifts[0] } } }));
  render(<FundingSummary row={{ ...row, pendingChange: true }} />);
  expect(await screen.findByText("Awaiting NXT confirmation")).toBeInTheDocument();
  expect(screen.getByText(/Do not fund it again/)).toBeInTheDocument();
  expect(screen.getByText(/not yet a completed funding update/)).toBeInTheDocument();
  expect(screen.queryByText("Funding confirmed in NXT")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /funded/i })).not.toBeInTheDocument();
});
it("uses neutral language for historical records and no app gift links", async () => {
  fetch.mockResolvedValueOnce(Response.json({ summary: { ...base(), gifts: [], confirmation: { state: "unverified", confirmedAt: null } } }));
  render(<FundingSummary row={row} />);
  expect(await screen.findByText("Funding recorded; confirmation history unavailable")).toBeInTheDocument();
  expect(screen.getByText(/That does not mean the update failed/)).toBeInTheDocument();
  expect(screen.getByText(/does not mean there is no gift in NXT/)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
it("does not reveal conflicting amounts or invent a missing applied amount", async () => {
  fetch.mockResolvedValueOnce(Response.json({ summary: { ...base(), gifts: [{ id: "555", needsReview: true }, { id: "556", amount: 100, appliedAmount: null }] } }));
  render(<FundingSummary row={row} />);
  expect(await screen.findByText(/Saved copies of this gift link differ/)).toBeInTheDocument();
  const missing = within(screen.getAllByRole("listitem")[1]);
  expect(missing.getByText("$100.00")).toBeInTheDocument(); expect(missing.getAllByText("Not recorded")).toHaveLength(2);
});
it("clears a previously visible confirmation on an access error and supports a saved-data retry", async () => {
  const view = render(<FundingSummary row={row} />); await screen.findByText("Funding confirmed in NXT");
  fetch.mockResolvedValueOnce(Response.json({ error: "You no longer have report access." }, { status: 403 }));
  view.rerender(<FundingSummary row={row} reloadKey={1} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("no longer have report access");
  expect(screen.queryByText("Funding confirmed in NXT")).not.toBeInTheDocument(); expect(screen.queryByText(/Gift 555/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reload summary" })); await screen.findByText("Funding confirmed in NXT");
});
it("rejects a mismatched opportunity response and ignores an aborted older response", async () => {
  let resolve;
  fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const view = render(<FundingSummary row={row} />);
  fetch.mockResolvedValueOnce(Response.json({ summary: { ...base(), opportunityId: "wrong" } }));
  view.rerender(<FundingSummary row={{ ...row, id: "2" }} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("incomplete");
  resolve(Response.json({ summary: base() }));
  await waitFor(() => expect(screen.queryByText("Funding confirmed in NXT")).not.toBeInTheDocument());
});
