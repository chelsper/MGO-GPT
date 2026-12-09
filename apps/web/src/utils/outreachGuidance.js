export const GUIDANCE_FIELDS = [
  { key: "objective", label: "Outreach objective", maxLength: 300, placeholder: "What should the caller try to accomplish?" },
  { key: "talkingPoints", label: "Talking points & background", maxLength: 4000, placeholder: "Relevant context, topics to discuss, coordination with other staff, or topics to avoid" },
  { key: "nextStep", label: "Suggested ask / next step", maxLength: 1000, placeholder: "An appropriate question, invitation, or follow-up to discuss" },
];
export const emptyGuidance = () => Object.fromEntries(GUIDANCE_FIELDS.map(({key}) => [key, ""]));
export const guidanceText = value => Object.fromEntries(GUIDANCE_FIELDS.map(({key}) => [key, value?.[key] || ""]));
export const hasOutreachGuidance = value => GUIDANCE_FIELDS.some(({key}) => !!value?.[key]?.trim());
export function validateOutreachGuidance(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    Object.keys(value).some(key => !GUIDANCE_FIELDS.some(field => field.key === key)))
    return "Choose valid outreach details.";
  for (const field of GUIDANCE_FIELDS) {
    if (typeof value[field.key] !== "string" || value[field.key].length > field.maxLength)
      return `${field.label} must be ${field.maxLength.toLocaleString("en-US")} characters or fewer.`;
  }
  return null;
}
export const normalizeGuidance = value => Object.fromEntries(GUIDANCE_FIELDS.map(({key}) => [key, value[key].trim()]));
export const sameGuidance = (a, b) => GUIDANCE_FIELDS.every(({key}) => (a?.[key] || "") === (b?.[key] || ""));
export const matchesGuidanceFilter = (task, filter) => filter === "all" ||
  (!!task && (filter === "specific" ? hasOutreachGuidance(task.guidance) :
    filter === "shared" && !hasOutreachGuidance(task.guidance)));
export const canPrepareGuidance = task => !!task && task.inCurrentQuery === true &&
  task.assigneeAvailable === true && task.stage !== "complete" && !task.noActionNeeded &&
  !hasOutreachGuidance(task.guidance);
// Keep the manager's original selection; a reload must not silently add people.
export function nextGuidanceTask(tasks, remainingIds) {
  const eligible = new Map(tasks.filter(canPrepareGuidance).map(task => [task.id, task]));
  return remainingIds.map(id => eligible.get(id)).find(Boolean) || null;
}

// Update only the known stock wording; retain custom manager instructions and
// specific contact restrictions verbatim. This does not rewrite saved guidance.
export function callerInstructionsText(instructions) {
  return (instructions || "").replace(
    "Review the giving, pledge, and last-contact details on each card, and check current contact preferences in NXT before calling.",
    "Review the donor briefing and notes for each person before calling.",
  ).replace(
    "Read Before you call and the notes for this person. Gift, pledge, and recent action details appear in the briefing. Check contact preferences in NXT and coordinate with other staff when needed.",
    "Read the donor briefing and the notes for this person. Gift, pledge, and recent action details appear in the briefing. Coordinate with other staff when needed.",
  ).replaceAll("Save & submit NXT action", "Save to NXT")
    .replaceAll("Save, submit & next", "Save to NXT")
    .replaceAll("Save outcome only", "Save draft (not sent to NXT)")
    .replaceAll("Save & next (local only)", "Save draft (not sent to NXT)");
}
export const INSTRUCTIONS_OUTLINE = `Purpose
Thank the constituent for their support and discuss their plans and appropriate next steps for this project.

Before contacting
Read the donor briefing and the notes for this person. Gift, pledge, and recent action details appear in the briefing. Coordinate with other staff when needed.

During the conversation
Use the talking points, listen, and agree on a next step. The list may not include very recent payments.

After contacting
Choose Record outreach, add your notes and any follow-up date, then choose Save to NXT. Look for Saved to NXT on the person's card. Save draft (not sent to NXT) keeps your notes here only. Choose Already recorded in NXT if you entered it there first. If confirmation is pending, check the saved action instead of entering it again.

If no outreach is needed
Choose No action needed (app only) and explain why. This does not record a call or create an NXT action.`;
