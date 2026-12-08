import { createHash } from "node:crypto";
import { blackbaudApiFetch, listBlackbaudGifts } from "./blackbaud";
import { loadPipelineCopies } from "./pipelineOpportunityStore";
import { pipelineError, requirePipelineEditor } from "./pipelineOpportunityValues";
import { calendarDate } from "@/utils/prospectActivity";

const validId = value => /^[1-9]\d{0,15}$/.test(String(value ?? ""));
const label = value => typeof value === "string" ? value : value?.description || value?.name || "";

export function fundingGiftValues(gift, constituentId) {
  // Never infer ownership from a name or from a caller-supplied constituent ID.
  if (!validId(gift?.id) || String(gift.constituent_id) !== String(constituentId)) return null;
  const rawAmount = gift.amount?.value ?? gift.amount;
  if (rawAmount == null || rawAmount === "" || !["number", "string"].includes(typeof rawAmount)) return null;
  const amount = Number(rawAmount), date = calendarDate(gift.date);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99 || !date ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.01) return null;
  const funds = [...new Set([label(gift.fund), ...(gift.gift_splits || []).map(split =>
    label(split.fund) || label(split.fund_description) || (split.fund_id ? `Fund ID ${split.fund_id}` : ""))].filter(Boolean))];
  return { id: String(gift.id), constituentId: String(constituentId), date, amount,
    type: label(gift.type || gift.gift_type) || "Type unavailable", fund: funds.join("; ") || "Fund unavailable" };
}

export const fundingGiftVersion = gift => createHash("sha256").update(JSON.stringify(gift)).digest("hex");

async function readGift(id, identity, actor, origin) {
  if (!validId(id)) throw pipelineError("Enter a valid gift system record ID.", 400);
  const raw = await blackbaudApiFetch(`/gift/v1/gifts/${id}`, {
    userId: actor.id, authUserId: actor.id, origin, method: "GET", maxRetries: 0, timeoutMs: 8000,
  });
  const gift = fundingGiftValues(raw, identity.constituentId);
  if (!gift || gift.id !== String(id)) throw pipelineError("Choose a positive gift on this constituent's own NXT record. This gift could not be verified.", 400);
  return gift;
}

export async function getPipelineFundingGifts({ id, actor, origin, query }) {
  const copies = await loadPipelineCopies(id);
  const identity = requirePipelineEditor(copies, actor);
  if (copies.length > 100 || copies.some(copy => copy.pipeline_change_id)) throw pipelineError("Check opportunity sync before choosing a gift.");
  return listPipelineFundingGifts({ identity, actor, origin, query });
}

export async function listPipelineFundingGifts({ identity, actor, origin, query }) {
  const giftId = query.get("giftId");
  if (giftId !== null) {
    const gift = await readGift(giftId, identity, actor, origin);
    return { gift: { ...gift, version: fundingGiftVersion(gift) } };
  }
  const offsetValue = query.get("offset") || "0";
  if (!/^\d{1,5}$/.test(offsetValue) || Number(offsetValue) > 10000) throw pipelineError("Use a gift system record ID to find older gifts.", 400);
  const offset = Number(offsetValue);
  const result = await listBlackbaudGifts({ userId: actor.id, authUserId: actor.id, origin,
    searchParams: { constituent_id: identity.constituentId, offset }, pageLimit: 25, maxPages: 1,
    includePageMetadata: true, strictResponse: true, maxRetries: 0, timeoutMs: 8000 });
  const gifts = result.gifts.map(gift => fundingGiftValues(gift, identity.constituentId)).filter(Boolean);
  return { gifts, hasMore: result.hasMore, nextOffset: offset + 25 };
}

export async function verifyPipelineFundingGift(selection, { identity, actor, origin, body, patch, before }) {
  if (selection == null) return null;
  if (body.operation !== "edit" || body.confirmFunding !== true || (patch.status || before.status) !== "Funded" ||
      !selection || Array.isArray(selection) || typeof selection !== "object" || !validId(selection.id) ||
      !/^[a-f0-9]{64}$/.test(selection.version || "")) throw pipelineError("Choose and confirm a gift before funding this opportunity.", 400);
  const gift = await readGift(selection.id, identity, actor, origin);
  if (selection.version !== fundingGiftVersion(gift)) throw pipelineError("The gift changed in NXT. Choose it again and review its details before saving.", 400);
  const amount = patch.funded_amount?.value ?? before.funded_amount;
  if (!(amount > 0) || amount > gift.amount || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.01) {
    throw pipelineError("The funded amount must be greater than zero and cannot exceed the selected gift. You may use only part of the gift.", 400);
  }
  return { ...gift, appliedAmount: amount };
}
