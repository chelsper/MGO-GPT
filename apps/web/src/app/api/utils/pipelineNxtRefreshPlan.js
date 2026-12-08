import { usablePipelineName } from "./pipelineNxtNames";
import { PIPELINE_SCOPE_QUERY, savedPipelineQueryScope, mergePipelineQueryCoverage } from "./pipelineQueryScope";

const DAY = 24 * 60 * 60_000;
const FULL_SCAN_INTERVAL = 7 * DAY;
const usableTime = value => typeof value === "string" && Number.isFinite(Date.parse(value));

export function createPipelineNxtRun(state, { actorId, connectionKey, action, now = Date.now() }) {
  const previous = state.published_meta;
  const sameSource = previous?.version === 1 && String(previous.actorId) === String(actorId) &&
    Boolean(connectionKey) && previous.connectionKey === connectionKey;
  const targeted = action === "query";
  const incremental = !targeted && action !== "full" && sameSource && Boolean(state.published_at) &&
    usableTime(previous.watermark) && usableTime(previous.fullCheckedAt) &&
    Date.parse(previous.fullCheckedAt) <= Date.parse(previous.watermark) &&
    Date.parse(previous.watermark) <= now && now - Date.parse(previous.fullCheckedAt) < FULL_SCAN_INTERVAL;
  const run = { startedAt: new Date(now).toISOString(), mode: incremental ? "incremental" : "full",
    phase: "list", stream: incremental ? "modified" : "all", streamIds: [], offset: 0, total: null,
    rows: [], names: {}, nameCheckedAt: {}, nameIds: [], nameIndex: 0, missingNames: 0, nameCacheVersion: 1,
    connectionKey, actorId: String(actorId), fullCheckedAt: incremental ? previous.fullCheckedAt : new Date(now).toISOString() };
  if (sameSource && previous.queryScope) run.priorQueryScope = savedPipelineQueryScope(previous);
  if (sameSource) {
    run.absenceCheckedAt = previous.absenceCheckedAt || previous.globalPublishedAt || previous.fullCheckedAt || null;
    if ((targeted || incremental) && previous.queryCoverage) run.priorQueryCoverage = mergePipelineQueryCoverage(previous.queryCoverage);
  }
  // Replay a day to tolerate provider indexing delays. Advance only after publication.
  if (incremental) run.since = new Date(Date.parse(previous.watermark) - DAY).toISOString();
  if (targeted) Object.assign(run, { mode: "query", phase: "query", queryId: PIPELINE_SCOPE_QUERY,
    query: { stage: "metadata" }, baseMeta: sameSource ? previous : null,
    basePublishedAt: run.absenceCheckedAt || null });
  if (sameSource) {
    for (const row of state.published_rows || []) {
      const checkedAt = row.nxt_name_checked_at;
      if (!row.not_seen && /^[1-9]\d{0,15}$/.test(String(row.blackbaud_constituent_id || "")) &&
          usablePipelineName(row.constituent_name) && (!checkedAt || (usableTime(checkedAt) && Date.parse(checkedAt) <= now))) {
        const id = row.blackbaud_constituent_id;
        if (!run.nameCheckedAt[id] || Date.parse(checkedAt) > Date.parse(run.nameCheckedAt[id])) {
          run.names[id] = row.constituent_name.trim();
          run.nameCheckedAt[id] = checkedAt || null;
        }
      }
    }
  }
  return run;
}

export function pipelinePublicationMeta(run) {
  // Old in-flight scans may finish, but must not establish an incremental baseline.
  if (!run.mode || !run.connectionKey || !run.actorId) return null;
  const queryScope = run.mode === "query" && Array.isArray(run.queryConstituentIds)
    ? savedPipelineQueryScope({ queryScope: { queryId: run.queryId, constituentIds: run.queryConstituentIds, checkedAt: run.startedAt } })
    : run.priorQueryScope;
  const scopeMeta = queryScope ? { queryScope } : {};
  // Retain each person's original evidence through later empty or narrower
  // queries. A completed full scan supersedes the bounded per-person history.
  const queryCoverage = run.mode === "query" && (run.queryScanConstituentIds || run.queryConstituentIds)
    ? mergePipelineQueryCoverage(run.priorQueryCoverage, run.queryScanConstituentIds || run.queryConstituentIds, run.opportunityScanStartedAt || run.startedAt)
    : run.mode === "full" ? null : run.priorQueryCoverage;
  if (queryCoverage) scopeMeta.queryCoverage = queryCoverage;
  // Incremental results cannot establish or renew evidence that a row is absent.
  const absenceCheckedAt = run.mode === "full" ? run.opportunityScanStartedAt || run.startedAt : run.absenceCheckedAt || null;
  if (run.mode === "query") return { version: 1, actorId: run.actorId, connectionKey: run.connectionKey,
    watermark: run.baseMeta?.watermark || null, fullCheckedAt: run.baseMeta?.fullCheckedAt || null,
    globalPublishedAt: run.basePublishedAt || null, absenceCheckedAt, scope: "query", queryId: run.queryId,
    queryCheckedAt: run.opportunityScanStartedAt || run.startedAt,
    ...scopeMeta };
  return { version: 1, actorId: run.actorId, connectionKey: run.connectionKey,
    watermark: run.startedAt, fullCheckedAt: run.fullCheckedAt, absenceCheckedAt, ...scopeMeta };
}
