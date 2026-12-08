import { buildPipelineReport, pipelineFiscalYear } from "./pipelineReport";
import { isAdminRole } from "./workspaceRoles";

const MISSING_STATUS = "NXT has no status for this opportunity. Review it in NXT; it is not included in fiscal-year totals.";

export function mergePipelineNxtSnapshot(report, snapshot, users = [], viewer = null) {
  if (!snapshot?.published_at) return report;
  const source = new Map(snapshot.rows.map(row => [row.blackbaud_opportunity_id, row]));
  const roster = new Map(users.filter(user => user.blackbaud_constituent_id)
    .map(user => [String(user.blackbaud_constituent_id), user]));
  const represented = new Set();
  const opportunities = report.opportunities.map(saved => {
    // Conflicting shared copies must not be "repaired" by a fresh source row.
    for (const nxtId of saved.nxtIdentityIds || []) represented.add(nxtId);
    if (saved.nxtOpportunityId) represented.add(saved.nxtOpportunityId);
    const raw = source.get(saved.nxtOpportunityId);
    if (saved.identityConflict || saved.pendingChange || !saved.nxtOpportunityId) return saved;
    if (raw?.pipeline_change_id) return { ...saved, pendingChange: true, canEdit: false, canArchive: false,
      fiscalYear: null, sourceWarning: "An administrator edit is awaiting confirmation and this opportunity was linked to a portfolio while saving. Administrator reconciliation is needed; it is not counted in forecasts." };
    // Only a full native scan or a completed scan of this person's opportunities
    // can establish absence. Incremental publication must not renew that evidence.
    const meta = snapshot.published_meta;
    const globalAbsenceAt = meta?.absenceCheckedAt || meta?.globalPublishedAt || meta?.fullCheckedAt ||
      (meta?.scope === "query" ? null : snapshot.published_at);
    const scopedAbsenceAt = meta?.queryCoverage?.[saved.constituentId] || null;
    const absenceCheckedAt = Date.parse(scopedAbsenceAt) > (Date.parse(globalAbsenceAt) || 0) ? scopedAbsenceAt : globalAbsenceAt;
    if (!raw && !absenceCheckedAt) return saved;
    const checkedAt = raw?.not_seen ? raw.not_seen_checked_at || absenceCheckedAt || raw.nxt_checked_at : !raw ? absenceCheckedAt : raw.nxt_checked_at;
    // NXT can lag recent app writes. Keep newer checks/edits and the existing
    // ten-minute write grace rather than undoing a just-funded opportunity.
    if (Date.parse(saved.savedAt || "") > Date.parse(checkedAt) - 10 * 60_000) return saved;
    if (!raw || raw.not_seen) return { ...saved, fiscalYear: null, canEdit: false, canArchive: false,
      sourceWarning: "Not returned by the latest NXT refresh. Saved details are retained for review." };
    const remote = asReportRow(raw, roster);
    if (saved.constituentId && saved.constituentId !== remote.constituentId) {
      return { ...saved, identityConflict: true, canEdit: false, canArchive: false,
        fiscalYear: null, amount: null, fundedAmount: null, sourceWarning: "The NXT constituent link needs review." };
    }
    if (raw.status_missing) return { ...saved, fiscalYear: null, canEdit: false, canArchive: false,
      sourceWarning: `${MISSING_STATUS} Previously saved details are retained.`, nxtCheckedAt: remote.nxtCheckedAt };
    const has = raw.available || {};
    const status = saved.status === "Archived" && remote.status === "Active" ? "Archived" : remote.status;
    const expectedDate = has.expected_date ? remote.expectedDate : saved.expectedDate;
    const closedDate = has.funded_date ? remote.closedDate : saved.closedDate;
    const yearDate = expectedDate || (status !== "Active" ? closedDate : null);
    return { ...saved, title: remote.title, stage: remote.stage, status,
      amount: has.ask_amount ? remote.amount : saved.amount,
      fundedAmount: has.funded_amount ? remote.fundedAmount : saved.fundedAmount, expectedDate,
      closedDate, fiscalYear: pipelineFiscalYear(yearDate), yearBasis: expectedDate ? "expected" : yearDate ? "closed" : "undated",
      fundraisers: raw.fundraiser_ids === null ? saved.fundraisers : remote.fundraisers,
      nxtCheckedAt: remote.nxtCheckedAt, savedAt: remote.savedAt, source: "nxt", sourceOnly: false };
  });
  for (const raw of source.values()) {
    if (!represented.has(raw.blackbaud_opportunity_id)) opportunities.push(asReportRow(raw, roster, viewer));
  }
  return { ...report, opportunities, source: "saved_app_and_nxt_opportunities",
    years: [...new Set([...report.years, ...opportunities.map(row => row.fiscalYear).filter(Boolean)])].sort((a, b) => b - a) };
}

function asReportRow(raw, roster, viewer) {
  const row = buildPipelineReport([raw]).opportunities[0];
  const fundraisers = (raw.fundraiser_ids || []).map(id => {
    const user = roster.get(id);
    return { id: user ? String(user.id) : `nxt:${id}`, name: user?.name || "Other NXT fundraiser" };
  });
  const editable = isAdminRole(viewer?.role) && viewer?.active === true && !raw.not_seen && !raw.status_missing;
  return { ...row, source: "nxt", sourceOnly: true, canEdit: editable, canArchive: editable, fundraisers, fundraisersUnknown: raw.fundraiser_ids === null,
    fiscalYear: raw.not_seen || raw.status_missing ? null : pipelineFiscalYear(row.expectedDate || (row.status !== "Active" ? row.closedDate : null)),
    sourceWarning: raw.not_seen ? "Not returned by the latest NXT refresh. Saved details are retained for review." : raw.status_missing ? MISSING_STATUS : null };
}
