import { validActionDate } from "@/utils/actionEntryOptions";
import { noActionNeeded, OUTREACH_OUTCOMES } from "@/utils/projectOutreach";
import { outreachEventStatus } from "@/utils/outreachStatus";
import styles from "./projectOutreach.module.css";

function formatDate(value) {
  return validActionDate(value)
    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`))
    : "Date not available";
}

function recentEvents(events) {
  const seen = new Set();
  return events.filter(event => {
    if (!event?.id || !event.result || seen.has(event.id)) return false;
    seen.add(event.id);
    return true;
  }).sort((a, b) => {
    const day = event => validActionDate(event.result.actionDate) ? event.result.actionDate : "";
    const time = event => Number.isFinite(Date.parse(event.createdAt)) ? Date.parse(event.createdAt) : 0;
    return day(b).localeCompare(day(a)) || time(b) - time(a);
  });
}

function statusLabel(event, practice) {
  const status = outreachEventStatus(event);
  if (!practice) return status.key === "verification" ? "NXT confirmation needs checking" : status.label;
  return { draft: "Saved in practice only", confirmed: "Practice submission simulated", linked: "Example action linked",
    verification: "Practice confirmation needs checking" }[status.key];
}

export default function OutreachRecentHistory({ task, today, practice = false, showHistory = true }) {
  const events = recentEvents(task.events || []);
  if (!events.length) return null;
  const followUp = task.stage === "follow_up" && !task.removed && !noActionNeeded(task);
  const pending = events.some(event => outreachEventStatus(event).key === "verification");
  function openHistory(event) {
    const history = event.currentTarget.closest("article")?.querySelector("[data-outreach-history]");
    if (!history) return;
    history.open = true;
    history.scrollIntoView({ block: "start" });
    history.querySelector("summary")?.focus({ preventScroll: true });
  }
  return <section className={styles.recentOutreach} aria-label="Recent outreach">
    <div className={styles.heading}>
      <h4>Recent outreach</h4>
      <small>{events.length} saved {events.length === 1 ? "activity" : "activities"} in {practice ? "practice" : "this project"}</small>
    </div>
    {followUp && <p className={styles.nextFollowUp}>
      <strong>Next follow-up: {formatDate(task.dueDate)}</strong>
      {validActionDate(task.dueDate) && validActionDate(today) && task.dueDate <= today &&
        <span> / {task.dueDate < today ? "Overdue" : "Due today"}</span>}
    </p>}
    <ol className={styles.recentOutreachList} aria-label="Latest outreach activities">
      {events.slice(0, 3).map(event => <li key={event.id}>
        <div><time dateTime={validActionDate(event.result.actionDate) ? event.result.actionDate : undefined}>{formatDate(event.result.actionDate)}</time>
          {" / "}<strong>{Object.hasOwn(OUTREACH_OUTCOMES, event.result.outcome) ? OUTREACH_OUTCOMES[event.result.outcome] : "Outreach recorded"}</strong></div>
        <small>{event.actorName || "Staff member"} / {statusLabel(event, practice)}</small>
      </li>)}
    </ol>
    {pending && <p className={styles.help}>Check the saved NXT status below before submitting another action.{practice ? " This is a practice simulation." : ""}</p>}
    <div className={styles.recentHistoryFooter}>
      <small>{events.length > 3 ? "Showing the latest 3 activities. " : ""}Newest interaction first.</small>
      {showHistory && <button type="button" onClick={openHistory}>View notes &amp; full history</button>}
    </div>
  </section>;
}
