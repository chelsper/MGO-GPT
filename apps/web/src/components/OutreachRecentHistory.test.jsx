import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import History from "./OutreachRecentHistory";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const entry = (id, date, outcome = "no_answer", state = "confirmed", source) => ({
  id, actorName: "Fictional Caller", state, createdAt: "2026-12-03T20:00:00Z",
  result: { actionDate: date, outcome, source, notes: "Full fictional notes" },
});
const task = events => ({ events, stage: "follow_up", dueDate: "2026-12-10" });

it("keeps new assignments uncluttered and never invents an attempted call", () => {
  const { container } = render(<History task={task([])} today="2026-12-03" />);
  expect(container).toBeEmptyDOMElement();
});
it("shows only the latest three interaction dates, not when backdated entries were saved", () => {
  const events = [entry("old","2026-11-01"),entry("middle","2026-12-01","voicemail","draft"),
    entry("latest","2026-12-03","reached","confirmed","nxt_existing"),entry("second","2026-12-02","no_answer","review")];
  render(<History task={task(events)} today="2026-12-03" />);
  const rows = screen.getAllByRole("listitem");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent("Dec 3, 2026 / Reached");
  expect(rows[1]).toHaveTextContent("Dec 2, 2026 / No answer");
  expect(rows[2]).toHaveTextContent("Saved in app only");
  expect(screen.getByText("4 saved activities in this project")).toBeVisible();
  expect(screen.getByText(/Next follow-up: Dec 10, 2026/)).toBeVisible();
  expect(screen.getByText(/Existing NXT action linked/)).toBeVisible();
  expect(screen.getByText(/NXT confirmation needs checking/)).toBeVisible();
  expect(screen.queryByText(/Full fictional notes/)).not.toBeInTheDocument();
  expect(events[0].id).toBe("old");
});
it("deduplicates event IDs and uses the saved time only to break same-day ties", () => {
  const older = {...entry("older","2026-12-03","voicemail"),createdAt:"2026-12-03T10:00:00Z"};
  const newer = entry("newer","2026-12-03","no_answer");
  render(<History task={task([older,newer,newer,null])} today="2026-12-03" />);
  expect(screen.getByText("2 saved activities in this project")).toBeVisible();
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("No answer");
});
it.each([["2026-12-02","Overdue"],["2026-12-03","Due today"]])("shows current follow-up status for %s", (dueDate,label) => {
  render(<History task={{...task([entry("one","2026-12-01")]),dueDate}} today="2026-12-03" />);
  expect(screen.getByText(new RegExp(label))).toBeVisible();
});
it.each([{stage:"complete"},{removed:{reason:"Reassigned"}},{stage:"complete",noActionNeeded:{reason:"Handled elsewhere"}}])(
  "does not present an old follow-up as outstanding for a closed or removed assignment", patch => {
    render(<History task={{...task([entry("one","2026-12-01")]),...patch}} today="2026-12-03" />);
    expect(screen.queryByText(/Next follow-up/)).not.toBeInTheDocument();
  });
it("shows unknown dates and states conservatively, including older unresolved events outside the latest three", () => {
  render(<History task={task([entry("one","2026-12-03"),entry("two","2026-12-02"),entry("three","2026-12-01"),entry("older","bad","unknown","unknown")])} today="2026-12-03" />);
  expect(screen.getByText(/Check the saved NXT status below/)).toBeVisible();
  cleanup();
  render(<History task={task([entry("older","bad","unknown","unknown")])} today="2026-12-03" />);
  expect(screen.getByText("Date not available")).toBeVisible();
  expect(screen.getByText("Outreach recorded")).toBeVisible();
});
it("does not claim simulated results were written to NXT", () => {
  render(<History practice task={task([entry("one","2026-12-03"),entry("two","2026-12-02","voicemail","draft"),entry("three","2026-12-01","reached","confirmed","nxt_existing")])} today="2026-12-03" />);
  expect(screen.getByText("3 saved activities in practice")).toBeVisible();
  expect(screen.getByText(/Practice submission simulated/)).toBeVisible();
  expect(screen.getByText(/Saved in practice only/)).toBeVisible();
  expect(screen.getByText(/Example action linked/)).toBeVisible();
  expect(screen.queryByText(/Confirmed in NXT|Existing NXT action linked/)).not.toBeInTheDocument();
});
it("opens and focuses only this person's full history without recording or fetching", () => {
  const scroll = vi.fn();
  const fetch = vi.spyOn(globalThis,"fetch");
  render(<><article><History task={task([entry("one","2026-12-03")])} today="2026-12-03" />
    <details data-outreach-history><summary>One saved activity</summary><p>Full notes</p></details></article>
    <article><details data-outreach-history><summary>Someone else's notes</summary></details></article></>);
  screen.getByText("One saved activity").closest("details").scrollIntoView = scroll;
  fireEvent.click(screen.getByRole("button",{name:"View notes & full history"}));
  expect(screen.getByText("Full notes")).toBeVisible();
  expect(screen.getByText("One saved activity")).toHaveFocus();
  expect(screen.getByText("Someone else's notes").closest("details")).not.toHaveAttribute("open");
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});
it("does not offer a history jump when the only record is already in the verification panel", () => {
  render(<History task={task([entry("one","2026-12-03","no_answer","review")])} today="2026-12-03" showHistory={false} />);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(within(screen.getByRole("region",{name:"Recent outreach"})).getByRole("listitem")).toBeVisible();
});
