import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ContingencyFundingPanel from "./ContingencyFundingPanel";
import { contingencyFixture, contingencyEntry } from "../../../../../test/fixtures/contingency.mjs";
const json = (contingency, status = 200) => ({ ok: status === 200, status, json: async () => status === 200 ? { contingency, canManage: true } : { error: "Reload and review contingency funding." } });
function fill() {
  for (const [label, value] of [["Funding description", "Backup reserve"], ["Goal to support", "salary"], ["Expected amount ($)", "500"],
    ["When could these funds be used?", "Finance approval"], ["Reason for this change (required)", "Planning review"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("checkbox"));
}
beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it("shows readable fallback entries without editing or requests for viewers", () => {
  render(<ContingencyFundingPanel contingency={contingencyFixture()} canManage={false} />);
  expect(screen.getByText("Fictional reserve")).toBeVisible(); expect(screen.getByText(/Not included in Counted/)).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled();
});
it("saves only valid confirmed entries with original revision and blocks refresh while editing", async () => {
  const onChange = vi.fn(), blocked = vi.fn(); render(<ContingencyFundingPanel contingency={contingencyFixture()} canManage onChange={onChange} onRefreshBlockedChange={blocked} />);
  fireEvent.click(screen.getByRole("button", { name: "Add contingency funding" })); expect(blocked).toHaveBeenLastCalledWith(true);
  expect(screen.getByRole("button", { name: "Save contingency funding" })).toBeDisabled(); fill();
  expect(screen.getByRole("region", { name: "Contingency before-save comparison" })).toHaveTextContent("Main totals stay unchanged");
  fetch.mockResolvedValueOnce(json(contingencyFixture())); fireEvent.click(screen.getByRole("button", { name: "Save contingency funding" }));
  await screen.findByText("Contingency funding saved. Main totals and NXT are unchanged.");
  expect(fetch.mock.calls[0][0]).toBe("/api/reports/fy-revenue-goals/contingency");
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ operation: "save", revision: contingencyFixture().revision,
    input: { key: null, label: "Backup reserve", goal: "salary", amount: "500", conditions: "Finance approval", reason: "Planning review", confirmed: true } });
  expect(onChange).toHaveBeenCalled(); expect(blocked).toHaveBeenLastCalledWith(false);
});
it("keeps drafts on uncertain saves, requires reload and fresh confirmation before retry", async () => {
  const onChange = vi.fn(); const { rerender } = render(<ContingencyFundingPanel contingency={contingencyFixture()} canManage onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Add contingency funding" })); fill(); fetch.mockRejectedValueOnce(new Error("Connection lost"));
  fireEvent.click(screen.getByRole("button", { name: "Save contingency funding" })); await screen.findByRole("alert");
  expect(screen.getByRole("button", { name: "Save contingency funding" })).toBeDisabled(); expect(screen.getByLabelText("Expected amount ($)")).toHaveValue("500");
  const newer = { ...contingencyFixture(), revision: "00000000-0000-0000-0000-000000000002" };
  fetch.mockResolvedValueOnce(json(newer)); fireEvent.click(screen.getByRole("button", { name: "Reload saved contingency" })); await screen.findByText(/Saved entries reloaded/);
  rerender(<ContingencyFundingPanel contingency={newer} canManage onChange={onChange} />); expect(screen.getByRole("checkbox")).not.toBeChecked();
  fireEvent.click(screen.getByRole("checkbox")); fetch.mockResolvedValueOnce(json(newer)); fireEvent.click(screen.getByRole("button", { name: "Save contingency funding" }));
  await screen.findByText("Contingency funding saved. Main totals and NXT are unchanged."); expect(JSON.parse(fetch.mock.calls[2][1].body).revision).toBe(newer.revision);
});
it("holds a draft if another revision arrives and invalidates confirmation after edits", () => {
  const { rerender } = render(<ContingencyFundingPanel contingency={contingencyFixture()} canManage />);
  fireEvent.click(screen.getByRole("button", { name: "Add contingency funding" })); fill();
  fireEvent.change(screen.getByLabelText("Expected amount ($)"), { target: { value: "501" } }); expect(screen.getByRole("checkbox")).not.toBeChecked();
  rerender(<ContingencyFundingPanel contingency={{ ...contingencyFixture(), revision: "newer" }} canManage />);
  expect(screen.getByRole("button", { name: "Save contingency funding" })).toBeDisabled(); expect(fetch).not.toHaveBeenCalled();
});
it("clears displayed data on access revocation", async () => {
  const onChange = vi.fn(); render(<ContingencyFundingPanel contingency={contingencyFixture()} canManage onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Add contingency funding" })); fill(); fetch.mockResolvedValueOnce(json(null, 403));
  fireEvent.click(screen.getByRole("button", { name: "Save contingency funding" })); await screen.findByRole("alert");
  expect(screen.queryByText("Fictional reserve")).not.toBeInTheDocument(); expect(screen.queryByRole("form")).not.toBeInTheDocument(); expect(onChange).toHaveBeenCalledWith(null);
});
it("archives with a reason and restores with confirmation", async () => {
  const onChange = vi.fn(); const { rerender } = render(<ContingencyFundingPanel contingency={contingencyFixture()} canManage onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Archive contingency: Fictional reserve" })); expect(screen.getByRole("button", { name: "Archive contingency funding" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Reason for this change (required)"), { target: { value: "Not needed" } });
  const archived = contingencyFixture([{ ...contingencyEntry, archived: true }]); fetch.mockResolvedValueOnce(json(archived));
  fireEvent.click(screen.getByRole("button", { name: "Archive contingency funding" })); await screen.findByText(/Contingency funding saved/);
  rerender(<ContingencyFundingPanel contingency={archived} canManage onChange={onChange} />);
  fireEvent.click(screen.getByText("Archived contingency funding (1)")); fireEvent.click(screen.getByRole("button", { name: "Restore contingency: Fictional reserve" }));
  fireEvent.change(screen.getByLabelText("Reason for this change (required)"), { target: { value: "Available again" } });
  expect(screen.getByRole("button", { name: "Restore contingency funding" })).toBeDisabled(); fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json(contingencyFixture())); fireEvent.click(screen.getByRole("button", { name: "Restore contingency funding" })); await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
});
it("distinguishes unavailable data and fiscal rollover from an empty ledger", () => {
  const { rerender } = render(<ContingencyFundingPanel contingency={null} canManage />); expect(screen.getByRole("alert")).toHaveTextContent("unavailable, not zero");
  rerender(<ContingencyFundingPanel contingency={{ ...contingencyFixture([]), activeFiscalYear: false }} canManage />);
  expect(screen.getByText("No contingency funding entered yet.")).toBeVisible(); expect(screen.queryByRole("button", { name: "Add contingency funding" })).not.toBeInTheDocument();
});
it("prevents duplicate submissions and leaves an unconfirmed timed-out save for review", async () => {
  render(<ContingencyFundingPanel contingency={contingencyFixture()} canManage onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add contingency funding" })); fill();
  let rejectSave;
  fetch.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => { rejectSave = reject; options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))); }));
  const button = screen.getByRole("button", { name: "Save contingency funding" }); fireEvent.click(button); fireEvent.click(button);
  expect(fetch).toHaveBeenCalledTimes(1); rejectSave(new Error("Save confirmation lost"));
  await screen.findByRole("alert"); expect(button).toBeDisabled(); expect(screen.getByLabelText("Funding description")).toHaveValue("Backup reserve");
  expect(screen.getByRole("button", { name: "Reload saved contingency" })).toBeEnabled();
});
