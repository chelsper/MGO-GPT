import { OUTREACH_EVENT_STATUSES, outreachConfirmationTime, outreachEventStatus, outreachPendingEvent } from "@/utils/outreachStatus";
import { noActionNeeded } from "@/utils/projectOutreach";
import { validActionDate } from "@/utils/actionEntryOptions";
import { briefingDate } from "@/utils/outreachBriefing";
import styles from "./projectOutreach.module.css";

export default function OutreachSaveStatus({ task, event, attempted = false, busy = false, send = true, practice = false }) {
  const selected = attempted ? event : task.events?.find(item => item?.id);
  const closed = !attempted && noActionNeeded(task);
  const status = !closed && selected && (attempted && send && selected.state === "draft"
    ? OUTREACH_EVENT_STATUSES.verification : outreachEventStatus(selected));
  const earlier = outreachPendingEvent(task.events?.filter(item => item?.id !== selected?.id));
  let label = closed ? "No outreach needed" : "No outreach saved here yet";
  let description = closed ? "Your reason is saved here. No NXT action was created for this decision." : "Choose what happened, then save your call.";
  let tone = "neutral";
  if (task.qualificationOnly && !selected) {
    label = "Qualification recorded";
    description = "This is a relationship decision, not a saved call. Check past contact before calling again.";
  }
  if (status) { label = status.label; description = status.description; tone = status.key === "verification" ? "waiting" : status.key === "draft" ? "neutral" : "confirmed"; }
  if (attempted && !selected) { label = "Save not yet confirmed"; description = "Please check the saved work before trying again. Do not enter this action again."; tone = "waiting"; }
  if (busy && attempted) { label = send ? "Saving to NXT..." : "Saving your draft..."; description = "Please wait. You do not need to press Save again."; tone = "waiting"; }
  if (practice) {
    label = busy && attempted ? "Saving practice result..." : status || closed ? "Practice result saved" : "Practice only";
    description = "No real NXT action is created in practice.";
    tone = "neutral";
  }
  const time = !practice && !busy && !closed && outreachConfirmationTime(selected);
  // A follow-up is on the app's call list, not a separate planned NXT action.
  const confirmed = !practice && !busy && !closed && !task.removed && status && ["confirmed", "linked"].includes(status.key);
  const followUp = confirmed && task.stage === "follow_up" && validActionDate(task.dueDate);
  return <section className={styles.saveStatus} data-tone={tone} aria-label="NXT save status">
    <strong>{label}</strong><p>{description}</p>
    {!busy && !closed && selected?.result?.interactionType && <p>Action type: {selected.result.interactionType}</p>}
    {followUp && <p>Follow-up on your call list: <strong>{briefingDate(task.dueDate)}</strong></p>}
    {confirmed && task.stage === "complete" && <p>This outreach is complete.</p>}
    {time && <small>Confirmed {time}</small>}
    {!practice && !busy && earlier && <p className={styles.earlierSave}>{earlier.state === "draft"
      ? "An earlier activity is still a draft and has not been sent to NXT."
      : "An earlier NXT save still needs checking. Please do not enter it again."}</p>}
  </section>;
}
