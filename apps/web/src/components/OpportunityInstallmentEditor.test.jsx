import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Editor from "./OpportunityInstallmentEditor";
const forecast = { revision: null, period: { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" }, activeFiscalYear: true,
  editor: { opportunityId: "1", version: "v1", title: "Fictional Scholarship", constituentName: "Demo Donor", issue: "", entry: null } };
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json({ forecast })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("saves the optional amount and explicit FY inclusion only to the app endpoint", async () => {
  const onSaved = vi.fn(), onClose = vi.fn(); render(<Editor opportunityId="1" onSaved={onSaved} onClose={onClose} />);
  fireEvent.change(await screen.findByLabelText(/Annual installment amount/), { target: { value: "100.25" } });
  fireEvent.click(screen.getByLabelText(/Include in FY27/));
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Unpaid annual portion" } });
  const save = screen.getByRole("button", { name: "Save app-only installment" }); expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/eligible for the selected goals/)); fireEvent.click(save);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls.every(([url]) => url.startsWith("/api/reports/fy-revenue-goals/opportunity-installments"))).toBe(true);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ operation: "save", revision: null, input: { amount: "100.25", include: true, confirmed: true, opportunityVersion: "v1" } });
  expect(onSaved).toHaveBeenCalledOnce();
});
it("requires a saved-only reload after a lost response instead of blindly repeating a write", async () => {
  render(<Editor opportunityId="1" onClose={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(/Reason/), { target: { value: "Optional plan" } });
  fetch.mockRejectedValueOnce(new Error("Connection lost")); fireEvent.click(screen.getByRole("button", { name: "Save app-only installment" }));
  const reload = await screen.findByRole("button", { name: "Reload saved details" });
  expect(screen.getByRole("button", { name: "Save app-only installment" })).toBeDisabled(); fireEvent.click(reload);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(fetch.mock.calls.map(([, options]) => options.method || "GET")).toEqual(["GET", "POST", "GET"]);
});
it("keeps an overlap excluded while allowing removal from the projection", async () => {
  fetch.mockResolvedValueOnce(Response.json({ forecast: { ...forecast, editor: { ...forecast.editor, issue: "Linked pledge already counted", entry: { cents: 10000, include: true } } } }));
  render(<Editor opportunityId="1" onClose={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(/Reason/), { target: { value: "Now in pledge source" } });
  fireEvent.click(screen.getByLabelText(/eligible for the selected goals/));
  expect(screen.getByRole("button", { name: "Save app-only installment" })).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Include in FY27/)); expect(screen.getByRole("button", { name: "Save app-only installment" })).toBeEnabled();
});
it("releases modal focus while another dashboard view is active and keeps the draft", async () => {
  const onClose = vi.fn();
  const { rerender } = render(<Editor opportunityId="1" onClose={onClose} />);
  fireEvent.change(await screen.findByLabelText(/Annual installment amount/), { target: { value: "2500" } });
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Keep my forecast draft" } });
  expect(screen.getByRole("dialog")).toHaveAttribute("open");
  rerender(<Editor opportunityId="1" onClose={onClose} visible={false} />);
  expect(document.querySelector("dialog")).not.toHaveAttribute("open");
  rerender(<Editor opportunityId="1" onClose={onClose} visible />);
  expect(screen.getByRole("dialog")).toHaveAttribute("open");
  expect(screen.getByLabelText(/Annual installment amount/)).toHaveValue("2500");
  expect(screen.getByLabelText(/Reason/)).toHaveValue("Keep my forecast draft");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});
it("loads zero scenarios, requires reconfirmation after editing, and submits only app planning", async () => {
  fetch.mockResolvedValueOnce(Response.json({ forecast: { ...forecast, editor: { ...forecast.editor,
    entry: { cents: 10000, conservativeCents: 0, highEndCents: 20000, include: true } } } }));
  const onClose = vi.fn(); render(<Editor opportunityId="1" onClose={onClose} />);
  expect(await screen.findByLabelText(/Conservative amount/)).toHaveValue("0.00");
  expect(screen.getByLabelText(/High-end amount/)).toHaveValue("200.00");
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Revised estimate" } });
  fireEvent.click(screen.getByLabelText(/eligible for the selected goals/));
  fireEvent.change(screen.getByLabelText(/High-end amount/), { target: { value: "250" } });
  expect(screen.getByLabelText(/eligible for the selected goals/)).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Save app-only installment" })).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/eligible for the selected goals/));
  fireEvent.click(screen.getByRole("button", { name: "Save app-only installment" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(JSON.parse(fetch.mock.calls[1][1].body).input).toMatchObject({ amount: "100.00", conservativeAmount: "0.00", highEndAmount: "250", confirmed: true });
});
it("previews inherited percentages, allows a zero override and requires reconfirmation before saving", async () => {
  fetch.mockResolvedValueOnce(Response.json({ forecast: { ...forecast, editor: { ...forecast.editor,
    entry: { cents: 10000, conservativeCents: 8000, highEndCents: 15000, campaignCents: 3000, highEndCampaignCents: 0, include: true } } } }));
  const onClose = vi.fn();
  render(<Editor opportunityId="1" onClose={onClose} />);
  expect(await screen.findByLabelText("Expected campaign amount")).toHaveValue("30.00");
  expect(screen.getByLabelText("High-end campaign amount")).toHaveValue("0.00");
  expect(screen.getByLabelText("Conservative campaign amount")).toHaveAttribute("placeholder", "24.00");
  for (const value of ["$70.00", "$56.00", "$150.00"]) expect(screen.getByText(value)).toBeVisible();
  const confirm = screen.getByLabelText(/eligible for the selected goals/);
  const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  change(/Reason/, "Review"); fireEvent.click(confirm);
  change("Conservative campaign amount", "81");
  expect(screen.getByRole("status")).toHaveTextContent("Conservative campaign funding cannot exceed");
  expect(confirm).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Save app-only installment" })).toBeDisabled();
  change("Conservative campaign amount", "20");
  expect(screen.getByText("$60.00")).toBeVisible();
  fireEvent.click(confirm);
  fireEvent.click(screen.getByRole("button", { name: "Save app-only installment" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(JSON.parse(fetch.mock.calls[1][1].body).input).toMatchObject({ campaignAmount: "30.00", conservativeCampaignAmount: "20", highEndCampaignAmount: "0.00" });
});
it("does not save a scenario on cancel and protects unsaved edits", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false), onClose = vi.fn();
  render(<Editor opportunityId="1" onClose={onClose} />);
  fireEvent.change(await screen.findByLabelText(/Conservative amount/), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).not.toHaveBeenCalled(); expect(fetch).toHaveBeenCalledTimes(1);
  confirm.mockReturnValue(true); fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledOnce(); expect(fetch).toHaveBeenCalledTimes(1); confirm.mockRestore();
});
it("explains an invalid range before a save and retains the draft for correction", async () => {
  render(<Editor opportunityId="1" onClose={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(/Annual installment amount/), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText(/Conservative amount/), { target: { value: "200" } });
  expect(screen.getByRole("status")).toHaveTextContent("Conservative must be no more than expected");
  expect(screen.getByRole("button", { name: "Save app-only installment" })).toBeDisabled();
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText(/Conservative amount/), { target: { value: "0" } });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.getByLabelText(/Annual installment amount/)).toHaveValue("100");
});
