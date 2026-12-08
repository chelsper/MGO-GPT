import { usablePipelineName } from "./pipelineNxtNames";

const DAY = 24 * 60 * 60_000;
const FULL_SCAN_INTERVAL = 7 * DAY;
const usableTime = value => typeof value === "string" && Number.isFinite(Date.parse(value));

export function createPipelineNxtRun(state, { actorId, connectionKey, action, now = Date.now() }) {
  const previous = state.published_meta;
  const sameSource = previous?.version === 1 && String(previous.actorId) === String(actorId) &&
    Boolean(connectionKey) && previous.connectionKey === connectionKey;
  const incremental = action !== "full" && sameSource && Boolean(state.published_at) &&
    usableTime(previous.watermark) && usableTime(previous.fullCheckedAt) &&
    Date.parse(previous.fullCheckedAt) <= Date.parse(previous.watermark) &&
    Date.parse(previous.watermark) <= now && now - Date.parse(previous.fullCheckedAt) < FULL_SCAN_INTERVAL;
  const run = { startedAt: new Date(now).toISOString(), mode: incremental ? "incremental" : "full",
    phase: "list", stream: incremental ? "modified" : "all", streamIds: [], offset: 0, total: null,
    rows: [], names: {}, nameCheckedAt: {}, nameIds: [], nameIndex: 0, missingNames: 0, nameCacheVersion: 1,
    connectionKey, actorId: String(actorId), fullCheckedAt: incremental ? previous.fullCheckedAt : new Date(now).toISOString() };
  // Replay a day to tolerate provider indexing delays. Advance only after publication.
  if (incremental) run.since = new Date(Date.parse(previous.watermark) - DAY).toISOString();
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
  return { version: 1, actorId: run.actorId, connectionKey: run.connectionKey,
    watermark: run.startedAt, fullCheckedAt: run.fullCheckedAt };
}
