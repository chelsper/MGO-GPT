import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Export from "./RevenuePdfExport";
import { revenueExportFixture, exportTime } from "../../../../../test/fixtures/revenueExport.mjs";
import { renderRevenueGoalPdf, downloadRevenueGoalPdf } from "@/utils/revenueGoalPdf";
vi.mock("@/utils/revenueGoalPdf", () => ({ renderRevenueGoalPdf: vi.fn(), downloadRevenueGoalPdf: vi.fn() }));
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(exportTime); vi.clearAllMocks(); renderRevenueGoalPdf.mockResolvedValue(new Uint8Array([1])); vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No export requests allowed"); })); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it("downloads one saved snapshot without requests or writes and reports browser handoff", async () => {
  render(<Export sources={revenueExportFixture()} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
  await screen.findByText(/Check your browser downloads/);
  expect(downloadRevenueGoalPdf).toHaveBeenCalledWith(new Uint8Array([1]), "JU-FY27-Revenue-Goals-2026-12-07.pdf");
  expect(fetch).not.toHaveBeenCalled();
});
it("disables export during edits or loading", () => {
  render(<Export sources={revenueExportFixture()} disabled />);
  fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
  expect(renderRevenueGoalPdf).not.toHaveBeenCalled();
  expect(screen.getByRole("button")).toBeDisabled();
});
it.each(["changed", "blocked", "unmounted", "midnight"])("cancels an in-flight export when %s", async mode => {
  let finish; renderRevenueGoalPdf.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const sources = revenueExportFixture(), view = render(<Export sources={sources} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
  await waitFor(() => expect(renderRevenueGoalPdf).toHaveBeenCalledOnce());
  if (mode === "changed") view.rerender(<Export sources={{ ...sources, data: { ...sources.data } }} disabled={false} />);
  if (mode === "blocked") view.rerender(<Export sources={sources} disabled />);
  if (mode === "unmounted") view.unmount();
  if (mode === "midnight") vi.setSystemTime(new Date("2026-12-08T05:01:00Z"));
  finish(new Uint8Array([1]));
  if (mode !== "unmounted") await screen.findByRole("alert");
  else await new Promise(resolve => setTimeout(resolve, 20));
  expect(downloadRevenueGoalPdf).not.toHaveBeenCalled();
});
it("recovers from generation failure without leaking internal errors or changing data", async () => {
  renderRevenueGoalPdf.mockRejectedValueOnce(new Error("private implementation detail"));
  render(<Export sources={revenueExportFixture()} disabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
  expect(await screen.findByRole("alert")).not.toHaveTextContent("private implementation");
  fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
  await screen.findByText(/Check your browser downloads/);
  expect(downloadRevenueGoalPdf).toHaveBeenCalledOnce();
});
