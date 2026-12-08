import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Panel from "./SamePeriodPanel";
import { SAME_PERIOD_PRIOR, samePeriodEstimates } from "@/utils/fySamePeriod";
const now = new Date("2026-12-07T15:00:00Z");
const source = { queryId: "31162", queryName: "Tax", projection: "set_aside", confirmed: true, columns: { giftId: "System Record ID", amount: "Gift Amount", giftDate: "Gift Date", giftType: "Gift Type" } };
const tax = { revision: "one", source, snapshot: { period: SAME_PERIOD_PRIOR, coverageStartsOn: "2025-07-01", refreshedAt: now.toISOString(), days: [{ date: "2025-12-08", cents: 100000 }, { date: "2025-12-09", cents: 200000 }] } };
const states = { tax, cash: { source: null, snapshot: null } };
const json = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
function view(props = {}) {
  const callbacks = { onData: vi.fn(), onBlocked: vi.fn(), onAccessLost: vi.fn() };
  const all = { states, comparison: samePeriodEstimates(states, now), canManage: true, now, ...callbacks, ...props };
  return { ...callbacks, ...render(<Panel {...all} />), all };
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("shows both estimates and dates without provider reads, and hides setup from viewers", () => {
  vi.stubGlobal("fetch", vi.fn());
  view({ canManage: false });
  expect(screen.getByText("$300.00")).toBeVisible();
  expect(screen.getByText(/Dec 8, 2025 through Jun 30, 2026/)).toBeVisible();
  expect(screen.getByText(/not cash received or counted toward goal/)).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled();
});
it("advances the estimate from saved dates without any NXT requests", () => {
  vi.stubGlobal("fetch", vi.fn()); const v = view();
  const tomorrow = new Date("2026-12-08T15:00:00Z");
  v.rerender(<Panel {...v.all} now={tomorrow} comparison={samePeriodEstimates(states, tomorrow)} />);
  expect(screen.getByText("$200.00")).toBeVisible(); expect(fetch).not.toHaveBeenCalled();
});
it("refreshes with saved settings and preserves the old number on failure", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ error: "NXT unavailable. Previous estimates are unchanged." }, 503)));
  const v = view(); fireEvent.click(screen.getByRole("button", { name: "Refresh comparison" }));
  await screen.findByRole("alert"); expect(screen.getByText("$300.00")).toBeVisible();
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ operation: "refresh", revision: "one", input: source });
  expect(v.onData).not.toHaveBeenCalled();
});
it("requires a manager to load fields and confirm the query before a first refresh", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({ fields: Object.values(source.columns), queryName: "Tax", suggested: source.columns })).mockResolvedValueOnce(json(tax)));
  const v = view({ states: { tax: { source: null, snapshot: null }, cash: null } });
  const region = within(screen.getByRole("region", { name: "Gift tax comparison source" }));
  fireEvent.click(region.getByRole("button", { name: "Connect comparison source" }));
  expect(region.getByRole("button", { name: "Save source and refresh comparison" })).toBeDisabled();
  fireEvent.click(region.getByRole("button", { name: "Load comparison query fields" }));
  await waitFor(() => expect(region.getByLabelText("Gift Date")).toHaveValue("Gift Date"));
  fireEvent.click(region.getByRole("checkbox"));
  fireEvent.click(region.getByRole("button", { name: "Save source and refresh comparison" }));
  await waitFor(() => expect(v.onData).toHaveBeenCalledWith("tax", tax));
  expect(JSON.parse(fetch.mock.calls[1][1].body).input.queryId).toBe("31162");
});
it("signals parent to clear totals after access is revoked and respects a refresh lock", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ error: "Please sign in." }, 401)));
  const v = view({ disabled: true }); expect(screen.getByRole("button", { name: "Refresh comparison" })).toBeDisabled();
  v.rerender(<Panel {...v.all} disabled={false} />); fireEvent.click(screen.getByRole("button", { name: "Refresh comparison" }));
  await waitFor(() => expect(v.onAccessLost).toHaveBeenCalledWith("Please sign in."));
});
