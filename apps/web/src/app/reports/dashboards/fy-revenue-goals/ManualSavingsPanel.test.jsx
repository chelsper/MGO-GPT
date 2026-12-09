import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ManualSavingsPanel from "./ManualSavingsPanel";
import { manualSavingsTotals } from "@/utils/manualRevenueSavings";
const item = { key: "first", label: "Vacancy savings", category: "salary", status: "expected", cents: 12501, date: null, reason: "Budget review", archived: false };
const make = (entries = [item], revision = "initial") => ({ revision, entries, totals: manualSavingsTotals(entries),
  period: { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" }, activeFiscalYear: true, history: [], historyCount: 0 });
const json = (savings, status = 200) => ({ ok: status === 200, status, json: async () => status === 200 ? { savings, canManage: true } : { error: "Reload and review savings." } });
const fill = () => {
  fireEvent.change(screen.getByLabelText("Savings description"), { target: { value: "Contract reduction" } });
  fireEvent.change(screen.getByLabelText("Savings type"), { target: { value: "operating" } });
  fireEvent.change(screen.getByLabelText("Savings amount"), { target: { value: "500" } });
  fireEvent.change(screen.getByLabelText("Savings status"), { target: { value: "realized" } });
  fireEvent.change(screen.getByLabelText("Date realized"), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText("Savings note or reason"), { target: { value: "Verified reduction" } });
  fireEvent.click(screen.getByRole("checkbox"));
};
beforeEach(() => { vi.stubGlobal("fetch", vi.fn()); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-02T15:00:00Z")); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it("shows separate savings totals and no editing controls for viewers, without network calls", () => {
  render(<ManualSavingsPanel savings={make()} canManage={false} />);
  expect(screen.getByText("Vacancy savings")).toBeVisible(); expect(screen.getByText(/Expected savings appear in the bars and year-end projections/)).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled();
});
it("saves only confirmed entries with the original revision and blocks dashboard refresh during editing", async () => {
  const onChange = vi.fn(), blocked = vi.fn(); render(<ManualSavingsPanel savings={make()} canManage onChange={onChange} onRefreshBlockedChange={blocked} />);
  fireEvent.click(screen.getByRole("button", { name: "Add savings" })); expect(blocked).toHaveBeenLastCalledWith(true);
  expect(screen.getByRole("button", { name: "Save savings" })).toBeDisabled(); fill();
  fetch.mockResolvedValueOnce(json(make([], "new"))); fireEvent.click(screen.getByRole("button", { name: "Save savings" }));
  await screen.findByText("Savings saved. Nothing changed in NXT.");
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ operation: "save", revision: "initial", input: {
    key: null, label: "Contract reduction", category: "operating", amount: "500", status: "realized", date: "2026-12-01", reason: "Verified reduction", confirmed: true,
  } });
  expect(onChange).toHaveBeenCalledWith(make([], "new")); expect(blocked).toHaveBeenLastCalledWith(false);
});
it("keeps the draft after an uncertain save, requires reload, and resets confirmation before retry", async () => {
  const onChange = vi.fn(); const { rerender } = render(<ManualSavingsPanel savings={make()} canManage onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Add savings" })); fill();
  fetch.mockRejectedValueOnce(new Error("Connection lost")); fireEvent.click(screen.getByRole("button", { name: "Save savings" }));
  await screen.findByRole("alert"); expect(screen.getByRole("button", { name: "Save savings" })).toBeDisabled();
  expect(screen.getByLabelText("Savings amount")).toHaveValue("500");
  fetch.mockResolvedValueOnce(json(make([], "new"))); fireEvent.click(screen.getByRole("button", { name: "Reload saved savings" }));
  await screen.findByText(/Saved savings reloaded/); expect(screen.getByRole("checkbox")).not.toBeChecked();
  rerender(<ManualSavingsPanel savings={make([], "new")} canManage onChange={onChange} />);
  fireEvent.click(screen.getByRole("checkbox")); fetch.mockResolvedValueOnce(json(make([], "final")));
  fireEvent.click(screen.getByRole("button", { name: "Save savings" })); await screen.findByText("Savings saved. Nothing changed in NXT.");
  expect(JSON.parse(fetch.mock.calls[2][1].body).revision).toBe("new");
});
it("does not silently adopt a newer revision while a confirmed draft is open", async () => {
  const { rerender } = render(<ManualSavingsPanel savings={make()} canManage onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add savings" })); fill();
  rerender(<ManualSavingsPanel savings={make([], "concurrent")} canManage onChange={vi.fn()} />);
  fetch.mockResolvedValueOnce(json(null, 409)); fireEvent.click(screen.getByRole("button", { name: "Save savings" }));
  await screen.findByRole("alert"); expect(JSON.parse(fetch.mock.calls[0][1].body).revision).toBe("initial");
});
it("clears savings and drafts after access is revoked", async () => {
  const onChange = vi.fn(); render(<ManualSavingsPanel savings={make()} canManage onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Add savings" })); fill();
  fetch.mockResolvedValueOnce(json(null, 403)); fireEvent.click(screen.getByRole("button", { name: "Save savings" }));
  await screen.findByRole("alert"); expect(screen.queryByText("Vacancy savings")).not.toBeInTheDocument(); expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(onChange).toHaveBeenCalledWith(null);
});
it("archives only after a reason and restores with fresh confirmation", async () => {
  const onChange = vi.fn(); const { rerender } = render(<ManualSavingsPanel savings={make()} canManage onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Archive savings: Vacancy savings" }));
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument(); expect(screen.getByRole("button", { name: "Archive savings" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Savings note or reason"), { target: { value: "No longer planned" } });
  const archived = make([{ ...item, archived: true }], "archived"); fetch.mockResolvedValueOnce(json(archived));
  fireEvent.click(screen.getByRole("button", { name: "Archive savings" })); await screen.findByText("Savings saved. Nothing changed in NXT.");
  rerender(<ManualSavingsPanel savings={archived} canManage onChange={onChange} />);
  fireEvent.click(screen.getByText("Archived savings (1)")); fireEvent.click(screen.getByRole("button", { name: "Restore savings: Vacancy savings" }));
  expect(screen.getByRole("button", { name: "Restore savings" })).toBeDisabled(); expect(screen.getByRole("checkbox")).not.toBeChecked();
  fireEvent.change(screen.getByLabelText("Savings note or reason"), { target: { value: "Plan restored" } }); fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json(make())); fireEvent.click(screen.getByRole("button", { name: "Restore savings" }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
});
it("prevents duplicate submissions and invalidates confirmation after amount/status changes", async () => {
  render(<ManualSavingsPanel savings={make()} canManage onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add savings" })); fill();
  fireEvent.change(screen.getByLabelText("Savings status"), { target: { value: "expected" } });
  expect(screen.getByRole("checkbox")).not.toBeChecked(); expect(screen.getByLabelText("Expected savings date (optional)")).not.toBeRequired();
  fireEvent.click(screen.getByRole("checkbox")); let finish; fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const button = screen.getByRole("button", { name: "Save savings" }); fireEvent.click(button); fireEvent.click(button);
  expect(fetch).toHaveBeenCalledTimes(1); finish(json(make())); await screen.findByText("Savings saved. Nothing changed in NXT.");
});
it("distinguishes unavailable savings from an empty ledger and disables edits after fiscal rollover", () => {
  const { rerender } = render(<ManualSavingsPanel savings={null} canManage onChange={vi.fn()} />);
  expect(screen.getByRole("alert")).toHaveTextContent("unavailable"); expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  rerender(<ManualSavingsPanel savings={{ ...make([]), activeFiscalYear: false }} canManage />);
  expect(screen.getByText(/No savings entered yet/)).toBeVisible(); expect(screen.queryByRole("button", { name: "Add savings" })).not.toBeInTheDocument();
});
