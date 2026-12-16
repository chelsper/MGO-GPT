import { validActionDate } from "./actionEntryOptions";
import { noActionNeeded } from "./projectOutreach";

export function outreachCallPriority(task, today) {
  if (task.stage === "follow_up" && task.dueDate < today) return 0;
  if (task.dueDate <= today) return 1;
  return 2;
}

export function outreachCallLabel(task, today) {
  if (noActionNeeded(task)) return "No action needed (app only)";
  if (task.stage === "complete") return "Outreach complete";
  if (task.poolId && task.stage === "not_started") return "Not started";
  if (outreachCallPriority(task, today) === 0) return "Overdue follow-up";
  if (task.dueDate < today) return "Overdue assignment";
  if (task.dueDate === today) return "Due today";
  return "Not started";
}

// Saved data only. Pending NXT paperwork never makes a completed call due again.
export function isOutreachCallReady(task, viewerId, today) {
  return task.assigneeId === viewerId && task.assigneeAvailable && !task.removed && task.inCurrentQuery &&
    validActionDate(task.dueDate) && (task.stage === "not_started" ||
      (task.stage === "follow_up" && task.dueDate <= today)) &&
    !task.events.some(event => ["processing", "review"].includes(event.state));
}

export function compareOutreachCalls(a, b, today) {
  return outreachCallPriority(a, today) - outreachCallPriority(b, today) ||
    a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

export function outreachCallQueue(saved, handledIds = []) {
  if (!saved?.canRecord || !validActionDate(saved.today)) return [];
  const handled = new Set(handledIds);
  return saved.tasks
    .filter(task => !handled.has(task.id) && isOutreachCallReady(task, saved.viewerId, saved.today))
    .sort((a, b) => compareOutreachCalls(a, b, saved.today));
}

// Confirm the exact immutable result, not just a successful POST response.
export function recordedCallOutcome(saved, attempt) {
  if (!attempt) return null;
  const result = attempt.result;
  const event = saved?.tasks
    .find((task) => task.id === result.taskId)
    ?.events.find((event) => event.id === result.eventId);
  if (!event || event.actorId !== saved.viewerId) return null;
  const fields = [
    "eventId",
    "taskId",
    "version",
    "outcome",
    "interactionType",
    "actionDate",
    "stage",
    "nextDate",
    "contactReviewed",
    "outcomeConfirmed",
  ];
  if (
    fields.some((key) => event.result?.[key] !== result[key]) ||
    event.result?.notes !== result.notes.trim()
  )
    return null;
  return event;
}

export function canAdvanceCall(saved, attempt) {
  const event = recordedCallOutcome(saved, attempt);
  return (
    !!event &&
    (event.state === "confirmed" || (!attempt.send && event.state === "draft"))
  );
}
