import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import RevenueAttention from "./RevenueAttention";
import { revenueExportFixture, exportTime } from "../../../../../test/fixtures/revenueExport.mjs";
afterEach(cleanup);
const fixture = () => {
  const input = revenueExportFixture();
  input.data.goal.manual = { entries: Array.from({ length: 8 }, (_, i) => ({ key: String(i), label: `Fictional entry ${i}`, cents: 10000, status: "expected", expectedDate: "2026-12-01" })) };
  return input;
};
it("shows five actionable items then expands all, without edit or refresh buttons", () => {
  render(<RevenueAttention sources={fixture()} now={exportTime} canManage />);
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: "Show all 8 items" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(8);
  expect(screen.getAllByRole("link")[0]).toHaveAttribute("href", "#revenue-review-cash-0");
  fireEvent.click(screen.getByRole("button", { name: "Show fewer items" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
});
it("uses viewer wording and never offers direct mutations", () => {
  render(<RevenueAttention sources={fixture()} now={exportTime} canManage={false} />);
  expect(screen.getAllByText("View details")).toHaveLength(5);
  expect(screen.getByText(/Ask a report manager/)).toBeVisible();
  expect(screen.queryByText("Review item")).not.toBeInTheDocument();
});
it("does not show a false clear state or errors while initial reads are pending", () => {
  render(<RevenueAttention sources={{ ...fixture(), cashData: null }} now={exportTime} checking />);
  expect(screen.getByText("Checking saved information...")).toBeVisible();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  expect(screen.queryByText(/No items flagged/)).not.toBeInTheDocument();
});
it("explains the limited checks in a clean empty state", () => {
  render(<RevenueAttention sources={revenueExportFixture()} now={exportTime} />);
  expect(screen.getByText(/No items flagged/)).toHaveTextContent("not a full reconciliation");
  expect(within(screen.getByRole("region", { name: "Needs attention" })).queryByRole("alert")).not.toBeInTheDocument();
});
