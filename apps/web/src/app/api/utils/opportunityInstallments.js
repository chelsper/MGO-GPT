import { createHash, randomUUID } from "node:crypto";
import sql from "./sql";
import { readSavedPipelineRows } from "./savedPipeline";
import { readPipelineNxtSource } from "./pipelineNxtSourceStore";
import { readRevenueState, publishRevenueState } from "./fyRevenueGoals";
import { readBudgetPledgeState } from "./fyBudgetPledges";
import { adjustmentAmount, adjustmentAudit, adjustmentReason } from "./fyRevenueAdjustments";
import { UNRESTRICTED_GOAL_CONFIG } from "./fyUnrestrictedGoal";
import { buildPipelineReport, validOpportunityPlanningReference } from "@/utils/pipelineReport";
import { mergePipelineNxtSnapshot } from "@/utils/pipelineNxtSnapshot";
import { revenueError } from "@/utils/fyRevenueGoals";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { opportunityCases, opportunitySplits, validOpportunityScenarios } from "@/utils/opportunityScenarios";

export const OPPORTUNITY_INSTALLMENTS_KEY = "report:fy-revenue-goals:opportunity-installments:v1";
const period = () => {
  const { label, startsOn, endsOn } = UNRESTRICTED_GOAL_CONFIG;
  return { label, startsOn, endsOn };
};
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const validId = id => typeof id === "string" && /^[1-9]\d{0,15}$/.test(id);

export async function loadInstallmentContext(db = sql, now = new Date()) {
  const state = await readRevenueState(db, OPPORTUNITY_INSTALLMENTS_KEY);
  const rows = await readSavedPipelineRows(db);
  const source = await readPipelineNxtSource(db);
  const sourceRows = source.published_at ? source.rows : [];
  const users = rows.length || sourceRows.length ? await db`SELECT id, name, blackbaud_constituent_id FROM users ORDER BY id` : [];
  const nxtIds = [...new Set([...rows, ...sourceRows].map(row => String(row.blackbaud_opportunity_id || "")).filter(Boolean))];
  const links = rows.length || nxtIds.length ? await db`SELECT prospect_opportunity_id, blackbaud_opportunity_id, blackbaud_gift_id
    FROM prospect_opportunity_gift_links
    WHERE prospect_opportunity_id = ANY(${rows.map(row => String(row.id))}::bigint[])
      OR blackbaud_opportunity_id = ANY(${nxtIds}::text[])
    ORDER BY id LIMIT 20001` : [];
  const nativeLinks = nxtIds.length ? await db`SELECT DISTINCT nxt_id AS blackbaud_opportunity_id,
    constituent_id AS blackbaud_constituent_id, funding_gift->>'id' AS blackbaud_gift_id
    FROM pipeline_native_changes WHERE state = 'complete' AND funding_gift IS NOT NULL
      AND nxt_id = ANY(${nxtIds}::text[]) AND funding_gift->>'constituentId' = constituent_id
    ORDER BY blackbaud_opportunity_id, blackbaud_constituent_id, blackbaud_gift_id LIMIT 20001` : [];
  links.push(...nativeLinks);
  if (links.length > 20000) throw revenueError("Gift links need a larger paged check. Expected opportunity totals are unavailable.", 422);
  const pledges = await readBudgetPledgeState(db);
  const unsafeIds = rows.filter(row => !/^[1-9]\d*$/.test(String(row.blackbaud_constituent_id || ""))).map(row => String(row.id));
  const opportunities = mergePipelineNxtSnapshot(buildPipelineReport(rows, users, now), source, users).opportunities;
  if (opportunities.length > 20000) throw revenueError("The combined pipeline exceeds the supported report size. Expected opportunity totals are unavailable.", 422);
  return { state, opportunities, links, pledges, now, unsafeIds };
}

function indexContext(context) {
  const byCopy = new Map(), byNxt = new Map(), gifts = new Map(), selectedGifts = new Map();
  const selected = new Set((context.state.entries || []).filter(entry => entry.include).map(entry => entry.nxtOpportunityId));
  for (const row of context.opportunities) {
    for (const id of row.copyIds) byCopy.set(id, row);
    if (row.nxtOpportunityId) byNxt.set(row.nxtOpportunityId, row);
    gifts.set(row.id, new Set());
  }
  for (const link of context.links) {
    for (const row of new Set([byCopy.get(String(link.prospect_opportunity_id)), byNxt.get(String(link.blackbaud_opportunity_id))])) {
      if (!row) continue;
      if (link.blackbaud_constituent_id && String(link.blackbaud_constituent_id) !== row.constituentId) continue;
      const giftId = String(link.blackbaud_gift_id); gifts.get(row.id).add(giftId);
      if (selected.has(row.nxtOpportunityId)) {
        if (!selectedGifts.has(giftId)) selectedGifts.set(giftId, new Set());
        selectedGifts.get(giftId).add(row.nxtOpportunityId);
      }
    }
  }
  return { ...context, byCopy, byNxt, gifts, selectedGifts,
    pledgeGiftIds: new Set((context.pledges.snapshot?.rows || []).map(row => String(row.giftId))) };
}
function inspect(row, context) {
  if (!row || row.identityConflict || !row.nxtOpportunityId || !row.constituentId || row.copyIds.some(id => context.unsafeIds.includes(id)))
    return { issue: "Opportunity link needs review." };
  const giftIds = [...context.gifts.get(row.id)].sort();
  const version = hash([row.copyIds.slice().sort(), row.constituentId, row.nxtOpportunityId, row.status, row.stage,
    row.amount, row.fundedAmount, row.expectedDate, row.closedDate, giftIds]);
  let issue = row.sourceWarning || (row.pendingChange ? "Finish checking the NXT save before including this installment." :
    !["Active", "Funded"].includes(row.status) ? "Closed or archived opportunity; not counted." : "");
  const fiscalYear = period(), snapshot = context.pledges.snapshot;
  const ready = snapshot?.period?.startsOn === fiscalYear.startsOn && snapshot?.period?.endsOn === fiscalYear.endsOn && Array.isArray(snapshot.rows) && !context.pledges.job;
  if (!issue && !ready) issue = "Finish refreshing this fiscal year's pledge installments before including this amount.";
  if (!issue && giftIds.some(id => context.pledgeGiftIds.has(id)))
    issue = "A linked pledge already appears in this FY's pledge installments. Review it there; this opportunity is not counted again.";
  if (!issue && giftIds.some(id => [...(context.selectedGifts.get(id) || [])].some(owner => owner !== row.nxtOpportunityId)))
    issue = "Another selected opportunity links to the same gift. Review the overlap before counting it.";
  return { version, issue };
}

export function installmentView(context, opportunityId = null) {
  const fiscalYear = period(), { state, opportunities, now } = context;
  if (state.entries !== undefined && (!Array.isArray(state.entries) || state.period !== fiscalYear.startsOn))
    throw revenueError("Saved opportunity installments belong to another fiscal year or need review.", 409);
  const entries = state.entries || [], seen = new Set();
  if (entries.length > 1000) throw revenueError("Saved installments exceed the supported report size.", 422);
  for (const entry of entries) {
    if (!validId(entry?.nxtOpportunityId) || !validId(entry.constituentId) || seen.has(entry.nxtOpportunityId) ||
      typeof entry.include !== "boolean" || (entry.cents !== null && (!Number.isSafeInteger(entry.cents) || entry.cents < 0)) ||
      (entry.include && !(entry.cents > 0)) || !validOpportunityScenarios(entry))
      throw revenueError("Saved opportunity installments need review. No partial total is shown.", 422);
    seen.add(entry.nxtOpportunityId);
  }
  context = indexContext(context);
  const activeFiscalYear = getStandingsPeriods(now).fiscalYear.startsOn === fiscalYear.startsOn;
  const rendered = entries.map(entry => {
    const row = context.byNxt.get(entry.nxtOpportunityId);
    const check = inspect(row, context);
    const issue = !activeFiscalYear ? "This fiscal year's configuration needs updating." : check.issue ||
      (row.constituentId !== entry.constituentId || check.version !== entry.opportunityVersion ? "Opportunity details changed. Review and save the installment again." : "");
    const { splits, error } = opportunitySplits(entry);
    if (error) throw revenueError("Saved opportunity installments need review. No partial total is shown.", 422);
    const included = entry.include && !issue;
    return { ...entry, opportunityId: row?.id || entry.opportunityId, title: row?.title || entry.title,
      constituentName: row?.constituentName || entry.constituentName, fundraisers: row?.fundraisers || [],
      issue: entry.include ? issue : "", countedCents: included ? splits.expected.total : 0,
      countedConservativeCents: included ? splits.conservative.total : 0,
      countedHighEndCents: included ? splits.highEnd.total : 0,
      countedCampaignCents: included ? splits.expected.campaign : 0,
      countedConservativeCampaignCents: included ? splits.conservative.campaign : 0,
      countedHighEndCampaignCents: included ? splits.highEnd.campaign : 0 };
  });
  const total = field => {
    const cents = Number(rendered.reduce((sum, entry) => sum + BigInt(entry[field]), 0n));
    if (!Number.isSafeInteger(cents)) throw revenueError("Expected opportunity totals exceed the supported range.", 422);
    return cents;
  };
  let editor = null;
  if (opportunityId) {
    // A source-only reference stays usable if the opportunity is later linked
    // to a portfolio. The ledger still has one entry per NXT opportunity.
    const row = context.byCopy.get(opportunityId) ||
      (opportunityId.startsWith("nxt:") ? context.byNxt.get(opportunityId.slice(4)) : null);
    if (!row) throw revenueError("Opportunity not found.", 404);
    const check = inspect(row, context);
    editor = { opportunityId: row.id, title: row.title, constituentName: row.constituentName,
      version: check.version || null, issue: check.issue, entry: rendered.find(entry => entry.nxtOpportunityId === row.nxtOpportunityId) || null };
  }
  return { revision: state.revision, period: fiscalYear, activeFiscalYear, totalCents: total("countedCents"),
    conservativeTotalCents: total("countedConservativeCents"), highEndTotalCents: total("countedHighEndCents"),
    campaignTotalCents: total("countedCampaignCents"), conservativeCampaignTotalCents: total("countedConservativeCampaignCents"),
    highEndCampaignTotalCents: total("countedHighEndCampaignCents"),
    pledgeRefreshedAt: context.pledges.snapshot?.refreshedAt || null, editor,
    entries: rendered.filter(entry => entry.include), history: (state.history || []).slice(-25).reverse() };
}

export async function readOpportunityInstallments({ opportunityId = null, db = sql, now = new Date() } = {}) {
  return installmentView(await loadInstallmentContext(db, now), opportunityId);
}

// Removal never depends on the opportunity still existing or having a valid link.
export async function excludeOpportunityInstallment({ input, revision, user, db = sql, now = new Date() }) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !["nxtOpportunityId", "reason"].includes(key)) || !validId(input.nxtOpportunityId))
    throw revenueError("Invalid installment removal.");
  const context = await loadInstallmentContext(db, now), view = installmentView(context);
  if (revision !== view.revision) throw revenueError("Installments changed. Reload saved details before removing an amount.", 409);
  if (!view.activeFiscalYear) throw revenueError("Update the dashboard fiscal year before changing installments.", 409);
  const before = context.state.entries?.find(entry => entry.nxtOpportunityId === input.nxtOpportunityId && entry.include);
  if (!before) throw revenueError("This installment is already excluded. Reload saved details.", 409);
  const reason = adjustmentReason(input.reason), after = { ...before, include: false, reason, updatedAt: now.toISOString(), updatedBy: String(user.name || `User ${user.id}`).slice(0, 200) };
  const state = { ...context.state, revision: randomUUID(), entries: context.state.entries.map(entry => entry === before ? after : entry),
    history: adjustmentAudit(context.state.history, { operation: "exclude", before, after, reason, user, now }) };
  const result = installmentView({ ...context, state });
  await publishRevenueState(revision, state, db, OPPORTUNITY_INSTALLMENTS_KEY);
  return result;
}

export async function saveOpportunityInstallment({ input, revision, user, db = sql, now = new Date() }) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key =>
    !["opportunityId", "opportunityVersion", "include", "confirmed", "reason", ...opportunityCases.flatMap(s => [s.amount, s.campaign])].includes(key)) ||
    !validOpportunityPlanningReference(input.opportunityId) || typeof input.include !== "boolean") throw revenueError("Invalid opportunity installment.");
  const context = await loadInstallmentContext(db, now), view = installmentView(context, input.opportunityId);
  if (view.revision !== revision) throw revenueError("Installments changed. Reload saved details before saving.", 409);
  if (!view.activeFiscalYear) throw revenueError("Update the dashboard fiscal year before saving installments.", 409);
  const row = context.opportunities.find(item => item.id === view.editor.opportunityId);
  if (!row.nxtOpportunityId || !row.constituentId || row.identityConflict) throw revenueError("Link the opportunity in Top Prospects before adding an installment.", 409);
  if (!view.editor.version || input.opportunityVersion !== view.editor.version) throw revenueError("Opportunity changed. Reload its details before saving.", 409);
  const cents = input.amount === "" ? null : adjustmentAmount(input.amount);
  if (input.include && (!(cents > 0) || input.confirmed !== true)) throw revenueError("Enter a positive installment amount and confirm it is not counted elsewhere.");
  if (input.include && view.editor.issue) throw revenueError(view.editor.issue, 409);
  const reason = adjustmentReason(input.reason), entries = structuredClone(context.state.entries || []);
  const index = entries.findIndex(entry => entry.nxtOpportunityId === row.nxtOpportunityId), before = entries[index] || null;
  const scenarioAmount = (inputKey, savedKey) => Object.hasOwn(input, inputKey)
    ? input[inputKey] === "" ? null : adjustmentAmount(input[inputKey]) : before?.[savedKey] ?? null;
  const conservativeCents = scenarioAmount("conservativeAmount", "conservativeCents"), highEndCents = scenarioAmount("highEndAmount", "highEndCents");
  if (!validOpportunityScenarios({ cents, conservativeCents, highEndCents }))
    throw revenueError("Enter an expected annual installment first. Conservative must be no more than expected; high-end must be at least expected.");
  const campaign = Object.fromEntries(opportunityCases.map(s => [s.campaignField, scenarioAmount(s.campaign, s.campaignField)]));
  const { error } = opportunitySplits({ cents, conservativeCents, highEndCents, ...campaign });
  if (error) throw revenueError(error);
  if (index < 0 && entries.length >= 1000) throw revenueError("This year supports up to 1,000 opportunity installments.", 422);
  const after = { opportunityId: row.id, nxtOpportunityId: row.nxtOpportunityId, constituentId: row.constituentId,
    title: row.title, constituentName: row.constituentName, cents, conservativeCents, highEndCents, ...campaign, include: input.include, opportunityVersion: view.editor.version,
    reason, updatedAt: now.toISOString(), updatedBy: String(user.name || `User ${user.id}`).slice(0, 200) };
  if (index < 0) entries.push(after); else entries[index] = after;
  const state = { revision: randomUUID(), period: view.period.startsOn, entries,
    history: adjustmentAudit(context.state.history, { operation: "save", before, after, reason, user, now }) };
  const result = installmentView({ ...context, state }, row.id);
  await publishRevenueState(revision, state, db, OPPORTUNITY_INSTALLMENTS_KEY);
  return result;
}
