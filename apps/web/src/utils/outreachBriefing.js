import { projectIdentity } from "./projectProspecting";
import { validActionDate } from "./actionEntryOptions";

const text = value => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
export function outreachBriefingDate(value) {
  const raw = text(value);
  if (validActionDate(raw)) return raw;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  const iso = match && `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  return iso && validActionDate(iso) ? iso : null;
}
export function outreachBriefingMoney(value) {
  const raw = text(value);
  if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw)) return null;
  const cents = Math.round(Number(raw.replace(/[$,]/g, "")) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}
export const briefingMoney = cents => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
export const briefingDate = date => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function field(header) {
  const normalized = text(header).toLowerCase();
  const gift = /^last gift(?: \d+(?: \d+)?)? (.+)$/.exec(normalized);
  if (gift) {
    const key = /^(?:gift )?date$/.test(gift[1]) ? "date" : /^(?:gift )?amount$/.test(gift[1]) ? "cents"
      : /^(?:gift )?type$/.test(gift[1]) ? "type" : /^(?:funds? \d+ \d+ )?fund description$/.test(gift[1]) ? "fund" : null;
    return key ? { kind: "gift", slot: "lastGift", key } : null;
  }
  const action = /^(last action(?: \d+(?: \d+)?)?|actions \d+ \d+) (.+)$/.exec(normalized);
  if (!action) return null;
  const key = /^(?:action )?date$/.test(action[2]) ? "date" : /^(?:action )?(?:summary|description)$/.test(action[2]) ? "summary"
    : /^(?:action )?type$/.test(action[2]) ? "type" : /^(?:action )?status$/.test(action[2]) ? "status"
      : /^(?:action )?notes$/.test(action[2]) ? "notes" : null;
  return key ? { kind: "action", slot: action[1].startsWith("last action") ? "lastAction" : action[1], key } : null;
}

// Keep gift/action details together in the same row and repeated-field slot.
// Never build a fictitious record by joining independently aggregated cells.
export function outreachBriefings(snapshot, source, today) {
  const result = new Map();
  const identity = projectIdentity(snapshot, source);
  if (identity.error) return result;
  const columns = new Map();
  for (const [index, header] of snapshot.headers.entries()) {
    const match = field(header);
    if (!match) continue;
    if (!columns.has(match.slot)) columns.set(match.slot, { kind: match.kind, fields: {}, ambiguous: false });
    const group = columns.get(match.slot);
    if (Object.hasOwn(group.fields, match.key)) group.ambiguous = true;
    group.fields[match.key] = index;
  }
  const people = new Map();
  snapshot.tableRows.forEach((row, index) => {
    const id = identity.rowIds[index];
    if (!id) return;
    if (!people.has(id)) people.set(id, new Map());
    for (const [slot, group] of columns) {
      if (!people.get(id).has(slot)) people.get(id).set(slot, new Map());
      const entry = {};
      let invalid = group.ambiguous;
      let populated = false;
      for (const [key, column] of Object.entries(group.fields)) {
        const raw = text(row[column]);
        populated ||= !!raw;
        entry[key] = key === "date" ? outreachBriefingDate(raw) : key === "cents" ? outreachBriefingMoney(raw) : raw || null;
        if (raw && entry[key] === null) invalid = true;
      }
      if (!populated) continue;
      if (group.kind === "gift" && entry.date && validActionDate(today) && entry.date > today) invalid = true;
      const record = { ...entry, invalid };
      people.get(id).get(slot).set(JSON.stringify(record), record);
    }
  });
  for (const [id, slots] of people) {
    const context = { gift: null, action: null, giftNeedsReview: false, actionNeedsReview: false };
    const actions = [];
    for (const [slot, values] of slots) {
      const { kind, ambiguous } = columns.get(slot);
      if (ambiguous || values.size > 1) { context[`${kind}NeedsReview`] = true; continue; }
      if (!values.size) continue;
      const record = values.values().next().value;
      if (record.invalid) { context[`${kind}NeedsReview`] = true; continue; }
      const { invalid, ...entry } = record;
      if (kind === "gift") context.gift = entry;
      else actions.push(entry);
    }
    if (!context.actionNeedsReview) {
      const dated = actions.filter(entry => entry.date);
      if (actions.length > 1 && dated.length !== actions.length) context.actionNeedsReview = true;
      else {
        const past = validActionDate(today) ? dated.filter(entry => entry.date <= today) : dated;
        const candidates = past.length ? past : dated;
        candidates.sort((a, b) => past.length ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date));
        const latest = candidates[0];
        const tied = latest && candidates.filter(entry => entry.date === latest.date);
        if (tied && new Set(tied.map(entry => JSON.stringify(entry))).size > 1) context.actionNeedsReview = true;
        else context.action = latest || actions[0] || null;
      }
    }
    result.set(id, context);
  }
  return result;
}

export function outreachBriefingSections(context, pledgeContext, today) {
  const sections = [];
  const gift = context?.gift;
  if (gift && !context.giftNeedsReview) {
    sections.push({ key: "gift", title: "Last gift", text: `Last recorded gift${gift.cents != null ? `: ${briefingMoney(gift.cents)}` : ""}${gift.date ? ` on ${briefingDate(gift.date)}` : " (date unavailable)"}${gift.fund ? ` to ${gift.fund}` : ""}.` });
  }
  const payments = [];
  const installments = pledgeContext?.installments || [];
  for (const [status, label] of [["Past due", "past due"], ["Due today", "due today"], ["Upcoming", "upcoming"]]) {
    const count = installments.filter(item => item.status === status).length;
    if (count) payments.push(`${count} pledge payment${count === 1 ? " is" : "s are"} listed as ${label}.`);
  }
  if (payments.length || pledgeContext?.needsReview) sections.push({ key: "pledges", title: "Pledges", text: payments.join(" ") });
  const action = context?.action;
  if (action && !context.actionNeedsReview) {
    const upcoming = validActionDate(today) && action.date > today;
    const description = action.summary || action.notes || action.type;
    const excerpt = description && (description.length > 220 ? `${description.slice(0, 217)}...` : description);
    sections.push({ key: "action", title: upcoming ? "Upcoming action" : "Last action", text: `${upcoming ? "Upcoming" : "Latest listed"} NXT action${action.date ? ` (${briefingDate(action.date)})` : " (date unavailable)"}${action.status ? `, ${action.status}` : ""}${excerpt ? `: ${excerpt}` : ""}.` });
  }
  return sections;
}

export function outreachBriefingSummary(context, pledgeContext, today) {
  return outreachBriefingSections(context, pledgeContext, today).map(section => section.text).filter(Boolean).join(" ") || "Giving and activity details are not available in this list yet.";
}
