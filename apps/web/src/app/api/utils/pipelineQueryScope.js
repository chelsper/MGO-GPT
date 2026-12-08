import { createHash } from "node:crypto";
import { blackbaudApiFetch, createBlackbaudQueryJob, getBlackbaudQueryJob, downloadBlackbaudQueryResultWithMetadata } from "./blackbaud";
import { decodeResult, visitResultCsv } from "./dashboardQueryResults";
import { getQueryJobMetadataRowCount } from "./savedQueryExecution";

export const PIPELINE_SCOPE_QUERY = "-695249";
export const PIPELINE_SCOPE_BATCH = 50;
const MAX_SCOPE = 5000;
const MAX_BYTES = 12 * 1024 * 1024;
const invalid = () => Object.assign(new Error("The query could not be verified. The saved pipeline is unchanged. Check the query, then start a new targeted refresh."), { restartRequired: true });

export function mergePipelineQueryCoverage(previous, ids = [], checkedAt = null) {
  if (previous != null && (typeof previous !== "object" || Array.isArray(previous))) throw invalid();
  const coverage = { ...previous };
  if (Object.keys(coverage).length > 20000 || Object.entries(coverage).some(([id, date]) =>
    !/^[1-9]\d{0,15}$/.test(id) || typeof date !== "string" || !Number.isFinite(Date.parse(date)))) throw invalid();
  if (!Array.isArray(ids) || ids.length > MAX_SCOPE * 2 || ids.some(id => typeof id !== "string" || !/^[1-9]\d{0,15}$/.test(id)) ||
      (ids.length && (typeof checkedAt !== "string" || !Number.isFinite(Date.parse(checkedAt))))) throw invalid();
  for (const id of ids) {
    if (!(Date.parse(coverage[id]) > Date.parse(checkedAt))) coverage[id] = checkedAt;
  }
  if (Object.keys(coverage).length > 20000) throw invalid();
  return coverage;
}

export function savedPipelineQueryScope(meta) {
  const scope = meta?.queryScope;
  if (!scope) return null;
  if (scope.queryId !== PIPELINE_SCOPE_QUERY || !Array.isArray(scope.constituentIds) || scope.constituentIds.length > MAX_SCOPE ||
      scope.constituentIds.some(id => typeof id !== "string" || !/^[1-9]\d{0,15}$/.test(id)) ||
      new Set(scope.constituentIds).size !== scope.constituentIds.length || typeof scope.checkedAt !== "string" || !Number.isFinite(Date.parse(scope.checkedAt))) throw invalid();
  return structuredClone(scope);
}

export function inspectPipelineScope(query) {
  if (String(query?.id) !== PIPELINE_SCOPE_QUERY || query.type_id !== 18 || query.type !== "Constituent" ||
      query.can_execute === false || query.has_ask_fields || !["SingleRow", "MultiRow"].includes(query.result_layout)) throw invalid();
  const candidates = []; let nodes = 0;
  const visit = (node, depth = 0) => {
    if (++nodes > 1000 || depth > 12 || !node || typeof node !== "object") throw invalid();
    if ((node.select_fields !== undefined && !Array.isArray(node.select_fields)) ||
        (node.child_selects !== undefined && !Array.isArray(node.child_selects))) throw invalid();
    for (const selected of node.select_fields || []) {
      const field = selected?.query_field;
      // The constituent's own system ID, not spouse, import, lookup or opportunity IDs.
      if (field?.id === 349 && field.available_field_name === "System Record ID" && field.node_path?.length === 1 &&
          String(field.node_path[0]?.id) === "296") candidates.push(field.selected_field_name);
    }
    for (const child of node.child_selects || []) visit(child, depth + 1);
  };
  visit(query);
  if (candidates.length !== 1 || typeof candidates[0] !== "string" || !candidates[0].trim() || candidates[0].length > 200) throw invalid();
  const source = Object.fromEntries(["id", "type_id", "result_layout", "select_fields", "child_selects", "filter_fields", "sort_fields",
    "constituent_filters", "advanced_processing_options", "gift_processing_options", "suppress_duplicates", "output_limit"].map(key => [key, query[key] ?? null]));
  let values = 0;
  const canonical = (value, depth = 0) => {
    if (++values > 20000 || depth > 25) throw invalid();
    return Array.isArray(value) ? value.map(item => canonical(item, depth + 1)) : value && typeof value === "object"
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key], depth + 1)])) : value;
  };
  return { header: candidates[0].trim(), fingerprint: createHash("sha256").update(JSON.stringify(canonical(source))).digest("hex") };
}

export function parsePipelineScope(file, expectedRows, header) {
  if (!Number.isSafeInteger(expectedRows) || expectedRows < 0) throw invalid();
  const ids = new Set(); let column = -1;
  const { rowCount } = visitResultCsv(decodeResult(file, { maxBytes: MAX_BYTES }), { maxRows: 20000, maxColumns: 100,
    onHeaders(headers) { column = headers.indexOf(header); if (column < 0) throw invalid(); },
    onRow(row) {
      const id = row[column].trim();
      if (!/^[1-9]\d{0,15}$/.test(id)) throw invalid();
      ids.add(id); if (ids.size > MAX_SCOPE) throw invalid();
    },
  });
  if (rowCount !== expectedRows) throw invalid();
  return [...ids];
}

export function pipelineScopeResultUrl(uri) {
  let url; try { url = new URL(uri); } catch { throw invalid(); }
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash ||
      !(url.hostname === "api.sky.blackbaud.com" || url.hostname === "nsa-pusa01.app.blackbaud.net" ||
        /^[a-z0-9]{3,24}\.blob\.core\.windows\.net$/.test(url.hostname))) throw invalid();
  return url.href;
}

export function pipelineScopeTransport(actor, origin) {
  const options = { userId: actor.id, authUserId: actor.id, origin, timeoutMs: 8000, maxRetries: 0 };
  return {
    metadata: () => blackbaudApiFetch(`/query/queries/${PIPELINE_SCOPE_QUERY}`, { ...options, searchParams: { product: "RE", module: "None" } }),
    create: () => createBlackbaudQueryJob({ ...options, queryId: PIPELINE_SCOPE_QUERY }),
    poll: jobId => getBlackbaudQueryJob({ ...options, jobId }),
    download: uri => downloadBlackbaudQueryResultWithMetadata(pipelineScopeResultUrl(uri), { ...options, maxBytes: MAX_BYTES, redirect: "error" }),
  };
}

// One bounded stage per request. No raw CSV, signed download URL or donor name is persisted.
export async function advancePipelineScope(run, { query, checkpoint, now = () => Date.now() }) {
  const scope = run.query;
  if (!scope || run.queryId !== PIPELINE_SCOPE_QUERY) throw invalid();
  if (scope.stage === "metadata") {
    Object.assign(scope, inspectPipelineScope(await query.metadata()), { stage: "create" });
  } else if (scope.stage === "create") {
    scope.stage = "creating";
    // Fence the submission first so a lost response cannot silently create another job.
    if (!(await checkpoint(run))) throw invalid();
    let job;
    try { job = await query.create(); }
    catch (error) {
      if ([401, 429].includes(Number(error?.httpStatus)) || error?.retryAfterMs > 0) { scope.stage = "create"; throw error; }
      throw invalid();
    }
    if (typeof job?.id !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(job.id)) throw invalid();
    scope.jobId = job.id; scope.stage = "poll"; scope.polls = 0; scope.nextPollAt = new Date(now() + 3000).toISOString();
  } else if (["poll", "download"].includes(scope.stage)) {
    if (Date.parse(scope.nextPollAt || "") > now()) return;
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(scope.jobId || "")) throw invalid();
    const job = await query.poll(scope.jobId);
    if (job?.id !== scope.jobId) throw invalid();
    if (job.status !== "Completed") {
      if (!["Pending", "Queued", "Running", "InProgress", "NotStarted"].includes(job.status) || ++scope.polls > 30) throw invalid();
      scope.nextPollAt = new Date(now() + 3000).toISOString(); scope.stage = "poll"; return;
    }
    scope.nextPollAt = null;
    if (scope.stage === "poll") { scope.stage = "download"; return; }
    const file = await query.download(pipelineScopeResultUrl(job.sas_uri));
    try { run.queryConstituentIds = parsePipelineScope(file, getQueryJobMetadataRowCount(job), scope.header); }
    catch { throw invalid(); }
    scope.stage = "verify";
  } else if (scope.stage === "verify") {
    if (inspectPipelineScope(await query.metadata()).fingerprint !== scope.fingerprint) throw invalid();
    run.queryConstituentCount = run.queryConstituentIds.length;
    // A person may leave the query when their final opportunity is deleted.
    // Recheck the prior cohort in NXT; query absence alone proves nothing.
    const previous = savedPipelineQueryScope({ queryScope: run.priorQueryScope });
    run.queryScanConstituentIds = [...new Set([...run.queryConstituentIds, ...(previous?.constituentIds || [])])];
    run.queryRecheckedCount = run.queryScanConstituentIds.length - run.queryConstituentCount;
    run.queryBatch = 0; run.phase = "list"; scope.stage = "complete";
  } else throw invalid();
}
