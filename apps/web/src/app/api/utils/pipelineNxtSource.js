import { randomUUID } from "node:crypto";
import { blackbaudApiFetch, getValidBlackbaudConnection } from "./blackbaud";
import { normalizeLinkedOpportunity } from "./prospectOpportunityRefresh";
import { claimPipelineNxtSource, readPipelineNxtSource, savePipelineNxtSource, savePipelineNxtNames, savedPipelineConstituentNames, checkpointPipelineNxtRun, pausePipelineNxtSource, PIPELINE_BACKGROUND_TURNS } from "./pipelineNxtSourceStore";
import { advancePipelineScope, pipelineScopeTransport, PIPELINE_SCOPE_BATCH } from "./pipelineQueryScope";
import { createPipelineNxtRun, pipelinePublicationMeta } from "./pipelineNxtRefreshPlan";
import { freshPipelineName, preparePipelineNames, usablePipelineName } from "./pipelineNxtNames";

export const PIPELINE_NXT_LIMIT = 20000;
const PAGE_SIZE = 250;
const LIST_PATH = "/opportunity/v1/opportunities";
const numericId = value => /^[1-9]\d{0,15}$/.test(String(value || ""));
const invalid = () => Object.assign(new Error("NXT returned an incomplete or changing list. Restart the refresh; the last complete report is still available."), { restartRequired: true });

export function pipelineNxtStatus(state, actorId) {
  const run = state?.run;
  return { publishedAt: state?.published_at || null, count: state?.published_rows?.length || 0,
    mode: run?.mode || "full", fullCheckedAt: state?.published_meta?.fullCheckedAt || null,
    publicationScope: state?.published_meta?.scope || "all", globalCheckedAt: state?.published_meta?.watermark || null,
    queryId: run?.queryId || null, queryConstituentCount: run?.queryConstituentCount ?? null, nextTurnAt: run?.query?.nextPollAt || null,
    queryRecheckedCount: run?.queryRecheckedCount || 0,
    missingOpportunities: run?.missingOpportunities ?? state?.published_rows?.filter(row => row.not_seen).length ?? 0,
    status: run?.status || "idle", phase: run?.phase || null, fetched: run?.rows?.length || run?.fetched || 0,
    namesRemaining: run?.phase === "names" ? run.nameIds.length - run.nameIndex : 0,
    missingNames: run?.missingNames || 0, message: state?.native_pending?.length ? "A saved administrator edit needs NXT confirmation. Use Check sync status on that opportunity before refreshing." : run?.message || null, retryAt: run?.retryAt || null,
    pendingAdminChange: Boolean(state?.native_pending?.length),
    opportunitiesPublished: Boolean(run?.opportunitiesPublished), namesReused: run?.namesReused || 0, namesUpdated: run?.namesUpdated || 0,
    restartRequired: Boolean(run?.restartRequired),
    backgroundEnabled: Boolean(state?.background_enabled && run?.status !== "complete" && !run?.restartRequired && !run?.connectionRequired && (state?.background_turns || 0) < PIPELINE_BACKGROUND_TURNS),
    backgroundLimitReached: Boolean(run && run.status !== "complete" && (state?.background_turns || 0) >= PIPELINE_BACKGROUND_TURNS),
    canResume: Boolean(run && run.status !== "complete" && String(state.actor_id) === String(actorId)),
    busyUntil: state?.lease_until || null, busy: Date.parse(state?.lease_until || "") > Date.now() };
}

export function normalizePipelineNxtRow(remote, checkedAt) {
  if (!numericId(remote?.id) || !numericId(remote?.constituent_id) ||
      (remote.fundraisers !== undefined && (!Array.isArray(remote.fundraisers) || remote.fundraisers.some(person => !numericId(person?.constituent_id))))) throw invalid();
  const nxtId = String(remote.id);
  const saved = { blackbaud_opportunity_id: nxtId };
  const statusMissing = remote.status == null || (typeof remote.status === "string" && !remote.status.trim());
  let normalized;
  // A missing stage is reviewable source data, not proof that an ask is active.
  // Keep the stricter normalizer unchanged for individual opportunity edits.
  try { normalized = normalizeLinkedOpportunity(statusMissing ? { ...remote, status: "Status not recorded" } : remote, saved, String(remote.constituent_id)); }
  catch { throw invalid(); }
  return { ...normalized, id: `nxt:${nxtId}`, blackbaud_opportunity_id: nxtId,
    ...(statusMissing ? { status_missing: true, opportunity_status: "Needs review", current_stage: "Status not recorded" } : {}),
    blackbaud_constituent_id: String(remote.constituent_id),
    fundraiser_ids: remote.fundraisers === undefined ? null : [...new Set(remote.fundraisers.map(person => String(person.constituent_id)))],
    available: Object.fromEntries(["ask_amount", "expected_date", "funded_amount", "funded_date"].map(key => [key, remote[key] !== undefined])),
    nxt_checked_at: checkedAt, constituent_name: null };
}

export function validatePipelinePage(payload, run) {
  if (!Array.isArray(payload?.value) || payload.value.length > PAGE_SIZE ||
      !Number.isSafeInteger(payload.count) || payload.count < 0 || payload.count > PIPELINE_NXT_LIMIT ||
      (run.total !== null && payload.count !== run.total)) throw invalid();
  const nextOffset = run.offset + payload.value.length;
  if (nextOffset > payload.count || (!payload.value.length && nextOffset < payload.count)) throw invalid();
  if (payload.next_link) {
    let next;
    try { next = new URL(payload.next_link, "https://api.sky.blackbaud.com"); } catch { throw invalid(); }
    if (next.origin !== "https://api.sky.blackbaud.com" || next.pathname !== LIST_PATH ||
        (nextOffset < payload.count && (!/^\d+$/.test(next.searchParams.get("offset") || "") ||
          Number(next.searchParams.get("offset")) !== nextOffset))) throw invalid();
  }
  // Filtered lists can include a redundant link even when count is exhausted.
  // Never follow it: count/offset completion still requires every unique row.
  return { nextOffset, complete: nextOffset === payload.count };
}

export async function advancePipelineNxtRun(run, { get, names, query, checkpoint, now = () => Date.now() }) {
  const started = now();
  let calls = 0;
  run.status = "running";
  run.message = null;
  run.retryAt = null;
  run.nameCheckedAt ||= {};
  run.nameRefreshedIds ||= [];
  const rowsById = new Map(run.rows.map((row, index) => [row.blackbaud_opportunity_id, index]));
  let streamIds = new Set(run.streamIds || run.rows.map(row => row.blackbaud_opportunity_id));
  // The request never performs NXT writes or unbounded retries. Progress is
  // checkpointed between turns; only a complete opportunity scan replaces the
  // visible source. New runs then enrich names separately; old runs remain resumable.
  try {
    if (run.phase === "query") {
      await advancePipelineScope(run, { query, checkpoint, now });
      return run;
    }
    // Absence evidence must predate concurrent app writes, even when a scan
    // pauses for hours before its final page or name check completes.
    if (run.phase === "list") run.opportunityScanStartedAt ||= run.startedAt || new Date(now()).toISOString();
    const scopeIds = run.mode === "query" ? run.queryScanConstituentIds || run.queryConstituentIds : null;
    if (run.mode === "query" && (!Array.isArray(scopeIds) || scopeIds.length > 10000 ||
        scopeIds.some(id => typeof id !== "string" || !numericId(id)) || new Set(scopeIds).size !== scopeIds.length)) throw invalid();
    while (calls < 8 && now() - started < 16_000) {
      if (run.phase === "list") {
        const scoped = scopeIds ? scopeIds.slice(run.queryBatch * PIPELINE_SCOPE_BATCH, (run.queryBatch + 1) * PIPELINE_SCOPE_BATCH) : null;
        if (scoped && !scoped.length) {
          run.phase = "names"; preparePipelineNames(run, now()); break;
        }
        calls++;
        const filters = scoped ? { constituent_id: scoped.join(",") } : run.mode === "incremental" ? { [run.stream === "added" ? "date_added" : "last_modified"]: run.since } : {};
        const payload = await get(LIST_PATH, { limit: PAGE_SIZE, offset: run.offset, include_inactive: true, ...filters });
        const page = validatePipelinePage(payload, run);
        const checkedAt = new Date(now()).toISOString();
        const rows = payload.value.map(row => normalizePipelineNxtRow(row, checkedAt));
        const pageIds = new Set();
        for (const row of rows) {
          const id = row.blackbaud_opportunity_id;
          if (scoped && !scoped.includes(row.blackbaud_constituent_id)) throw invalid();
          if (streamIds.has(id) || pageIds.has(id)) throw invalid();
          pageIds.add(id);
        }
        if (rowsById.size + rows.filter(row => !rowsById.has(row.blackbaud_opportunity_id)).length > PIPELINE_NXT_LIMIT) throw invalid();
        for (const row of rows) {
          const id = row.blackbaud_opportunity_id;
          // The created and modified streams can overlap; each opportunity appears once.
          if (rowsById.has(id)) run.rows[rowsById.get(id)] = row;
          else { rowsById.set(id, run.rows.length); run.rows.push(row); }
          streamIds.add(id);
        }
        run.streamIds = [...streamIds];
        run.offset = page.nextOffset;
        run.total = payload.count;
        if (page.complete) {
          if (scoped && (run.queryBatch + 1) * PIPELINE_SCOPE_BATCH < scopeIds.length) {
            run.queryBatch++; run.offset = 0; run.total = null; continue;
          }
          if (run.mode === "incremental" && run.stream === "modified") {
            run.stream = "added"; run.offset = 0; run.total = null;
            run.streamIds = []; streamIds = new Set();
            continue;
          }
          run.phase = "names";
          if (run.nameCacheVersion === 1) {
            preparePipelineNames(run, now());
            break;
          }
          run.nameIds = [...new Set(run.rows.map(row => row.blackbaud_constituent_id))];
          run.nameIndex = 0;
        }
      } else {
        if (run.nameIndex >= run.nameIds.length) { run.status = "complete"; break; }
        const id = run.nameIds[run.nameIndex];
        if (run.nameIndex % PAGE_SIZE === 0 && run.namesBatchStart !== run.nameIndex) {
          const missing = run.nameIds.slice(run.nameIndex, run.nameIndex + PAGE_SIZE).filter(key => !run.names[key]);
          const cached = missing.length ? await names(missing) : {};
          for (const key of missing) {
            if (!usablePipelineName(cached[key])) continue;
            run.names[key] = cached[key].trim();
            // A local database read is not a fresh NXT name check.
            run.nameCheckedAt[key] = run.nameCacheVersion === 1 ? null : new Date(now()).toISOString();
          }
          run.namesBatchStart = run.nameIndex;
        }
        let name = run.names[id];
        if (!name || (run.nameCacheVersion === 1 && !freshPipelineName(run, id, now()))) {
          calls++;
          try {
            const constituent = await get(`/constituent/v1/constituents/${encodeURIComponent(id)}`);
            if (String(constituent?.id) !== id || typeof constituent.name !== "string" || !constituent.name.trim()) throw invalid();
            name = constituent.name.trim();
          } catch (error) {
            if (![403, 404].includes(Number(error?.httpStatus))) throw error;
            name = "Name unavailable";
            run.missingNames++;
          }
          run.names[id] = name;
          run.nameCheckedAt[id] = new Date(now()).toISOString();
          run.namesUpdated = (run.namesUpdated || 0) + 1;
          run.nameRefreshedIds.push(id);
        }
        run.nameIndex++;
      }
    }
    if (run.phase === "names" && run.nameIndex >= run.nameIds.length) run.status = "complete";
  } catch (error) {
    run.status = "paused";
    run.restartRequired = Boolean(error?.restartRequired);
    const wait = Number(error?.retryAfterMs);
    const rateLimited = Number(error?.httpStatus) === 429 || wait > 0 || /QuotaExceeded/.test(error?.name || "");
    run.retryAt = new Date(now() + Math.max(60_000, Number.isFinite(wait) ? wait : 0)).toISOString();
    run.message = run.opportunitiesReady && !error?.restartRequired
      ? rateLimited ? "Opportunity updates are saved. NXT has paused donor-name checks; resume after the pause."
        : "Opportunity updates are saved. Donor-name checks paused; resume to finish them."
      : error?.restartRequired ? run.mode === "query"
        ? "The targeted refresh could not be verified. Your saved pipeline is unchanged. Check the query and start a new targeted refresh."
        : invalid().message : rateLimited
      ? "NXT has paused requests. Your saved report is unchanged; resume after the pause."
      : "NXT could not finish the refresh. Your saved report is unchanged. Check your NXT connection, then resume.";
  }
  return run;
}

export function finishPipelineNxtRows(run, previousRows) {
  const rows = run.rows.map(row => ({ ...row, constituent_name: run.names[row.blackbaud_constituent_id] ||
      (run.nameCacheVersion === 1 && run.status !== "complete" ? "Name updating" : "Name unavailable"),
    nxt_name_checked_at: run.nameCheckedAt?.[row.blackbaud_constituent_id] || null }));
  const seen = new Set(rows.map(row => row.blackbaud_opportunity_id));
  const refreshedNames = new Set(run.nameRefreshedIds || []);
  const checkedScope = run.mode === "query" && (run.opportunitiesReady || run.status === "complete")
    ? new Set(run.queryScanConstituentIds || run.queryConstituentIds || []) : new Set();
  // Absence from a list is not proof of deletion or closure.
  rows.push(...previousRows.filter(row => !seen.has(row.blackbaud_opportunity_id))
    .map(row => {
      const absent = run.mode === "query" ? checkedScope.has(row.blackbaud_constituent_id) : run.mode !== "incremental";
      const retained = absent ? { ...row, not_seen: true,
        ...(run.opportunityScanStartedAt || run.startedAt ? { not_seen_checked_at: run.opportunityScanStartedAt || run.startedAt } : {}) } : row;
      const id = row.blackbaud_constituent_id;
      // A changed or unavailable name applies to every saved opportunity for
      // that exact constituent; financial fields and their check dates do not.
      return refreshedNames.has(id) ? { ...retained, constituent_name: run.names[id],
        nxt_name_checked_at: run.nameCheckedAt[id] || null } : retained;
    }));
  if (rows.length > PIPELINE_NXT_LIMIT) throw invalid();
  return rows;
}

export async function refreshPipelineNxtSource({ actor, origin, action }) {
  if (action === "pause") {
    const accepted = await pausePipelineNxtSource(actor.id);
    return { ...pipelineNxtStatus(await readPipelineNxtSource(), actor.id), accepted };
  }
  const token = randomUUID();
  const state = await claimPipelineNxtSource(actor.id, token, action);
  if (!state) return { ...(pipelineNxtStatus(await readPipelineNxtSource(), actor.id)), accepted: false,
    message: "A refresh is already running, is waiting for NXT, or belongs to another manager. Reload its status before continuing." };
  let run = state.run || { startedAt: new Date().toISOString(), phase: "list", offset: 0, total: null,
    rows: [], names: {}, nameIds: [], nameIndex: 0, missingNames: 0 };
  if (run.restartRequired) {
    await savePipelineNxtSource(token, run, null);
    return { ...pipelineNxtStatus({ ...state, run, lease_until: null }, actor.id), accepted: false };
  }
  try {
    const connection = await getValidBlackbaudConnection(actor.id, origin);
    if (!connection?.access_token) throw new Error("connection unavailable");
    run.connectionRequired = false;
    const connectionKey = String(connection.connected_at || "");
    if (!state.run) run = createPipelineNxtRun(state, { actorId: actor.id, connectionKey, action });
    if (run.connectionKey !== undefined && run.connectionKey !== connectionKey) throw invalid();
    run.connectionKey = connectionKey;
    if (Date.now() - Date.parse(run.startedAt) > 24 * 60 * 60_000) throw invalid();
    await advancePipelineNxtRun(run, {
      get: (path, searchParams) => blackbaudApiFetch(path, { userId: actor.id, authUserId: actor.id, origin,
        method: "GET", maxRetries: 0, timeoutMs: 8000, searchParams }),
      names: savedPipelineConstituentNames,
      ...(run.mode === "query" ? { query: pipelineScopeTransport(actor, origin), checkpoint: value => checkpointPipelineNxtRun(token, value) } : {}),
    });
  } catch (error) {
    run.status = "paused"; run.restartRequired = Boolean(error?.restartRequired);
    run.connectionRequired = !run.restartRequired;
    run.message = error?.restartRequired ? "The source connection changed or this scan expired. Restart the refresh to keep the report consistent." : "Connect your NXT account, then resume the refresh. Your saved report is unchanged.";
  }
  let published = null;
  const namesOnly = Boolean(state.run?.opportunitiesPublished);
  if (!run.restartRequired && (run.status === "complete" || run.opportunitiesReady)) {
    try { published = finishPipelineNxtRows(run, state.published_rows || []); }
    catch { run.status = "paused"; run.restartRequired = true; run.message = invalid().message; }
  }
  if (published) {
    try {
      run.publicationMeta ||= pipelinePublicationMeta(run);
      run.missingOpportunities = published.filter(row => row.not_seen).length;
      run.opportunitiesPublished = true;
    } catch {
      published = null; run.status = "paused"; run.restartRequired = true;
      run.message = "The saved refresh history needs a full check. Your previous report is unchanged. Use Check all opportunities.";
    }
  }
  const storedRun = published && run.status === "complete" ? { status: "complete", phase: "complete", startedAt: run.startedAt,
    mode: run.mode || "full", fetched: run.rows.length, missingNames: run.missingNames,
    ...(run.mode === "query" ? { queryId: run.queryId, queryConstituentCount: run.queryConstituentCount,
      queryRecheckedCount: run.queryRecheckedCount || 0 } : {}), missingOpportunities: run.missingOpportunities || 0,
    opportunitiesPublished: true, namesReused: run.namesReused || 0, namesUpdated: run.namesUpdated || 0,
    publicationMeta: run.publicationMeta } : run;
  const save = namesOnly && published ? savePipelineNxtNames : savePipelineNxtSource;
  if (!(await save(token, storedRun, published))) {
    return { ...pipelineNxtStatus(await readPipelineNxtSource(), actor.id), accepted: false,
      message: "This refresh turn expired. Reload status and resume; your last complete report is unchanged." };
  }
  return { ...pipelineNxtStatus(await readPipelineNxtSource(), actor.id), accepted: true };
}
