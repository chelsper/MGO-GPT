export const OUTREACH_EVENT_STATUSES = Object.freeze({
  draft: Object.freeze({
    key: "draft",
    label: "Draft saved - not sent to NXT",
    description: "Your notes are saved here. Choose Save to NXT when you are ready.",
  }),
  confirmed: Object.freeze({
    key: "confirmed",
    label: "Saved to NXT",
    description: "Your action is saved in NXT. You do not need to enter it again.",
  }),
  linked: Object.freeze({
    key: "linked",
    label: "Already in NXT",
    description: "Your existing NXT action is connected to this assignment. No duplicate was created.",
  }),
  verification: Object.freeze({
    key: "verification",
    label: "NXT save not yet confirmed",
    description: "Your notes are saved here, but we have not confirmed the NXT action. Please do not enter it again.",
  }),
});

// A source marker alone is not confirmation that an existing-action link saved.
export function outreachEventStatus(event) {
  if (event?.state === "confirmed")
    return OUTREACH_EVENT_STATUSES[event.result?.source === "nxt_existing" ? "linked" : "confirmed"];
  return OUTREACH_EVENT_STATUSES[event?.state === "draft" ? "draft" : "verification"];
}

export function outreachEventNotice(event, detail) {
  const status = outreachEventStatus(event);
  if (typeof detail === "string" && detail.trim()) {
    const message = detail.trim();
    return message.startsWith(`${status.label}.`) ? message : `${status.label}. ${message}`;
  }
  return `${status.label}. ${status.description}`;
}

export function outreachConfirmationTime(event) {
  const date = new Date(event?.confirmedAt);
  if (event?.state !== "confirmed" || !event.confirmedAt || !Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZone: "America/New_York", timeZoneName: "short" }).format(date);
}

// An older unfinished save must not disappear behind a newer successful action.
export function outreachPendingEvent(events = []) {
  const available = events.filter(event => event?.id);
  return available.find(event => !["draft", "confirmed"].includes(event.state)) ||
    available.find(event => event.state === "draft") || null;
}
