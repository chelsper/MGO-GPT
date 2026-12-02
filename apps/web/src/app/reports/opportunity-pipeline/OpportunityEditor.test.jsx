import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import OpportunityEditor from "./OpportunityEditor";
const fields = { name: "Scholarship", status: "Cultivation", purpose: "Campaign", ask_amount: 1000, expected_date: "2027-01-01", ask_date: null, funded_amount: null, funded_date: null, inactive: false };
const context = { state: "ready", fields, version: "a".repeat(64), copyCount: 2 };
let fetch;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  fetch = vi.fn().mockImplementation(async () => Response.json(context)); vi.stubGlobal("fetch", fetch);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const props = () => ({ row: { id: "1", title: "Scholarship", constituentName: "Demo Donor" }, operation: "edit", onClose: vi.fn(), onSaved: vi.fn() });

it("offers a focused funding form with explicit amount, date and confirmation", async () => {
  const callbacks = props(); render(<OpportunityEditor {...callbacks} operation="fund" />);
  const amount = await screen.findByLabelText("Funded amount"); expect(amount).toHaveValue(null);
  expect(screen.queryByLabelText("Opportunity title")).not.toBeInTheDocument();
  const save = screen.getByRole("button", { name: "Mark funded in NXT and app" }); expect(save).toBeDisabled();
  fireEvent.change(amount, { target: { value: "500" } });
  fireEvent.change(screen.getByLabelText("Funded date"), { target: { value: "2026-12-02" } });
  fireEvent.click(screen.getByRole("checkbox")); fetch.mockResolvedValueOnce(Response.json({ state: "complete" }));
  fireEvent.click(save); await waitFor(() => expect(callbacks.onClose).toHaveBeenCalled());
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ operation: "edit", confirmFunding: true, fields: { status: "Funded", funded_amount: "500", funded_date: "2026-12-02" } });
});

it("lets a user choose an existing gift and use a partial funded amount", async () => {
  const callbacks = props(); render(<OpportunityEditor {...callbacks} operation="fund" />);
  await screen.findByLabelText("Funded amount");
  const gift = { id: "555", amount: 500, date: "2026-12-02", type: "PledgePayment", fund: "Scholarship", version: "b".repeat(64) };
  fetch.mockResolvedValueOnce(Response.json({ gifts: [gift], hasMore: true, nextOffset: 25 }));
  fireEvent.click(screen.getByRole("button", { name: "Choose a gift" }));
  const choice = await screen.findByRole("button", { name: /2026-12-02.*500.*Scholarship.*Gift 555/ });
  expect(screen.getByRole("button", { name: "Load more gifts" })).toBeInTheDocument();
  fetch.mockResolvedValueOnce(Response.json({ gift })); fireEvent.click(choice);
  await waitFor(() => expect(screen.getByLabelText("Funded amount")).toHaveValue(500));
  expect(screen.getByLabelText("Funded date")).toHaveValue("2026-12-02");
  expect(screen.getByText(/records the gift link in the app only/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Funded amount"), { target: { value: "250" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(Response.json({ state: "complete" }));
  fireEvent.click(screen.getByRole("button", { name: "Mark funded in NXT and app" }));
  await waitFor(() => expect(callbacks.onClose).toHaveBeenCalled());
  const save = fetch.mock.calls.find(call => call[1].method === "PATCH");
  expect(JSON.parse(save[1].body)).toMatchObject({ fundingGift: { id: "555", version: gift.version }, confirmFunding: true,
    fields: { status: "Funded", funded_amount: "250", funded_date: "2026-12-02" } });
  expect(fetch.mock.calls.filter(call => call[1].method === "PATCH")).toHaveLength(1);
});

it("keeps gift read failures retryable and can find an older gift without any write", async () => {
  render(<OpportunityEditor {...props()} operation="fund" />);
  await screen.findByLabelText("Funded amount");
  fetch.mockRejectedValueOnce(new Error("Gift connection unavailable"));
  fireEvent.click(screen.getByRole("button", { name: "Choose a gift" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Gift connection unavailable");
  fireEvent.change(screen.getByLabelText("Gift system record ID"), { target: { value: "555" } });
  fetch.mockResolvedValueOnce(Response.json({ gift: { id: "555", amount: 500, date: "2026-12-02", version: "b".repeat(64) } }));
  fireEvent.click(screen.getByRole("button", { name: "Find gift" }));
  await waitFor(() => expect(screen.getByLabelText("Funded amount")).toHaveValue(500));
  fireEvent.click(screen.getByRole("button", { name: "Clear gift selection" }));
  expect(screen.getByLabelText("Funded amount")).toHaveValue(null);
  expect(screen.getByRole("button", { name: "Mark funded in NXT and app" })).toBeDisabled();
  expect(fetch.mock.calls.filter(call => call[1].method === "PATCH")).toHaveLength(0);
});

it("loads fresh fields on demand and saves only edits with the checked version", async () => {
  const callbacks = props(); render(<OpportunityEditor {...callbacks} />);
  expect(await screen.findByLabelText("Opportunity title")).toHaveValue("Scholarship");
  expect(screen.getByRole("button", { name: "Save to NXT and app" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Expected date"), { target: { value: "2028-01-01" } });
  fetch.mockResolvedValueOnce(Response.json({ state: "complete", message: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT and app" }));
  await waitFor(() => expect(callbacks.onClose).toHaveBeenCalled());
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ operation: "edit", version: context.version, fields: { expected_date: "2028-01-01" }, confirmArchive: false });
});
it("requires explicit archive confirmation", async () => {
  render(<OpportunityEditor {...props()} operation="archive" />);
  const button = await screen.findByRole("button", { name: "Archive in NXT and app" });
  expect(button).toBeDisabled(); expect(fetch).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("checkbox")); expect(button).toBeEnabled();
});
it("keeps a definitively rejected draft editable rather than asking for sync recovery", async () => {
  render(<OpportunityEditor {...props()} />);
  fireEvent.change(await screen.findByLabelText("Opportunity title"), { target: { value: "Updated" } });
  fetch.mockResolvedValueOnce(Response.json({ error: "Correct this field." }, { status: 400 }));
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT and app" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Correct this field.");
  expect(screen.getByLabelText("Opportunity title")).toHaveValue("Updated");
  expect(screen.queryByRole("button", { name: "Check sync status" })).not.toBeInTheDocument();
});
it("never offers blind resubmission after a lost response", async () => {
  const callbacks = props(); render(<OpportunityEditor {...callbacks} />);
  fireEvent.change(await screen.findByLabelText("Opportunity title"), { target: { value: "Updated" } });
  fetch.mockRejectedValueOnce(new Error("Network connection lost"));
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT and app" }));
  const check = await screen.findByRole("button", { name: "Check sync status" });
  expect(screen.queryByRole("button", { name: "Save to NXT and app" })).not.toBeInTheDocument();
  fetch.mockResolvedValueOnce(Response.json({ state: "complete", message: "Verified" }));
  fireEvent.click(check); await waitFor(() => expect(callbacks.onClose).toHaveBeenCalled());
  expect(fetch.mock.calls.map(call => call[1].method)).toEqual(["GET", "PATCH", "POST"]);
});
it("opens pending receipts directly in verification mode and does not send on opening", async () => {
  fetch.mockResolvedValueOnce(Response.json({ state: "pending", message: "Needs verification" }, { status: 202 }));
  render(<OpportunityEditor {...props()} />);
  expect(await screen.findByRole("button", { name: "Check sync status" })).toBeEnabled();
  expect(fetch).toHaveBeenCalledOnce(); expect(screen.queryByLabelText("Opportunity title")).not.toBeInTheDocument();
});
