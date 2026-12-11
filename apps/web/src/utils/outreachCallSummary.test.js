import { expect, it } from "vitest";
import { outreachCallSummary, outreachRecordedDay, outreachResumeQueue, outreachCallerViews } from "./outreachCallSummary";
import { saved, result } from "../../test/fixtures/projectOutreach";

const event = (id, patch = {}) => ({ id, actorId: saved.viewerId, createdAt: "2026-11-20T15:00:00Z", state: "draft", result, ...patch });
const data = events => ({ ...saved, tasks: [{ ...saved.tasks[0], events }] });
it.each([
  ["2026-11-20T04:59:59Z", "2026-11-19"],
  ["2026-11-20T05:00:00Z", "2026-11-20"],
  ["2026-07-02T03:59:59Z", "2026-07-01"],
  ["2026-07-02T04:00:00Z", "2026-07-02"],
  [null, null], ["invalid", null],
])("dates recorded outcomes in Eastern time: %s", (input, expected) => {
  expect(outreachRecordedDay(input)).toBe(expected);
});
it("uses saved creation dates, not interaction dates, with exact actor scoping and unique event IDs", () => {
  const first = event("1", { result: { ...result, actionDate: "2026-10-01" } });
  const summary = outreachCallSummary(data([first, first,
    event("2", { actorId: 9 }),
    event("3", { createdAt: "2026-11-19T12:00:00Z" }),
    event("4", { createdAt: null }),
  ]));
  expect(summary.people).toBe(1);
  expect(summary.today.map(({event}) => event.id)).toEqual(["1"]);
  expect(summary.unfinished).toHaveLength(3);
  expect(summary.statuses).toEqual({ confirmed: 0, draft: 1, verification: 0 });
});
it("uses the latest outcome per person while counting all actions and retaining earlier unfinished records", () => {
  const state = data([
    event("1", { createdAt: "2026-11-20T14:00:00Z", state: "confirmed" }),
    event("2", { result: { ...result, outcome: "voicemail", stage: "follow_up", nextDate: "2026-11-25" } }),
    event("3", { createdAt: "2026-11-19T12:00:00Z", state: "review" }),
  ]);
  state.tasks.push({ ...state.tasks[0], id: "other", events: [event("4", { state: "processing" })] });
  const summary = outreachCallSummary(state);
  expect(summary.people).toBe(2);
  expect(summary.outcomes.reached).toBe(1);
  expect(summary.outcomes.voicemail).toBe(1);
  expect(summary.followUps).toBe(1);
  expect(summary.statuses).toEqual({ confirmed: 1, draft: 1, verification: 1 });
  expect(summary.unfinished).toHaveLength(3);
});
it("keeps authored outcomes after reassignment without including the new caller's actions", () => {
  const state = data([event("1"), event("2", { actorId: 9 })]);
  state.tasks[0].assigneeId = 9;
  expect(outreachCallSummary(state).today).toHaveLength(1);
  expect(outreachResumeQueue(state)).toEqual([]);
});
it("does not show personal summaries without recording permission or a valid saved date", () => {
  expect(outreachCallSummary(null)).toBeNull();
  expect(outreachCallSummary({ ...data([event("1")]), canRecord: false })).toBeNull();
  expect(outreachCallSummary({ ...saved, today: "bad" })).toBeNull();
});
it("reconstructs a safe resume queue without repeating today's recorded calls, including same-day follow-ups", () => {
  const state = data([event("1")]);
  state.tasks[0].stage = "follow_up";
  state.tasks[0].dueDate = state.today;
  expect(outreachResumeQueue(state)).toEqual([]);
  const later = { ...state, today: "2026-11-21" };
  expect(outreachResumeQueue(later).map(t => t.id)).toEqual([state.tasks[0].id]);
  expect(outreachResumeQueue(later, [state.tasks[0].id])).toEqual([]);
  state.tasks[0].events[0].state = "review";
  expect(outreachResumeQueue(later)).toEqual([]);
});
it("keeps completed, future, unavailable, other-caller, and removed assignments out of resume", () => {
  for (const patch of [{ stage: "complete" }, { stage: "follow_up", dueDate: "2026-12-31" }, { assigneeAvailable: false }, { assigneeId: 9 }, { inCurrentQuery: false }]) {
    expect(outreachResumeQueue({ ...saved, tasks: [{ ...saved.tasks[0], ...patch }] })).toEqual([]);
  }
});

const task = (id, patch = {}) => ({ ...saved.tasks[0], id, name: id, events: [], ...patch });
it("separates ready calls, scheduled follow-ups, completed work, and no-action decisions", () => {
  const state = { ...saved, tasks: [task("new"), task("due", { dueDate: saved.today }),
    task("late", { stage: "follow_up", dueDate: "2026-11-19" }),
    task("later", { stage: "follow_up", dueDate: "2026-11-25" }),
    task("done", { stage: "complete", events: [event("done", { state: "confirmed" })] }),
    task("no-call", { stage: "complete", noActionNeeded: { reason: "Handled elsewhere" } }),
    task("called-today", { stage: "follow_up", dueDate: saved.today, events: [event("today", { state: "confirmed" })] })] };
  const views = outreachCallerViews(state);
  expect(views.ready.map(t => t.id)).toEqual(["late", "due", "new"]);
  expect(views.scheduled.map(t => t.id)).toEqual(["later"]);
  expect(views.activity.map(t => t.id)).toEqual(["done", "no-call", "called-today"]);
  expect(views.nxt).toEqual([]);
  expect(new Set([...views.ready, ...views.scheduled, ...views.activity].map(t => t.id)).size).toBe(state.tasks.length);
});
it.each(["draft", "processing", "review", "unknown"])("keeps %s saves separate, even behind a newer successful save", state => {
  const views = outreachCallerViews({ ...saved, tasks: [task("saved", { stage: "follow_up", dueDate: "2026-11-25",
    events: [event("new", { state: "confirmed" }), event("old", { state, createdAt: "2026-11-01T12:00:00Z" })] })] });
  expect(views.nxt.map(t => t.id)).toEqual(["saved"]);
  expect([...views.ready, ...views.scheduled, ...views.activity]).toEqual([]);
});
it("keeps only the viewer's unfinished work reachable after removal or reassignment", () => {
  const views = outreachCallerViews({ ...saved, tasks: [
    task("reassigned", { assigneeId: 9, events: [event("own")] }),
    task("removed", { removed: { reason: "No longer assigned" }, events: [event("own-removed")] }),
    task("other", { assigneeId: 9, events: [event("other", { actorId: 9 })] }),
    task("old-other", { assigneeId: 9, events: [event("old-own", { state: "confirmed" })] }),
  ] });
  expect(views.nxt.map(t => t.id)).toEqual(["reassigned", "removed"]);
  expect(views.all.map(t => t.id)).toEqual(["reassigned", "removed"]);
  expect(views.ready).toEqual([]);
});
it("flags unavailable and invalid-date open assignments rather than hiding them in the ready count", () => {
  const views = outreachCallerViews({ ...saved, tasks: [task("query", { inCurrentQuery: false }),
    task("caller", { assigneeAvailable: false }), task("date", { dueDate: "bad" })] });
  expect(views.ready).toEqual([]);
  expect(views.nxt.map(t => t.id)).toEqual(["query", "caller", "date"]);
});
it("uses the current follow-up date, moves it to ready on the due day, and keeps read-only previews accurate", () => {
  const state = { ...saved, canRecord: false, tasks: [task("later", { stage: "follow_up", dueDate: "2026-11-21",
    events: [event("call", { state: "confirmed", result: { ...result, nextDate: "2026-11-22" } })] })] };
  expect(outreachCallerViews(state).scheduled.map(t => t.id)).toEqual(["later"]);
  expect(outreachCallerViews({ ...state, today: "2026-11-21" }).ready.map(t => t.id)).toEqual(["later"]);
  expect(outreachResumeQueue(state)).toEqual([]);
  expect(state.canRecord).toBe(false);
});
it("does not turn session exclusions or missing dates into completed work", () => {
  const state = { ...saved, tasks: [task("new")] };
  const views = outreachCallerViews(state, ["new"]);
  expect(views.ready).toEqual([]); expect(views.activity).toEqual([]);
  expect(views.all).toHaveLength(1);
  expect(outreachCallerViews({ ...state, today: "bad" }).ready).toEqual([]);
  expect(state.tasks[0].stage).toBe("not_started");
});
