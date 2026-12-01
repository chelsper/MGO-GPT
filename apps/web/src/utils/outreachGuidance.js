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
export const INSTRUCTIONS_OUTLINE = `Purpose
Thank the constituent for their support and discuss their plans and appropriate next steps for this project.

Before contacting
Read the person's outreach details below. Check current NXT contact preferences, recent activity, and relevant pledge information. Coordinate with other staff to avoid duplicate outreach.

During the conversation
Use the person-specific talking points. Listen, answer questions, and agree on an appropriate next step. Do not assume an unpaid pledge balance is current without checking NXT.

After contacting
Record what actually happened, the interaction date, notes, and any follow-up date. Save and submit the NXT action when appropriate. If an NXT update is uncertain, verify the existing action rather than submitting another one.

If no outreach is needed
Choose No action needed (app only) and explain why. This does not record a call or create an NXT action.`;
