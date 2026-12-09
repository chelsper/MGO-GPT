import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Status from "./OutreachSaveStatus";
import { outreachConfirmationTime, outreachPendingEvent } from "@/utils/outreachStatus";
afterEach(cleanup);
const event = { id: "event", state: "confirmed", confirmedAt: "2026-12-09T19:34:00Z", result: {} };
const task = { events: [event], stage: "complete" };
it("shows confirmed NXT saving and its real confirmation time without IDs", () => {
  render(<Status task={task} />);
  expect(screen.getByText("Saved to NXT")).toBeVisible();
  expect(screen.getByText(/Confirmed Dec 9, 2026, 2:34 PM EST/)).toBeVisible();
  expect(screen.queryByText(/system|event|record ID/i)).not.toBeInTheDocument();
});
it("keeps a draft clearly separate from an NXT save", () => {
  render(<Status task={{ events: [{ ...event, state: "draft" }] }} />);
  expect(screen.getByText("Draft saved - not sent to NXT")).toBeVisible();
  expect(screen.queryByText("Saved to NXT")).not.toBeInTheDocument();
  expect(screen.queryByText(/^Confirmed /)).not.toBeInTheDocument();
});
it.each(["processing", "review", "unknown"])("does not claim NXT success for %s", state => {
  render(<Status task={{ events: [{ ...event, state }] }} />);
  expect(screen.getByText("NXT save not yet confirmed")).toBeVisible();
  expect(screen.queryByText("Saved to NXT")).not.toBeInTheDocument();
});
it("does not confuse an earlier success with an attempted save that has no receipt", () => {
  render(<Status task={task} attempted event={null} />);
  expect(screen.getByText("Save not yet confirmed")).toBeVisible();
  expect(screen.queryByText("Saved to NXT")).not.toBeInTheDocument();
});
it("does not claim a send attempt was unsent just because its saved draft has not updated yet", () => {
  render(<Status task={task} attempted send event={{ ...event, state: "draft" }} />);
  expect(screen.getByText("NXT save not yet confirmed")).toBeVisible();
  expect(screen.queryByText("Draft saved - not sent to NXT")).not.toBeInTheDocument();
  expect(screen.queryByText("Saved to NXT")).not.toBeInTheDocument();
});
it("only shows saving while a request is actually running", () => {
  const view = render(<Status task={task} attempted busy event={event} />);
  expect(screen.getByText("Saving to NXT...")).toBeVisible();
  expect(screen.queryByText(/^Confirmed /)).not.toBeInTheDocument();
  view.rerender(<Status task={task} attempted event={{ ...event, state: "review" }} />);
  expect(screen.getByText("NXT save not yet confirmed")).toBeVisible();
});
it("keeps an older unresolved save visible without hiding the newest confirmation", () => {
  const pending = { id: "older", state: "review" };
  expect(outreachPendingEvent([event, pending])).toBe(pending);
  expect(outreachPendingEvent([event])).toBeNull();
  render(<Status task={{ events: [event, pending] }} />);
  expect(screen.getByText("Saved to NXT")).toBeVisible();
  expect(screen.getByText("An earlier NXT save still needs checking. Please do not enter it again.")).toBeVisible();
});
it("shows an older draft separately from the latest confirmed save", () => {
  render(<Status task={{ events: [event, { id: "older", state: "draft" }] }} />);
  expect(screen.getByText("Saved to NXT")).toBeVisible();
  expect(screen.getByText("An earlier activity is still a draft and has not been sent to NXT.")).toBeVisible();
});
it("does not imply there are no unrelated actions in NXT for a new assignment", () => {
  render(<Status task={{ events: [] }} />);
  expect(screen.getByText("No outreach saved here yet")).toBeVisible();
});
it("distinguishes no outreach needed from an older NXT save", () => {
  render(<Status task={{ ...task, noActionNeeded: { reason: "Handled elsewhere" } }} />);
  expect(screen.getByText("No outreach needed")).toBeVisible();
  expect(screen.getByText(/No NXT action was created for this decision/)).toBeVisible();
  expect(screen.queryByText("Saved to NXT")).not.toBeInTheDocument();
  expect(screen.queryByText(/^Confirmed /)).not.toBeInTheDocument();
});
it("does not invent times or call the original action's date a save time", () => {
  expect(outreachConfirmationTime({ ...event, confirmedAt: null })).toBeNull();
  expect(outreachConfirmationTime({ ...event, confirmedAt: "bad" })).toBeNull();
  expect(outreachConfirmationTime({ ...event, state: "draft" })).toBeNull();
});
it.each([{}, { attempted: true, busy: true }, { attempted: true, event }])("never claims a practice action was saved to NXT", props => {
  render(<Status task={task} practice {...props} />);
  expect(screen.getByText("No real NXT action is created in practice.")).toBeVisible();
  expect(screen.queryByText("Saved to NXT")).not.toBeInTheDocument();
  expect(screen.queryByText(/^Confirmed /)).not.toBeInTheDocument();
});
