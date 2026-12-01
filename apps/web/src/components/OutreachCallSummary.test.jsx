import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import OutreachCallSummary from "./OutreachCallSummary";
import { outreachCallSummary } from "@/utils/outreachCallSummary";
import { saved, result } from "../../test/fixtures/projectOutreach";
afterEach(cleanup);
const makeSummary = () => outreachCallSummary({ ...saved, tasks: [{ ...saved.tasks[0], events: [
  { id: "1", actorId: 8, createdAt: "2026-11-20T15:00:00Z", state: "draft", result },
  { id: "2", actorId: 8, createdAt: "2026-11-19T15:00:00Z", state: "review", result },
] }] });
it("distinguishes saved results from NXT confirmation and offers read-only review", () => {
  const review = vi.fn();
  render(<OutreachCallSummary summary={makeSummary()} today={saved.today} onReview={review} />);
  expect(screen.getByText(/0 Confirmed in NXT/)).toBeInTheDocument();
  expect(screen.getByText(/1 Saved in app only/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Review saved outcomes/));
  fireEvent.click(screen.getByRole("button", { name: "Review saved outcomes for Fictional Avery" }));
  expect(review).toHaveBeenCalledWith(saved.tasks[0].id, expect.any(HTMLElement));
  fireEvent.change(screen.getByLabelText("Show saved outcomes"), { target: { value: "unfinished" } });
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("Needs NXT verification")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /submit/i })).not.toBeInTheDocument();
});
it("disables review while a workflow is busy", () => {
  render(<OutreachCallSummary summary={makeSummary()} today={saved.today} onReview={vi.fn()} busy />);
  fireEvent.click(screen.getByText(/Review saved outcomes/));
  expect(screen.getByRole("button", { name: /Review saved outcomes for/ })).toBeDisabled();
  expect(screen.getByLabelText("Show saved outcomes")).toBeDisabled();
});
it("paginates long summaries and resets the page limit when switching views", () => {
  const summary = makeSummary();
  summary.today = Array.from({length:30}, (_, i) => ({ ...summary.today[0], event: { ...summary.today[0].event, id: String(i) } }));
  render(<OutreachCallSummary summary={summary} today={saved.today} onReview={vi.fn()} />);
  fireEvent.click(screen.getByText(/Review saved outcomes/));
  expect(screen.getAllByRole("listitem")).toHaveLength(25);
  fireEvent.click(screen.getByRole("button", { name: "Show more saved outcomes" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(30);
  fireEvent.change(screen.getByLabelText("Show saved outcomes"), { target: { value: "unfinished" } });
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
});
it("shows a non-error empty summary with no invented completion", () => {
  render(<OutreachCallSummary summary={outreachCallSummary(saved)} today={saved.today} onReview={vi.fn()} />);
  expect(within(screen.getByRole("region", { name: "Your call summary" })).getByText(/No outcomes recorded today/)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("distinguishes newly confirmed and linked actions, and never treats an unconfirmed source marker as a link", () => {
  const events = [
    {id:"1",state:"confirmed",result},
    {id:"2",state:"confirmed",result:{...result,source:"nxt_existing"}},
    {id:"3",state:"review",result:{...result,source:"nxt_existing"}},
  ].map(event => ({...event,actorId:8,createdAt:"2026-11-20T15:00:00Z"}));
  const summary = outreachCallSummary({...saved,tasks:[{...saved.tasks[0],events}]});
  render(<OutreachCallSummary summary={summary} today={saved.today} onReview={vi.fn()} />);
  fireEvent.click(screen.getByText(/Review saved outcomes/));
  const rows = screen.getAllByRole("listitem");
  expect(within(rows[0]).getByText("Confirmed in NXT")).toBeInTheDocument();
  expect(within(rows[1]).getByText("Existing NXT action linked")).toBeInTheDocument();
  expect(within(rows[2]).getByText("Needs NXT verification")).toBeInTheDocument();
  expect(screen.getByText(/2 Confirmed in NXT/)).toBeInTheDocument();
  expect(screen.getByText(/including linked actions/)).toBeInTheDocument();
  expect(summary.unfinished).toHaveLength(1);
  expect(screen.queryByRole("button", {name:/submit/i})).not.toBeInTheDocument();
});
