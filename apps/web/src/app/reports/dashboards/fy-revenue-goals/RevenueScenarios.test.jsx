import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import RevenueScenarios from "./RevenueScenarios";
import { revenueExportFixture, exportTime } from "../../../../../test/fixtures/revenueExport.mjs";
import { unrestrictedRevenueGoal } from "@/utils/unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "@/utils/fySamePeriodGoal";
import { samePeriodEstimates } from "@/utils/fySamePeriod";
import { contingencyFixture } from "../../../../../test/fixtures/contingency.mjs";

const props = (input = revenueExportFixture()) => {
  const config = input.data.goal;
  const goal = unrestrictedRevenueGoal(config, input.data.snapshot, input.cashData.snapshot, exportTime, input.cashData.source.fundNames, input.data.savings);
  return { config, goal, expected: projectedRevenueGoal(config, goal, input.pledgeData.snapshot, input.opportunityForecast, samePeriodEstimates(input.samePeriodData, exportTime, config.salaryGoal.fundName)) };
};
const statement = () => screen.getByRole("article", { name: "Unrestricted revenue goal statement" });
const row = key => statement().querySelector(`[data-statement-row="${key}"] td`);
it("keeps fallback funding opt-in and separate from all main totals across scenarios", () => {
  render(<RevenueScenarios {...props()} contingency={contingencyFixture()} />);
  const fallback = screen.getByRole("region", { name: "Contingency funding comparison" });
  expect(screen.getByLabelText("With contingency funding")).not.toBeChecked();
  expect(within(fallback).queryByRole("table")).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("With contingency funding"));
  expect(within(fallback).getByText("$1,231,000.00")).toBeVisible(); expect(row("total")).toHaveTextContent("$1,230,000.00");
  fireEvent.change(screen.getByLabelText("Statement scenario"), { target: { value: "conservative" } });
  expect(within(fallback).getByText("$1,100,500.00")).toBeVisible(); expect(row("total")).toHaveTextContent("$1,100,000.00");
  fireEvent.click(screen.getByLabelText("With contingency funding")); expect(within(fallback).queryByRole("table")).not.toBeInTheDocument();
});
it("defaults to Expected, labels funding categories and shows a reconciled statement", () => {
  render(<RevenueScenarios {...props()} />);
  expect(screen.getByLabelText("Statement scenario")).toHaveValue("expected");
  for (const label of ["1. Counted", "2. Pledged", "3. Projected"]) expect(within(statement()).getByText(label)).toBeVisible();
  expect(row("counted-subtotal")).toHaveTextContent("$810,000.00");
  expect(row("covered")).toHaveTextContent("$910,000.00");
  expect(row("total")).toHaveTextContent("$1,230,000.00");
});
it("switches scenario locally, explains amounts on request and preserves input data", () => {
  const input = props(), before = structuredClone(input);
  render(<RevenueScenarios {...input} />);
  fireEvent.change(screen.getByLabelText("Statement scenario"), { target: { value: "conservative" } });
  expect(row("total")).toHaveTextContent("$1,100,000.00");
  fireEvent.change(screen.getByLabelText("Statement scenario"), { target: { value: "highEnd" } });
  expect(row("total")).toHaveTextContent("$1,280,000.00");
  expect(within(statement()).queryByRole("link", { name: "Prior-year funds approved by Finance" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Show where amounts come from"));
  expect(within(statement()).getByRole("link", { name: "Prior-year funds approved by Finance" })).toHaveAttribute("href", "#manual-cash-heading");
  expect(screen.getByText(/Any uncovered salary obligation needs/)).toBeVisible();
  expect(input).toEqual(before);
});
it("updates from new saved amounts without losing the chosen scenario and never calls a missing source zero", () => {
  const { rerender } = render(<RevenueScenarios {...props()} />);
  fireEvent.change(screen.getByLabelText("Statement scenario"), { target: { value: "highEnd" } });
  const input = revenueExportFixture(); input.opportunityForecast = null;
  rerender(<RevenueScenarios {...props(input)} />);
  expect(row("total")).toHaveTextContent("Awaiting source");
  expect(row("covered")).toHaveTextContent("$910,000.00");
  expect(screen.getByLabelText("Statement scenario")).toHaveValue("highEnd");
});
