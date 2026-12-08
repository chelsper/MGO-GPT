import sql from "./sql";
import { copySnapshot, loadPipelineCopies } from "./pipelineOpportunityStore";
import { pipelineError } from "./pipelineOpportunityValues";
import { buildPipelineReport, pipelineAmount } from "@/utils/pipelineReport";
import { calendarDate } from "@/utils/prospectActivity";
import { nativeFundingReceipts } from "./pipelineNativeStore";

const validId = value => /^[1-9]\d{0,15}$/.test(String(value ?? ""));
const timestamp = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toISOString() : null;
const revision = copies => JSON.stringify([copySnapshot(copies), copies.map(copy => copy.pipeline_change_id || null)]);
const text = value => typeof value === "string" ? value.slice(0, 1000) : "";

function receiptFunding(receipt) {
  if (!receipt) return null;
  const status = receipt.patch?.status ?? receipt.before_remote?.status;
  if (status !== "Funded") return null;
  const amount = pipelineAmount(receipt.patch?.funded_amount?.value ?? receipt.before_remote?.funded_amount);
  const date = calendarDate(receipt.patch?.funded_date ?? receipt.before_remote?.funded_date);
  return amount !== null && amount > 0 && date ? { amount, date } : null;
}

function selectedGift(receipt, constituentId) {
  const gift = receipt?.funding_gift;
  if (!validId(gift?.id) || String(gift.constituentId) !== constituentId) return null;
  return { id: String(gift.id), date: calendarDate(gift.date), amount: pipelineAmount(gift.amount),
    appliedAmount: pipelineAmount(gift.appliedAmount), type: text(gift.type), fund: text(gift.fund) };
}

export async function readPipelineFundingSummary(id, { db = sql, now = new Date() } = {}) {
  if (!validId(id)) throw pipelineError("Invalid opportunity ID.", 400);
  const copies = await loadPipelineCopies(id, db);
  if (!copies.length) throw pipelineError("Opportunity not found.", 404);
  if (copies.length > 100) throw pipelineError("These linked opportunities need an administrator's review.");
  const report = buildPipelineReport(copies, [], now);
  const row = report.opportunities[0];
  if (report.opportunities.length !== 1 || row.identityConflict || copies.some(copy => copy.blackbaud_opportunity_id && !validId(copy.blackbaud_opportunity_id)))
    throw pipelineError("The saved opportunity links need review before funding details can be shown.");
  const copyIds = copies.map(copy => String(copy.id)), ownerIds = [...new Set(copies.map(copy => String(copy.user_id)))];
  const pendingIds = [...new Set(copies.map(copy => copy.pipeline_change_id).filter(Boolean))];
  // Collapse identical workspace copies in SQL, but retain differing versions
  // for review. Never add the same gift or guess which conflicting amount wins.
  const links = await db`
    SELECT links.blackbaud_gift_id AS id,
      JSONB_AGG(DISTINCT JSONB_BUILD_OBJECT('date', links.gift_date::text, 'amount', links.gift_amount::text,
        'appliedAmount', links.applied_amount::text, 'type', links.gift_type, 'fund', links.gift_fund,
        'identityMatches', links.blackbaud_opportunity_id IS NULL OR links.blackbaud_opportunity_id = ${row.nxtOpportunityId})) AS versions
    FROM prospect_opportunity_gift_links links
    WHERE links.prospect_opportunity_id = ANY(${copyIds}::bigint[]) OR (
      links.prospect_opportunity_id IS NULL AND links.blackbaud_opportunity_id = ${row.nxtOpportunityId}
      AND links.blackbaud_constituent_id = ${row.constituentId} AND links.workspace_user_id = ANY(${ownerIds}::bigint[]))
    GROUP BY links.blackbaud_gift_id ORDER BY links.blackbaud_gift_id LIMIT 201
  `;
  const native = row.nxtOpportunityId ? await nativeFundingReceipts(row.nxtOpportunityId, db) : [];
  if (native.length > 200) throw pipelineError("Too many saved gift selections; ask an administrator to review them.", 422);
  const seenNative = new Set();
  for (const receipt of native) {
    if (receipt.state !== "complete" || receipt.constituent_id !== row.constituentId) continue;
    const gift = selectedGift(receipt, row.constituentId);
    if (!gift || seenNative.has(gift.id)) continue;
    seenNative.add(gift.id);
    const version = { ...gift, identityMatches: true }, existing = links.find(link => String(link.id) === gift.id);
    if (existing) existing.versions = [...(existing.versions || []), version];
    else links.push({ id: gift.id, versions: [version] });
  }
  if (links.length > 200) throw pipelineError("This opportunity has too many saved gift links to show safely. Ask an administrator to review it.", 422);
  const receipts = await db`
    (SELECT id, state, patch, before_remote, funding_gift, completed_at
      FROM opportunity_change_receipts
      WHERE nxt_id = ${row.nxtOpportunityId} AND constituent_id = ${row.constituentId} AND state = 'complete'
      ORDER BY completed_at DESC, created_at DESC, id DESC LIMIT 1)
    UNION ALL
    (SELECT id, state, patch, before_remote, funding_gift, completed_at
      FROM opportunity_change_receipts
      WHERE id = ANY(${pendingIds}::uuid[]) AND nxt_id = ${row.nxtOpportunityId}
        AND constituent_id = ${row.constituentId} AND state = 'pending' LIMIT 101)
  `;
  // A save may finish between reads. Never pair old amounts with a newer
  // confirmation badge; ask for a fresh saved-data read instead.
  if (revision(copies) !== revision(await loadPipelineCopies(id, db))) throw pipelineError("Funding details changed while loading. Reload the summary to see the latest saved result.");
  const completed = receipts.find(receipt => receipt.state === "complete");
  const confirmed = receiptFunding(completed);
  const pending = pendingIds.length === 1 ? receipts.find(receipt => String(receipt.id) === String(pendingIds[0]) && receipt.state === "pending") : null;
  const pendingFunding = receiptFunding(pending);
  const allCopiesMatch = confirmed && copies.every(copy => String(copy.blackbaud_opportunity_id) === row.nxtOpportunityId &&
    String(copy.blackbaud_constituent_id) === row.constituentId && copy.current_stage === "Funded" &&
    pipelineAmount(copy.closed_amount) === confirmed.amount && calendarDate(copy.close_date) === confirmed.date);
  const matches = ["Funded", "Archived"].includes(row.status) && allCopiesMatch && timestamp(completed?.completed_at);
  const confirmationState = pendingIds.length ? "pending" : matches ? "confirmed" : row.fundedAmount !== null || row.status === "Funded" ? "unverified" : "not_funded";
  const selectedId = selectedGift(completed, row.constituentId)?.id;
  const gifts = links.map(link => {
    const versions = [...new Map((Array.isArray(link.versions) ? link.versions : []).map(value => {
      const normalized = { date: calendarDate(value.date), amount: pipelineAmount(value.amount), appliedAmount: pipelineAmount(value.appliedAmount),
        type: text(value.type), fund: text(value.fund), identityMatches: value.identityMatches === true };
      return [JSON.stringify(normalized), normalized];
    })).values()];
    if (!validId(link.id) || versions.length !== 1 || versions[0].identityMatches !== true) {
      return { id: validId(link.id) ? String(link.id) : null, needsReview: true };
    }
    const gift = versions[0];
    if (gift.amount !== null && gift.appliedAmount !== null && gift.appliedAmount > gift.amount) return { id: String(link.id), needsReview: true };
    return { id: String(link.id), date: calendarDate(gift.date), amount: pipelineAmount(gift.amount),
      appliedAmount: pipelineAmount(gift.appliedAmount), type: text(gift.type), fund: text(gift.fund),
      selectedForFunding: String(link.id) === selectedId, needsReview: false };
  });
  return { opportunityId: String(id), source: "saved_app_records", loadedAt: now.toISOString(),
    fundedAmount: row.fundedAmount, fundedDate: row.status === "Funded" || row.fundedAmount !== null ? row.closedDate : null,
    confirmation: { state: confirmationState, confirmedAt: confirmationState === "confirmed" ? timestamp(completed.completed_at) : null },
    pendingFunding: pendingFunding ? { ...pendingFunding, gift: selectedGift(pending, row.constituentId) } : null,
    gifts };
}
