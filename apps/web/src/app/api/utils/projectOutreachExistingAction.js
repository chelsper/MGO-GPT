import { createHash } from "node:crypto";
import { blackbaudApiFetch } from "./blackbaud";
import { resolveActionFundraiserIds } from "./actionFundraisers";
import { listError } from "./listConfigurations";
import { validActionDate } from "@/utils/actionEntryOptions";
import { validateExistingActionRequest, validateExistingActionTarget } from "@/utils/outreachExistingAction";
import { projectConstituentId } from "@/utils/projectProspecting";

const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)
  && Number.isFinite(Date.parse(value)) && validActionDate(value.slice(0, 10)) ? value.slice(0, 10) : null;

export async function recentOutreachActions(context, state, store, body, today) {
  const error = validateExistingActionTarget(body);
  if (error) throw listError(error);
  const target = await store.recentActionTarget(context, state, body);
  let payload, fundraisers;
  try {
    fundraisers = await resolveActionFundraiserIds({ currentUser: context.user, primaryFundraiserUser: context.user,
      requirePrimaryFundraiser: true, origin: context.origin, apiUserId: context.user.id });
    // Single-constituent endpoint has no documented limit/date filters. Never
    // scan the global action list, follow next_link, or hydrate each list item.
    payload = await blackbaudApiFetch(`/constituent/v1/constituents/${encodeURIComponent(target.constituent_id)}/actions`, {
      userId: context.user.id, authUserId: context.user.id, origin: context.origin,
      method: "GET", maxRetries: 0, timeoutMs: 12000,
    });
  } catch {
    throw listError("Recent actions could not be loaded from NXT. Check your NXT connection, try again, or use an action system record ID. Nothing was linked.", 503);
  }
  const rows = Array.isArray(payload) ? payload : payload?.value;
  if (!Array.isArray(rows) || rows.length > 2000 || !Array.isArray(fundraisers) || !fundraisers.length)
    throw listError("NXT returned incomplete or oversized action results. Use an action system record ID to check one action instead. Nothing was linked.", 503);
  const candidates = new Map(), conflicts = new Set();
  for (const row of rows) {
    const id = projectConstituentId(row?.id);
    if (!id || conflicts.has(id)) continue;
    try {
      const checked = checkedExistingAction(row, target, id, fundraisers, today);
      if (candidates.has(id) && candidates.get(id).fingerprint !== checked.fingerprint) {
        conflicts.add(id); candidates.delete(id);
      } else candidates.set(id, checked);
    } catch {
      conflicts.add(id); candidates.delete(id);
    }
  }
  const current = await store.recentActionTarget(context, state, body, [...candidates.keys()]);
  if (current.constituent_id !== target.constituent_id) throw listError("The assignment changed. Reload outreach before continuing.", 409);
  if (!Array.isArray(current.linked_action_ids)) throw listError("Saved action links could not be checked. Reload outreach before continuing.", 503);
  const linked = new Set(current.linked_action_ids);
  const eligible = [...candidates.values()].map(c => c.action).filter(a => !linked.has(a.id))
    .sort((a, b) => b.actionDate.localeCompare(a.actionDate) || b.completedDate.localeCompare(a.completedDate) || a.id.localeCompare(b.id));
  const limit = 20;
  return { constituentId: target.constituent_id, limit,
    limited: eligible.length > limit || !!payload?.next_link || (Number.isInteger(payload?.count) && payload.count > rows.length),
    actions: eligible.slice(0, limit).map(a => ({ id: a.id, actionDate: a.actionDate, completedDate: a.completedDate,
      category: a.category, type: a.type, summary: a.summary || a.description.slice(0, 240),
      creditedFundraiser: String(context.user.name || "You").slice(0, 200) })),
  };
}

export function checkedExistingAction(record, target, actionId, fundraiserIds, today) {
  const r = record?.value && !Array.isArray(record.value) ? record.value : record;
  const actionDate = date(r?.date), completedDate = date(r?.completed_date);
  const fundraisers = Array.isArray(r?.fundraisers) ? [...new Set(r.fundraisers.map(f =>
    String(typeof f === "object" ? f?.id || f?.fundraiser_id || "" : f)))].sort() : [];
  if (String(r?.id || "") !== actionId || String(r?.constituent_id || "") !== target.constituent_id ||
      r.completed !== true || !actionDate || !completedDate || actionDate > today || completedDate > today ||
      completedDate < actionDate || !fundraiserIds.length || !fundraiserIds.every(id => fundraisers.includes(String(id))))
    throw listError("This action must be completed, belong to this constituent, have valid non-future dates, and credit your verified NXT fundraiser. Nothing was linked.", 409);
  if (typeof r.category !== "string" || !r.category.trim() || r.category.length > 100 ||
      typeof r.type !== "string" || !r.type.trim() || r.type.length > 200 ||
      (r.summary != null && typeof r.summary !== "string") ||
      (r.description != null && typeof r.description !== "string") ||
      (r.summary?.length || 0) > 1000 || (r.description?.length || 0) > 12000 ||
      !(r.summary?.trim() || r.description?.trim()))
    throw listError("NXT returned incomplete or oversized action details. Review the action in NXT before linking it.", 409);
  if (/Outreach reference:\s*JU-PO-/i.test(r.description || ""))
    throw listError("This action was submitted by Project Outreach. Use its saved outcome and verification controls instead of linking it again.", 409);
  const action = { id: actionId, constituentId: target.constituent_id, actionDate, completedDate,
    category: r.category, type: r.type, summary: r.summary || "", description: r.description || "", fundraisers };
  return { action, fingerprint: createHash("sha256").update(JSON.stringify(action)).digest("hex") };
}

export async function existingOutreachAction(context, state, store, body, today, linking = false) {
  const error = validateExistingActionRequest(body, linking);
  if (error) throw listError(error);
  const target = await store.existingActionTarget(context, state, body);
  const api = { userId: context.user.id, authUserId: context.user.id, origin: context.origin,
    maxRetries: 0, timeoutMs: 12000, method: "GET" };
  let record, fundraisers;
  try {
    fundraisers = await resolveActionFundraiserIds({ currentUser: context.user, primaryFundraiserUser: context.user,
      requirePrimaryFundraiser: true, origin: context.origin, apiUserId: context.user.id });
    record = await blackbaudApiFetch(`/constituent/v1/actions/${body.actionId}`, api);
  } catch {
    throw listError("NXT could not verify this action or your fundraiser connection. Check your NXT connection and the action system ID; no link was saved.", 503);
  }
  const checked = checkedExistingAction(record, target, body.actionId, fundraisers, today);
  // Recheck persisted access/ownership after provider reads, before exposing details.
  await store.existingActionTarget(context, state, body);
  if (!linking) return checked;
  if (body.fingerprint !== checked.fingerprint)
    throw listError("The NXT action changed since you checked it. Check it again and review the updated details; nothing was linked.", 409);
  if (body.stage === "follow_up" && body.nextDate < checked.action.actionDate)
    throw listError("Choose a follow-up date on or after the recorded interaction date.");
  await store.linkExistingAction(context, state, body, checked);
  return { state: "confirmed", id: body.eventId, actionId: body.actionId,
    message: "Existing NXT action linked. No new NXT action, message or portfolio change was made." };
}
