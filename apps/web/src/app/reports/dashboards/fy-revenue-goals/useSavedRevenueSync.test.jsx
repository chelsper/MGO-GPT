import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import useSavedRevenueSync from "./useSavedRevenueSync";

const API = "/api/reports/fy-revenue-goals";
const payloads = [{ goal: { cents: 700000000 } }, { snapshot: {} }, { snapshot: {} }, { forecast: { entries: [] } }];
function setup() {
  let index = 0;
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => payloads[index++ % 4] })));
  const props = { enabled: true, blocked: false, onData: vi.fn(), onAccessLost: vi.fn() };
  return { props, ...renderHook(options => useSavedRevenueSync(options), { initialProps: props }) };
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

it("checks all saved sources once on focus, serially, with no NXT refresh or writes", async () => {
  const { props, result } = setup();
  expect(fetch).not.toHaveBeenCalled();
  act(() => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("focus")); });
  await waitFor(() => expect(props.onData).toHaveBeenCalledWith(payloads));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([API, `${API}/budget-cash`, `${API}/budget-pledges`, `${API}/opportunity-installments`]);
  expect(fetch.mock.calls.every(([, options]) => options.cache === "no-store" && !options.method)).toBe(true);
  expect(result.current.message).toMatch(/up to date/);
  act(() => window.dispatchEvent(new Event("focus")));
  expect(fetch).toHaveBeenCalledTimes(4);
});
it("defers a focus check while a draft is open and reloads after it closes", async () => {
  const { props, result, rerender } = setup();
  rerender({ ...props, blocked: true });
  act(() => window.dispatchEvent(new Event("focus")));
  expect(result.current.pending).toBe(true); expect(fetch).not.toHaveBeenCalled();
  rerender(props);
  await waitFor(() => expect(props.onData).toHaveBeenCalledOnce());
});
it("does not apply a stale response over an edit opened while reading", async () => {
  const { props, result, rerender } = setup();
  let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => result.current.reload());
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  rerender({ ...props, blocked: true });
  await act(async () => finish({ ok: true, json: async () => payloads[0] }));
  await waitFor(() => expect(result.current.busy).toBe(false));
  expect(props.onData).not.toHaveBeenCalled(); expect(result.current.pending).toBe(true);
  let index = 0;
  fetch.mockImplementation(async () => ({ ok: true, json: async () => payloads[index++ % 4] }));
  rerender(props);
  await waitFor(() => expect(props.onData).toHaveBeenCalledOnce());
});
it.each([503, 401, 403])("holds partial results and handles a %s saved read safely", async status => {
  const { props, result } = setup();
  fetch.mockResolvedValueOnce({ ok: true, json: async () => payloads[0] });
  fetch.mockResolvedValueOnce({ ok: false, status, json: async () => ({}) });
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.busy).toBe(false));
  expect(props.onData).not.toHaveBeenCalled(); expect(fetch).toHaveBeenCalledTimes(2);
  if (status === 503) expect(result.current.message).toMatch(/last loaded totals/);
  else expect(props.onAccessLost).toHaveBeenCalledOnce();
});
it("ignores a date-only visibility event, but checks after the tab becomes visible", async () => {
  const { props } = setup();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(fetch).not.toHaveBeenCalled();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(fetch).not.toHaveBeenCalled();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(props.onData).toHaveBeenCalledOnce());
  vi.restoreAllMocks();
});
it("releases controls after a timed-out saved read without applying partial data", async () => {
  vi.useFakeTimers();
  const { props, result } = setup();
  fetch.mockImplementation((_url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  }));
  act(() => result.current.reload());
  expect(result.current.busy).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(30001));
  expect(result.current.busy).toBe(false); expect(result.current.message).toMatch(/last loaded totals/);
  expect(props.onData).not.toHaveBeenCalled();
});
