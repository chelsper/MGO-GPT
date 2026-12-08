import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Export from "./RevenueExcelExport";
let click;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  URL.createObjectURL = vi.fn(() => "blob:example"); URL.revokeObjectURL = vi.fn();
  click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const response = () => ({ ok: true, headers: new Headers({ "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": 'attachment; filename="JU-FY27.xlsx"' }), blob: async () => new Blob(["test"]) });
it("only downloads on explicit click and never posts or refreshes", async () => {
  fetch.mockResolvedValue(response()); render(<Export />); expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button")); fireEvent.click(screen.getByRole("button"));
  await screen.findByText(/Excel prepared/); expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith("/api/reports/fy-revenue-goals/export", { cache: "no-store" }); expect(click).toHaveBeenCalledOnce();
});
it("blocks exports during edits", () => {
  render(<Export disabled />); fireEvent.click(screen.getByRole("button")); expect(fetch).not.toHaveBeenCalled();
});
it.each(["blocked", "unmounted"])("cancels the download if %s during preparation", async mode => {
  let finish; fetch.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<Export />); fireEvent.click(screen.getByRole("button"));
  if (mode === "blocked") view.rerender(<Export disabled />); else view.unmount();
  await act(async () => { finish(response()); await new Promise(resolve => setTimeout(resolve, 20)); }); expect(click).not.toHaveBeenCalled();
});
it("reports expired sign-in without downloading an HTML page", async () => {
  fetch.mockResolvedValue({ ...response(), headers: new Headers({ "content-type": "text/html" }) });
  render(<Export />); fireEvent.click(screen.getByRole("button"));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("sign in again")); expect(click).not.toHaveBeenCalled();
});
