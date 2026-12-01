export const OUTREACH_EVENT_STATUSES = Object.freeze({
  draft: Object.freeze({
    key: "draft",
    label: "Saved in app only",
    description: "Your outcome is saved. No NXT action has been submitted for it.",
  }),
  confirmed: Object.freeze({
    key: "confirmed",
    label: "Confirmed in NXT",
    description: "The NXT action is confirmed. Nothing was sent to the constituent.",
  }),
  linked: Object.freeze({
    key: "linked",
    label: "Existing NXT action linked",
    description: "No new NXT action was created. Nothing was sent to the constituent.",
  }),
  verification: Object.freeze({
    key: "verification",
    label: "Needs NXT verification",
    description: "An action may already exist in NXT. Verify the existing action; do not submit a replacement.",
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
