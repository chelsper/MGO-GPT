import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import RevenuePlanningInsights from "./RevenuePlanningInsights";
import { revenueExportFixture, exportTime } from "../../../../../test/fixtures/revenueExport.mjs";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const open = text => { fireEvent.click(screen.getByText(text, { selector: "summary" })); return within(screen.getByText(text, { selector: "summary" }).parentElement); };
it("keeps optional sections collapsed, shows comparable changes, and never fetches", () => {
  const sources = revenueExportFixture();
  sources.data.lastRefreshChange = { from: "2026-12-01T15:00:00Z", to: sources.data.snapshot.refreshedAt, beforeCents: 50, afterCents: 100, deltaCents: 50 };
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden"); }));
  render(<RevenuePlanningInsights sources={sources} now={exportTime} />);
  expect(document.querySelectorAll("details[open]")).toHaveLength(0);
  const changed = open("What changed"); expect(changed.getByText("+$0.50")).toBeVisible();
  expect(changed.getAllByText(/No saved comparison yet/)).toHaveLength(4);
  expect(fetch).not.toHaveBeenCalled();
});
it("does not show stale comparisons or invented zero history", () => {
  const sources = revenueExportFixture(); sources.data.lastRefreshChange = { to: "old", deltaCents: 0 };
  render(<RevenuePlanningInsights sources={sources} now={exportTime} />);
  const changed = open("What changed"); expect(changed.getAllByText(/No saved comparison yet/)).toHaveLength(5);
  expect(changed.queryByText("$0.00")).toBeNull();
});
it("shows partial source notices without misleading monthly subtotals", () => {
  render(<RevenuePlanningInsights sources={revenueExportFixture()} now={exportTime} />);
  const monthly = open("Monthly outlook");
  expect(monthly.getByText(/Partial outlook/)).toBeVisible();
  expect(monthly.queryByText("Expected cash and estimates")).toBeNull();
});
it("distinguishes loading from no expected amounts", () => {
  render(<RevenuePlanningInsights sources={revenueExportFixture()} now={exportTime} checking />);
  const monthly = open("Monthly outlook"); expect(monthly.getByRole("status")).toHaveTextContent("Checking saved information");
  expect(monthly.queryByText(/No expected amounts/)).toBeNull();
});
