import { randomUUID } from "node:crypto";
import { blackbaudApiFetch, getValidBlackbaudConnection } from "./blackbaud";
import { normalizeLinkedOpportunity } from "./prospectOpportunityRefresh";
import { claimPipelineNxtSource, readPipelineNxtSource, savePipelineNxtSource, savedPipelineConstituentNames } from "./pipelineNxtSourceStore";

export const PIPELINE_NXT_LIMIT = 20000;
const PAGE_SIZE = 250;
const LIST_PATH = "/opportunity/v1/opportunities";
const numericId = value => /^[1-9]\d{0,15}$/.test(String(value || ""));
const invalid = () => Object.assign(new Error("NXT returned an incomplete or changing list. Restart the refresh; the last complete report is still available."), { restartRequired: true });

export function pipelineNxtStatus(state, actorId) {
  const run = state?.run;
  return { publishedAt: state?.published_at || null, count: state?.published_rows?.length || 0,
    status: run?.status || "idle", phase: run?.phase || null, fetched: run?.rows?.length || run?.fetched || 0,
    namesRemaining: run?.phase === "names" ? run.nameIds.length - run.nameIndex : 0,
    missingNames: run?.missingNames || 0, message: run?.message || null, retryAt: run?.retryAt || null,
    restartRequired: Boolean(run?.restartRequired),
    canResume: Boolean(run && run.status !== "complete" && String(state.actor_id) === String(actorId)),
    busyUntil: state?.lease_until || null, busy: Date.parse(state?.lease_until || "") > Date.now() };
}

export function normalizePipelineNxtRow(remote, checkedAt) {
  if (!numericId(remote?.id) || !numericId(remote?.constituent_id) ||
      (remote.fundraisers !== undefined && (!Array.isArray(remote.fundraisers) || remote.fundraisers.some(person => !numericId(person?.constituent_id))))) throw invalid();
  const nxtId = String(remote.id);
  const saved = { blackbaud_opportunity_id: nxtId };
  let normalized;
  try { normalized = normalizeLinkedOpportunity(remote, saved, String(remote.constituent_id)); }
  catch { throw invalid(); }
  return { ...normalized, id: `nxt:${nxtId}`, blackbaud_opportunity_id: nxtId,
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
        Number(next.searchParams.get("offset")) !== nextOffset || nextOffset >= payload.count) throw invalid();
  } else if (nextOffset < payload.count) throw invalid();
  return { nextOffset, complete: nextOffset === payload.count };
}

export async function advancePipelineNxtRun(run, { get, names, now = () => Date.now() }) {
  const started = now();
  let calls = 0;
  run.status = "running";
  run.message = null;
  run.retryAt = null;
  // The request never performs NXT writes or unbounded retries. Progress is
  // checkpointed between turns; only a complete scan replaces the visible source.
  try {
    while (calls < 8 && now() - started < 16_000) {
      if (run.phase === "list") {
        calls++;
        const payload = await get(LIST_PATH, { limit: PAGE_SIZE, offset: run.offset, include_inactive: true });
        const page = validatePipelinePage(payload, run);
        const checkedAt = new Date(now()).toISOString();
        const rows = payload.value.map(row => normalizePipelineNxtRow(row, checkedAt));
        const ids = new Set(run.rows.map(row => row.blackbaud_opportunity_id));
        for (const row of rows) {
          if (ids.has(row.blackbaud_opportunity_id)) throw invalid();
          ids.add(row.blackbaud_opportunity_id);
        }
        run.rows.push(...rows);
        run.offset = page.nextOffset;
        run.total = payload.count;
        if (page.complete) {
          run.phase = "names";
          run.nameIds = [...new Set(run.rows.map(row => row.blackbaud_constituent_id))];
          run.nameIndex = 0;
        }
      } else {
        if (run.nameIndex >= run.nameIds.length) { run.status = "complete"; break; }
        const id = run.nameIds[run.nameIndex];
        let name = run.names[id];
        if (!name && run.nameIndex % PAGE_SIZE === 0) {
          const cached = await names(run.nameIds.slice(run.nameIndex, run.nameIndex + PAGE_SIZE));
          Object.assign(run.names, cached);
          name = run.names[id];
        }
        if (!name) {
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
    run.message = error?.restartRequired ? invalid().message : rateLimited
      ? "NXT has paused requests. Your saved report is unchanged; resume after the pause."
      : "NXT could not finish the refresh. Your saved report is unchanged. Check your NXT connection, then resume.";
  }
  return run;
}

export function finishPipelineNxtRows(run, previousRows) {
  const rows = run.rows.map(row => ({ ...row, constituent_name: run.names[row.blackbaud_constituent_id] || "Name unavailable" }));
  const seen = new Set(rows.map(row => row.blackbaud_opportunity_id));
  // Absence from a list is not proof of deletion or closure.
  rows.push(...previousRows.filter(row => !seen.has(row.blackbaud_opportunity_id)).map(row => ({ ...row, not_seen: true })));
  if (rows.length > PIPELINE_NXT_LIMIT) throw invalid();
  return rows;
}

export async function refreshPipelineNxtSource({ actor, origin, action }) {
  const token = randomUUID();
  const state = await claimPipelineNxtSource(actor.id, token, action);
  if (!state) return { ...(pipelineNxtStatus(await readPipelineNxtSource(), actor.id)), accepted: false,
    message: "A refresh is already running, is waiting for NXT, or belongs to another manager. Reload its status before continuing." };
  const run = state.run || { startedAt: new Date().toISOString(), phase: "list", offset: 0, total: null,
    rows: [], names: {}, nameIds: [], nameIndex: 0, missingNames: 0 };
  if (run.restartRequired) {
    await savePipelineNxtSource(token, run, null);
    return { ...pipelineNxtStatus({ ...state, run, lease_until: null }, actor.id), accepted: false };
  }
  try {
    const connection = await getValidBlackbaudConnection(actor.id, origin);
    if (!connection?.access_token) throw new Error("connection unavailable");
    const connectionKey = String(connection.connected_at || "");
    if (run.connectionKey !== undefined && run.connectionKey !== connectionKey) throw invalid();
    run.connectionKey = connectionKey;
    if (Date.now() - Date.parse(run.startedAt) > 24 * 60 * 60_000) throw invalid();
    await advancePipelineNxtRun(run, {
      get: (path, searchParams) => blackbaudApiFetch(path, { userId: actor.id, authUserId: actor.id, origin,
        method: "GET", maxRetries: 0, timeoutMs: 8000, searchParams }),
      names: savedPipelineConstituentNames,
    });
  } catch (error) {
    run.status = "paused"; run.restartRequired = Boolean(error?.restartRequired);
    run.message = error?.restartRequired ? "The source connection changed or this scan expired. Restart the refresh to keep the report consistent." : "Connect your NXT account, then resume the refresh. Your saved report is unchanged.";
  }
  let published = null;
  if (run.status === "complete") {
    try { published = finishPipelineNxtRows(run, state.published_rows || []); }
    catch { run.status = "paused"; run.restartRequired = true; run.message = invalid().message; }
  }
  const storedRun = published ? { status: "complete", phase: "complete", startedAt: run.startedAt,
    fetched: run.rows.length, missingNames: run.missingNames } : run;
  if (!(await savePipelineNxtSource(token, storedRun, published))) {
    return { ...pipelineNxtStatus(await readPipelineNxtSource(), actor.id), accepted: false,
      message: "This refresh turn expired. Reload status and resume; your last complete report is unchanged." };
  }
  return { ...pipelineNxtStatus(await readPipelineNxtSource(), actor.id), accepted: true };
}
