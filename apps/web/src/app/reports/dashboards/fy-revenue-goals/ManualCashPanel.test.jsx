import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ManualCashPanel from "./ManualCashPanel";
const item = { key: "seed", label: "Original receipt", cents: 500000, receivedDate: null, origin: "initial", reason: "Confirmed received", archived: false };
const config = { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30", manual: { revision: "initial", entries: [item], history: [], historyCount: 0 } };
const json = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("shows original entries without writing or querying NXT and hides editing from viewers", () => {
  render(<ManualCashPanel config={config} canManage={false} />);
  expect(screen.getByText("Original receipt")).toBeVisible();
  expect(within(screen.getByRole("row", { name: /Original receipt/ })).getByText("Needs review")).toBeVisible();
  expect(screen.queryByText("FY27 (previously confirmed)")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled();
});
it("adds a confirmed received entry and reports the updated goal to the dashboard", async () => {
  const onChange = vi.fn(); render(<ManualCashPanel config={config} canManage onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Add contribution" }));
  fireEvent.change(screen.getByLabelText("Description or receipt reference"), { target: { value: "Another receipt" } });
  fireEvent.change(screen.getByLabelText("Funding source"), { target: { value: "other_current_year" } });
  fireEvent.change(screen.getByLabelText("Contribution amount"), { target: { value: "125.01" } });
  fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "received" } });
  fireEvent.change(screen.getByLabelText("Receipt date"), { target: { value: "2026-10-18" } });
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Separate source" } });
  expect(screen.getByRole("button", { name: "Save contribution" })).toBeDisabled(); fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValue(json({ goal: { ...config, cents: 650000000 } }));
  fireEvent.click(screen.getByRole("button", { name: "Save contribution" })); await screen.findByRole("status");
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ operation: "save", revision: "initial", input: { key: null, label: "Another receipt", amount: "125.01", conservativeAmount: "", highEndAmount: "", fundingSource: "other_current_year", status: "received", receivedDate: "2026-10-18", expectedDate: "", reason: "Separate source", confirmed: true } });
  expect(onChange).toHaveBeenCalledWith({ ...config, cents: 650000000 });
});
it("requires a reason before archiving and preserves the entry on failure", async () => {
  render(<ManualCashPanel config={config} canManage onChange={vi.fn()} />); fireEvent.click(screen.getByRole("button", { name: "Archive Original receipt" }));
  expect(screen.getByRole("button", { name: "Archive entry" })).toBeDisabled(); expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Already in query" } });
  fetch.mockResolvedValue(json({ error: "Manual entries changed." }, 409)); fireEvent.click(screen.getByRole("button", { name: "Archive entry" }));
  await screen.findByRole("alert"); expect(screen.getByText("Original receipt")).toBeVisible(); expect(screen.getByLabelText("Reason or source note")).toHaveValue("Already in query");
});
it("requires a new duplicate-count confirmation after editing an amount and keeps drafts on reload", async () => {
  render(<ManualCashPanel config={config} canManage onChange={vi.fn()} />); fireEvent.click(screen.getByRole("button", { name: "Edit Original receipt" }));
  fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "received" } });
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Correction" } }); fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Contribution amount"), { target: { value: "4500" } }); expect(screen.getByRole("checkbox")).not.toBeChecked();
  fireEvent.click(screen.getByRole("checkbox")); fetch.mockResolvedValueOnce(json({ error: "Conflict" }, 409));
  fireEvent.click(screen.getByRole("button", { name: "Save contribution" })); await screen.findByRole("alert");
  fetch.mockResolvedValueOnce(json({ goal: config })); fireEvent.click(screen.getByRole("button", { name: "Reload manual entries" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("reloaded")); expect(screen.getByLabelText("Contribution amount")).toHaveValue("4500");
});
it("can reclassify an existing contribution as expected without requiring a fabricated receipt date", async () => {
  render(<ManualCashPanel config={{ ...config, manual: { ...config.manual, entries: [{ ...item, origin: "manual", receivedDate: "2026-10-01" }] } }} canManage onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit Original receipt" }));
  expect(screen.getByLabelText("Receipt status")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "expected" } });
  expect(screen.queryByLabelText("Receipt date")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Expected date (optional)")).not.toBeRequired();
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Awaiting payment" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ goal: config }));
  fireEvent.click(screen.getByRole("button", { name: "Save contribution" })); await screen.findByRole("status");
  expect(JSON.parse(fetch.mock.calls[0][1].body).input).toMatchObject({ key: item.key, status: "expected", amount: "5000.00", receivedDate: "", expectedDate: "", reason: "Awaiting payment", confirmed: true });
});
it("requires a fresh confirmation and actual receipt date when expected money arrives", async () => {
  const expected = { ...item, status: "expected", origin: "manual", expectedDate: "2026-12-01" };
  render(<ManualCashPanel config={{ ...config, manual: { ...config.manual, entries: [expected] } }} canManage onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit Original receipt" }));
  fireEvent.change(screen.getByLabelText("Reason or source note"), { target: { value: "Payment arrived" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "received" } });
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(screen.getByLabelText("Receipt date")).toBeRequired();
  expect(screen.queryByLabelText("Expected date (optional)")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Receipt date"), { target: { value: "2026-10-18" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fetch.mockResolvedValueOnce(json({ goal: config }));
  fireEvent.click(screen.getByRole("button", { name: "Save contribution" })); await screen.findByRole("status");
  expect(JSON.parse(fetch.mock.calls[0][1].body).input).toMatchObject({ key: item.key, status: "received", receivedDate: "2026-10-18", expectedDate: "" });
});
it("shows status transitions in history and keeps received and expected subtotals separate", () => {
  render(<ManualCashPanel config={{ ...config, manual: { ...config.manual,
    entries: [{ ...item, status: "received" }, { ...item, key: "expected", label: "Expected receipt", cents: 20000, status: "expected" }],
    historyCount: 1, history: [{ at: "2026-12-01T15:00:00Z", operation: "save", by: "Test Admin", reason: "Payment arrived", before: { ...item, status: "expected" }, after: { ...item, status: "received" } }],
  } }} canManage={false} />);
  expect(within(document.querySelector('[aria-label="Manual funding sources"]')).getByText("$5,200.00")).toBeVisible();
  expect(document.querySelector('[aria-label="Manual contribution status totals"]')).toHaveTextContent("Received$5,000.00Expected$200.00");
  fireEvent.click(screen.getByText("Recent changes (1)"));
  expect(screen.getByText(/\$5,000.00 \/ Expected to \$5,000.00 \/ Received/)).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});
