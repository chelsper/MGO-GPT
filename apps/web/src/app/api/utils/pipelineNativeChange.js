import { createHash, randomUUID } from "node:crypto";
import { blackbaudApiFetch } from "./blackbaud";
import { isAdminRole } from "@/utils/workspaceRoles";
import { buildPipelinePatch, pipelineError, pipelineReceiptConfirmed, remoteOpportunityValues } from "./pipelineOpportunityValues";
import { normalizePipelineNxtRow } from "./pipelineNxtSource";
import { listPipelineFundingGifts, verifyPipelineFundingGift } from "./pipelineFundingGifts";
import { readNativeContext, claimNativeChange, completeNativeChange, rejectNativeChange, nativeFundingReceipts } from "./pipelineNativeStore";

const pending = () => ({ state: "pending", message: "Your change is saved for NXT verification. Use Check sync status; it will not send the change again. Pipeline refreshes wait until this is resolved." });
const idValue = id => {
  if (!/^nxt:[1-9]\d{0,15}$/.test(id)) throw pipelineError("Invalid opportunity.", 400);
  return id.slice(4);
};
const version = (row, fields) => createHash("sha256").update(JSON.stringify([row, fields])).digest("hex");
const provider = (identity, actor, origin, method = "GET", body) => blackbaudApiFetch(`/opportunity/v1/opportunities/${identity.nxtId}`,
  { userId: actor.id, authUserId: actor.id, origin, method, body, maxRetries: 0, timeoutMs: 8000 });

async function context(id, actor) {
  if (!isAdminRole(actor?.role) || actor.active !== true) throw pipelineError("Only an active administrator may edit opportunities discovered in NXT.", 403);
  const nxtId = idValue(id), value = await readNativeContext(nxtId);
  const constituentId = String(value.row.blackbaud_constituent_id || "");
  if (!/^[1-9]\d{0,15}$/.test(constituentId)) throw pipelineError("The saved constituent link needs review.");
  return { ...value, identity: { nxtId, constituentId } };
}
async function verify(receipt, ctx, actor, origin) {
  if (receipt.nxt_id !== ctx.identity.nxtId || receipt.constituent_id !== ctx.identity.constituentId) throw pipelineError("The saved NXT links changed. Ask an administrator to reconcile this edit.");
  const remote = await provider(ctx.identity, actor, origin), fields = remoteOpportunityValues(remote, ctx.identity);
  if (!pipelineReceiptConfirmed(receipt, fields)) return pending();
  const normalized = normalizePipelineNxtRow(remote, new Date().toISOString());
  const next = { ...receipt.source_row, ...normalized, constituent_name: receipt.source_row.constituent_name,
    fundraiser_ids: remote.fundraisers === undefined ? receipt.source_row.fundraiser_ids : normalized.fundraiser_ids };
  await completeNativeChange(receipt, next);
  return { state: "complete", message: receipt.funding_gift
    ? "Funding verified in NXT. The selected gift is linked in the app only; add its NXT association separately if needed. Portfolio ownership is unchanged."
    : "Saved and verified in NXT. The pipeline is updated; portfolio ownership is unchanged." };
}
export async function nativePipelineOperation({ id, actor, origin, body, query }, action) {
  const ctx = await context(id, actor);
  if (action === "verify") {
    if (!ctx.pending) return { state: "complete", message: "No pending edit. Reload the pipeline for saved values." };
    return verify(ctx.pending, ctx, actor, origin);
  }
  if (ctx.pending) return pending();
  if ((ctx.source.run && ctx.source.run.status !== "complete") || Date.parse(ctx.source.lease_until || "") > Date.now())
    throw pipelineError("Finish the current pipeline refresh before editing this opportunity. Your saved report remains available.");
  if (action === "read" && query?.get("gifts") === "1") return listPipelineFundingGifts({ identity: ctx.identity, actor, origin, query });
  const before = remoteOpportunityValues(await provider(ctx.identity, actor, origin), ctx.identity);
  if (action === "read") return { state: "ready", fields: before, version: version(ctx.row, before), copyCount: 0, nxtId: ctx.identity.nxtId };
  const patch = buildPipelinePatch(body, before);
  if (body.version !== version(ctx.row, before)) throw pipelineError("This opportunity changed. Reopen the editor and review the current values.");
  const fundingGift = await verifyPipelineFundingGift(body.fundingGift, { identity: ctx.identity, actor, origin, body, patch, before });
  if (!Object.keys(patch).length && !fundingGift) return { state: "unchanged", message: "No fields changed." };
  const receipt = { id: randomUUID(), nxt_id: ctx.identity.nxtId, constituent_id: ctx.identity.constituentId, actor_id: actor.id,
    operation: body.operation, patch, before_remote: before, source_row: ctx.row, funding_gift: fundingGift };
  await claimNativeChange(receipt);
  try { if (Object.keys(patch).length) await provider(ctx.identity, actor, origin, "PATCH", patch); }
  catch (error) {
    if ([400, 401, 403, 404, 422, 429].includes(Number(error?.httpStatus))) {
      await rejectNativeChange(receipt.id); throw pipelineError("NXT rejected the change. No saved opportunity fields changed. Reopen the editor after checking permissions and values.", 422);
    }
    return pending();
  }
  try { return await verify(receipt, ctx, actor, origin); } catch { return pending(); }
}

export async function nativePipelineFundingSummary(id) {
  const nxtId = idValue(id), { row, pending: held } = await readNativeContext(nxtId);
  const receipts = await nativeFundingReceipts(nxtId);
  if (receipts.length > 200) throw pipelineError("Too many saved gift selections; ask an administrator to review them.");
  const completed = receipts.find(item => item.state === "complete" && item.constituent_id === row.blackbaud_constituent_id);
  const fields = completed ? { ...completed.before_remote, ...Object.fromEntries(Object.entries(completed.patch).map(([key, value]) =>
    [key, key.endsWith("_amount") ? value.value : key.endsWith("_date") ? value.slice(0, 10) : value])) } : null;
  const matched = fields?.status === "Funded" && row.current_stage === "Funded" && Number(row.closed_amount) === fields.funded_amount && row.close_date?.slice(0,10) === fields.funded_date;
  const gifts = new Map();
  for (const receipt of receipts) if (receipt.state === "complete" && receipt.constituent_id === row.blackbaud_constituent_id && receipt.funding_gift && !gifts.has(receipt.funding_gift.id))
    gifts.set(receipt.funding_gift.id, { ...receipt.funding_gift, selectedForFunding: receipt.id === completed?.id, needsReview: false });
  return { opportunityId: id, source: "saved_app_records", loadedAt: new Date().toISOString(), fundedAmount: row.closed_amount ?? null,
    fundedDate: row.close_date ?? null, confirmation: { state: held ? "pending" : matched ? "confirmed" : row.current_stage === "Funded" ? "unverified" : "not_funded",
      confirmedAt: !held && matched ? new Date(completed.completed_at).toISOString() : null },
    pendingFunding: held?.funding_gift ? { amount: held.funding_gift.appliedAmount,
      date: held.patch.funded_date?.slice(0,10) || held.before_remote.funded_date, gift: held.funding_gift } : null, gifts: [...gifts.values()] };
}
