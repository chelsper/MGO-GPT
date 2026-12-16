import { validActionDate } from "./actionEntryOptions";
import { OUTREACH_OUTCOMES, noActionNeeded } from "./projectOutreach";
import { outreachCallQueue, isOutreachCallReady, compareOutreachCalls } from "./outreachCallQueue";

const easternDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});
export function outreachRecordedDay(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  const parts = Object.fromEntries(easternDay.formatToParts(new Date(value)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function outreachResumeQueue(saved, excludedIds = []) {
  const todayIds = outreachCallSummary(saved)?.today.map(({ task }) => task.id) || [];
  return outreachCallQueue(saved, [...excludedIds, ...todayIds]);
}

// Classification only: previews use the same saved list without receiving recording permission.
export function outreachCallerViews(saved, excludedIds = []) {
  const views = { ready: [], scheduled: [], activity: [], nxt: [], all: [] };
  if (!saved || !validActionDate(saved.today)) return views;
  const excluded = new Set(excludedIds);
  for (const task of saved.tasks) {
    const own = task.assigneeId === saved.viewerId;
    const ownPending = task.events.some(event => event.actorId === saved.viewerId && event.state !== "confirmed");
    if (!own && !ownPending) continue;
    views.all.push(task);
    const unfinished = task.events.some(event => event.state !== "confirmed");
    const available = !task.removed && task.inCurrentQuery && task.assigneeAvailable && validActionDate(task.dueDate);
    if (ownPending || (own && (unfinished || (!available && !task.removed && task.stage !== "complete")))) {
      views.nxt.push(task);
    } else if (own && task.qualificationOnly) {
      views.activity.push(task);
    } else if (own && available && task.stage === "follow_up" && task.dueDate > saved.today) {
      views.scheduled.push(task);
    } else if (!excluded.has(task.id) && isOutreachCallReady(task, saved.viewerId, saved.today) &&
      !task.events.some(event => event.actorId === saved.viewerId && outreachRecordedDay(event.createdAt) === saved.today)) {
      views.ready.push(task);
    } else if (own && (task.stage === "complete" || noActionNeeded(task) || task.events.some(event => event.state === "confirmed"))) {
      views.activity.push(task);
    }
  }
  views.ready.sort((a, b) => compareOutreachCalls(a, b, saved.today));
  views.scheduled.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return views;
}

// Count saved records, never a POST acknowledgement or an unsaved draft.
export function outreachCallSummary(saved) {
  if (!saved?.canRecord || !validActionDate(saved.today)) return null;
  const seen = new Set();
  const events = saved.tasks.flatMap(task => task.events
    .filter(event => {
      if (event.actorId !== saved.viewerId || seen.has(event.id)) return false;
      seen.add(event.id);
      return true;
    })
    .map(event => ({ task, event })))
    .sort((a, b) => (Date.parse(b.event.createdAt) || 0) - (Date.parse(a.event.createdAt) || 0) || a.event.id.localeCompare(b.event.id));
  const today = events.filter(({ event }) => outreachRecordedDay(event.createdAt) === saved.today);
  const latest = new Map();
  for (const entry of today) if (!latest.has(entry.task.id)) latest.set(entry.task.id, entry);
  const outcomes = Object.fromEntries(Object.keys(OUTREACH_OUTCOMES).map(key => [key, 0]));
  for (const { event } of latest.values()) if (Object.hasOwn(outcomes, event.result.outcome)) outcomes[event.result.outcome]++;
  const statusCounts = entries => ({
    confirmed: entries.filter(({ event }) => event.state === "confirmed").length,
    draft: entries.filter(({ event }) => event.state === "draft").length,
    verification: entries.filter(({ event }) => !["draft", "confirmed"].includes(event.state)).length,
  });
  return {
    today, people: latest.size, outcomes, statuses: statusCounts(today),
    followUps: [...latest.values()].filter(({ event }) => event.result.stage === "follow_up").length,
    unfinished: events.filter(({ event }) => event.state !== "confirmed"),
    hasHistory: events.length > 0,
  };
}
