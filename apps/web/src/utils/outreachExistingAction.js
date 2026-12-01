import { OUTREACH_OUTCOMES, outreachUuid, outreachVersion } from "./projectOutreach";
import { projectConstituentId } from "./projectProspecting";
import { validActionDate } from "./actionEntryOptions";

export function validateExistingActionTarget(body) {
  if (!outreachUuid(body.taskId) || !outreachVersion(body.version) ||
      !outreachVersion(body.settingsVersion) || typeof body.snapshotAt !== "string")
    return "Reload the assignment before checking an existing action.";
  return null;
}

export function validateExistingActionRequest(body, linking = false) {
  const error = validateExistingActionTarget(body);
  if (error) return error;
  if (!projectConstituentId(body.actionId) || projectConstituentId(body.actionId) !== body.actionId)
    return "Enter the NXT action system record ID, not the constituent ID.";
  if (!linking) return null;
  if (!outreachUuid(body.eventId) || !/^[a-f0-9]{64}$/.test(body.fingerprint || ""))
    return "Check the existing NXT action before linking it.";
  if (!Object.hasOwn(OUTREACH_OUTCOMES, body.outcome)) return "Choose what happened during the recorded interaction.";
  if (!["complete", "follow_up"].includes(body.stage)) return "Choose whether this assignment needs follow-up.";
  if (body.stage === "follow_up" ? !validActionDate(body.nextDate) : body.nextDate !== "")
    return "Choose a follow-up date, or clear it when outreach is complete.";
  if (body.confirm !== true) return "Confirm this existing interaction belongs to this project.";
  return null;
}

// Recovery checks persisted identity and intent, never just a successful HTTP response.
export function verifiedExistingLink(saved, attempt) {
  if (!attempt) return false;
  const task = saved?.tasks.find(item => item.id === attempt.taskId);
  const event = task?.events.find(item => item.id === attempt.eventId);
  return !!event && task.assigneeId === saved.viewerId && task.version === attempt.version + 1 &&
    task.stage === attempt.stage && (attempt.stage !== "follow_up" || task.dueDate === attempt.nextDate) &&
    event.actorId === saved.viewerId && event.state === "confirmed" && event.actionId === attempt.actionId &&
    event.result?.source === "nxt_existing" && event.result.fingerprint === attempt.fingerprint &&
    ["eventId", "taskId", "version", "outcome", "stage", "nextDate"].every(key => event.result[key] === attempt[key]);
}
