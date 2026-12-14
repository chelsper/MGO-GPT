import { validActionDate, INTERACTION_TYPES } from "./actionEntryOptions";
import { outreachContactMappings } from "./outreachContacts";
import {
  projectConstituentId,
  projectIdentity,
  projectProspectRows,
} from "./projectProspecting";

export const OUTREACH_OUTCOMES = Object.freeze({
  reached: "Reached",
  voicemail: "Left voicemail",
  no_answer: "No answer",
  follow_up: "Follow-up needed",
  declined: "Declined",
  contact_issue: "Contact information needs correction",
});
export const OUTREACH_LIMIT = 100;
export const OUTREACH_DISPOSITION_LIMIT = 2000;
export const OUTREACH_NO_ACTION_REASONS = Object.freeze({
  handled: "Already handled",
  duplicate: "Duplicate outreach",
  another_team: "Assigned to another team",
  not_appropriate: "Not appropriate now",
  other: "Other",
});
export function outreachDispositionReason(code, notes = "") {
  if (typeof code !== "string" || !Object.hasOwn(OUTREACH_NO_ACTION_REASONS, code))
    return { reason: "", error: "Choose a reason before saving." };
  if (typeof notes !== "string")
    return { reason: "", error: "Enter notes as text." };
  const details = notes.trim();
  // Preserve the existing plain-text history and API contract for older closures.
  const reason = `${OUTREACH_NO_ACTION_REASONS[code]}${details ? `\n\n${details}` : ""}`;
  const error = code === "other" && !details
    ? "Explain why no action is needed when choosing Other."
    : reason.length > OUTREACH_DISPOSITION_LIMIT || notes.length > OUTREACH_DISPOSITION_LIMIT
      ? "Shorten the notes so the reason and notes together use 2,000 characters or fewer."
      : null;
  return { reason, error };
}
export const noActionNeeded = (task) => !!task?.noActionNeeded;
export const outreachTaskStatus = (task) => noActionNeeded(task) ? "no_action_needed" : task?.stage;
export function validateOutreachDisposition(body, reopen = false) {
  if (!plain(body) || !outreachUuid(body.taskId) || !outreachVersion(body.version))
    return "Reload this assignment before changing its status.";
  if (!reopen && (typeof body.reason !== "string" || !body.reason.trim() || body.reason.length > OUTREACH_DISPOSITION_LIMIT))
    return "Enter why no action is needed, up to 2,000 characters.";
  return null;
}
export const outreachUuid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const outreachVersion = (value) =>
  Number.isSafeInteger(value) && value >= 0;
const plain = (value) =>
  value && typeof value === "object" && !Array.isArray(value);

export function validateOutreachSettings(value, headers = []) {
  if (
    !plain(value) ||
    Object.keys(value).some(
      (k) =>
        ![
          "nameColumn",
          "phoneColumn",
          "alternatePhoneColumn",
          "emailColumn",
          "additionalContacts",
          "restrictionColumn",
          "deadline",
          "instructions",
          "interactionType",
          "showPledgeContext",
        ].includes(k),
    )
  )
    return "Choose valid outreach settings.";
  if (
    !value.nameColumn ||
    headers.filter((h) => h === value.nameColumn).length !== 1
  )
    return "Select the constituent name output column.";
  for (const key of ["phoneColumn", "restrictionColumn"]) {
    if (
      typeof value[key] !== "string" ||
      (value[key] && headers.filter((h) => h === value[key]).length !== 1)
    )
      return "Choose contact columns from the saved query output.";
  }
  for (const key of ["alternatePhoneColumn", "emailColumn"]) {
    if (value[key] !== undefined && (
      typeof value[key] !== "string" ||
      (value[key] && headers.filter((h) => h === value[key]).length !== 1)
    )) return "Choose optional contact columns from the saved query output.";
  }
  if (value.additionalContacts !== undefined) {
    if (!Array.isArray(value.additionalContacts) || value.additionalContacts.length > 10)
      return "Choose up to 10 additional contact columns.";
    const used = new Set([value.phoneColumn, value.alternatePhoneColumn, value.emailColumn].filter(Boolean));
    for (const contact of value.additionalContacts) {
      if (!plain(contact) || Object.keys(contact).some(k => !["column", "type", "label"].includes(k)) ||
          typeof contact.column !== "string" || !contact.column || headers.filter(h => h === contact.column).length !== 1 ||
          !["phone", "email"].includes(contact.type) || typeof contact.label !== "string" ||
          !contact.label.trim() || contact.label.length > 40 || /[\x00-\x1f\x7f]/.test(contact.label) || used.has(contact.column))
        return "Choose a distinct saved output column, contact type, and short label for each additional contact.";
      used.add(contact.column);
    }
  }
  if (!validActionDate(value.deadline)) return "Choose a project deadline.";
  if (
    typeof value.instructions !== "string" ||
    value.instructions.length > 2000
  )
    return "Instructions must be 2,000 characters or fewer.";
  if (!INTERACTION_TYPES.includes(value.interactionType))
    return "Choose an NXT action type.";
  if (value.showPledgeContext !== undefined && typeof value.showPledgeContext !== "boolean")
    return "Choose whether to show pledge reminders.";
  if (value.showPledgeContext && !outreachPledgeColumns(headers).length)
    return "Pledge reminders need matching installment balance and due-date output columns.";
  return null;
}

// Repeated single-row query fields must be paired within their exact gift and
// installment slot. Never pair aggregated dates with aggregated balances.
export function outreachPledgeColumns(headers = []) {
  return headers.flatMap((header, balance) => {
    const match = /^(Gifts \d+ \d+ Installments \d+ \d+) Installment Balance$/.exec(header);
    if (!match || headers.filter((h) => h === header).length !== 1) return [];
    const dueHeader = `${match[1]} Installment Date Due`;
    if (headers.filter((h) => h === dueHeader).length !== 1) return [];
    return [{ slot: match[1], balance, due: headers.indexOf(dueHeader) }];
  });
}

function installmentDate(value) {
  const text = String(value ?? "").trim();
  if (validActionDate(text)) return text;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const iso = `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  return validActionDate(iso) ? iso : null;
}

function installmentCents(value) {
  const text = String(value ?? "").trim();
  if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text.replace(/[$,]/g, "")) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function outreachPledgeContext(snapshot, source, settings, today) {
  const result = new Map();
  if (!settings || settings.showPledgeContext === false || !validActionDate(today) || !validActionDate(settings.deadline)) return result;
  const identity = projectIdentity(snapshot, source);
  if (identity.error) return result;
  const columns = outreachPledgeColumns(snapshot.headers);
  const people = new Map();
  snapshot.tableRows.forEach((row, rowIndex) => {
    const id = identity.rowIds[rowIndex];
    if (!id) return;
    if (!people.has(id)) people.set(id, new Map());
    const slots = people.get(id);
    for (const column of columns) {
      const rawBalance = String(row[column.balance] ?? "").trim();
      const rawDue = String(row[column.due] ?? "").trim();
      if (!rawBalance && !rawDue) continue;
      if (!slots.has(column.slot)) slots.set(column.slot, new Map());
      const date = installmentDate(rawDue);
      const cents = installmentCents(rawBalance);
      slots.get(column.slot).set(JSON.stringify([date ?? rawDue, cents ?? rawBalance]), { date, cents });
    }
  });
  for (const [id, slots] of people) {
    const context = { installments: [], needsReview: false };
    for (const [slot, values] of slots) {
      if (values.size !== 1) { context.needsReview = true; continue; }
      const { date, cents } = values.values().next().value;
      if (cents === 0) continue;
      if (!date || cents === null) { context.needsReview = true; continue; }
      if (date < today || date <= settings.deadline) {
        context.installments.push({ slot, date, cents, status: date < today ? "Past due" : date === today ? "Due today" : "Upcoming" });
      }
    }
    context.installments.sort((a, b) => a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot));
    if (context.installments.length || context.needsReview) result.set(id, context);
  }
  return result;
}

export function validateOutreachOutcome(body, today) {
  if (
    !plain(body) ||
    Object.keys(body).some(
      (k) =>
        ![
          "eventId",
          "taskId",
          "version",
          "outcome",
          "interactionType",
          "notes",
          "actionDate",
          "stage",
          "nextDate",
          "contactReviewed",
          "outcomeConfirmed",
        ].includes(k),
    )
  )
    return "Choose a valid outreach result.";
  if (
    !outreachUuid(body.eventId) ||
    !outreachUuid(body.taskId) ||
    !outreachVersion(body.version)
  )
    return "Reload this assignment before recording a result.";
  if (!Object.hasOwn(OUTREACH_OUTCOMES, body.outcome))
    return "Choose what happened.";
  // Older call forms omit the type and use the project's saved default.
  if (Object.hasOwn(body, "interactionType") && !INTERACTION_TYPES.includes(body.interactionType))
    return "Choose an NXT action type.";
  if (
    typeof body.notes !== "string" ||
    !body.notes.trim() ||
    body.notes.length > 4000
  )
    return "Enter notes, up to 4,000 characters.";
  if (!validActionDate(body.actionDate) || body.actionDate > today)
    return "Choose the actual interaction date, not a future date.";
  if (!["follow_up", "complete"].includes(body.stage))
    return "Choose follow-up needed or outreach complete.";
  if (
    body.stage === "follow_up" &&
    (!validActionDate(body.nextDate) || body.nextDate < body.actionDate)
  )
    return "Choose a follow-up date on or after the interaction date.";
  if (body.stage === "complete" && body.nextDate !== "")
    return "Clear the follow-up date when closing outreach.";
  // Older clients and saved outcomes use contactReviewed. New outcomes confirm
  // accuracy without falsely asserting that the caller checked preferences.
  if (Object.hasOwn(body, "outcomeConfirmed") ? body.outcomeConfirmed !== true : body.contactReviewed !== true)
    return "Confirm this records what actually happened.";
  return null;
}

export function outreachFollowUpDates(today) {
  if (!validActionDate(today)) return [];
  return [["Tomorrow", 1], ["Next week", 7]].flatMap(([label, days]) => {
    // Use the server's calendar date, not the browser timezone or interaction date.
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    const value = date.toISOString().slice(0, 10);
    return validActionDate(value) ? [{ label, value }] : [];
  });
}

export function outreachPeople(snapshot, source, settings, manualPeople = []) {
  const identity = projectIdentity(snapshot, source);
  if (identity.error) return [];
  const index = (key) => snapshot?.headers?.indexOf(settings?.[key]);
  const people = projectProspectRows(snapshot, identity)
    .filter((p) => projectConstituentId(p.id))
    .map((person) => {
      const cell = (key) => person.values[index(key)] || [];
      return {
        constituentId: person.id,
        name: cell("nameColumn").join(" / ") || `NXT constituent ${person.id}`,
        phones: cell("phoneColumn"),
        alternatePhones: cell("alternatePhoneColumn"),
        emails: cell("emailColumn"),
        restrictions: cell("restrictionColumn"),
        ...(Array.isArray(settings?.additionalContacts) ? {
          contactDetails: outreachContactMappings(settings).flatMap(contact =>
            snapshot.headers.filter(h => h === contact.column).length === 1
              ? [{ ...contact, values: person.values[snapshot.headers.indexOf(contact.column)] || [] }]
              : []),
        } : {}),
      };
    });
  const seen = new Set(people.map(person => person.constituentId));
  for (const person of manualPeople) {
    if (!projectConstituentId(person.constituentId) || seen.has(person.constituentId)) continue;
    seen.add(person.constituentId);
    people.push({ ...person, manual: true });
  }
  return people;
}

export function outreachCounts(tasks) {
  tasks = tasks.filter(task => !task.removed);
  return {
    assigned: tasks.length,
    attempted: tasks.filter((t) =>
      t.events.some((e) => e.result.outcome !== "contact_issue"),
    ).length,
    reached: tasks.filter((t) =>
      t.events.some((e) => ["reached", "declined"].includes(e.result.outcome)),
    ).length,
    followUp: tasks.filter((t) => t.stage === "follow_up").length,
    complete: tasks.filter((t) => t.stage === "complete" && !noActionNeeded(t)).length,
    noActionNeeded: tasks.filter(noActionNeeded).length,
    pendingNxt: tasks.reduce(
      (n, t) => n + t.events.filter((e) => e.state !== "confirmed").length,
      0,
    ),
  };
}
