const DAY = 24 * 60 * 60_000;
export const PIPELINE_NAME_MAX_AGE = 30 * DAY;

export function usablePipelineName(value) {
  return typeof value === "string" && Boolean(value.trim()) &&
    !["Name unavailable", "Name updating"].includes(value.trim());
}

export function freshPipelineName(run, id, now) {
  const checked = Date.parse(run.nameCheckedAt?.[id] || "");
  return usablePipelineName(run.names[id]) && Number.isFinite(checked) &&
    checked <= now && now - checked < PIPELINE_NAME_MAX_AGE;
}

export function preparePipelineNames(run, now) {
  const ids = [...new Set(run.rows.map(row => row.blackbaud_constituent_id))];
  run.nameIds = ids.filter(id => !freshPipelineName(run, id, now));
  // Missing names first, then the oldest known names. Financial updates do not
  // wait for this queue; its original check dates survive pauses and reuse.
  run.nameIds.sort((a, b) => Number(usablePipelineName(run.names[a])) - Number(usablePipelineName(run.names[b])) ||
    (Date.parse(run.nameCheckedAt[a] || "") || 0) - (Date.parse(run.nameCheckedAt[b] || "") || 0) || a.localeCompare(b));
  run.nameIndex = 0;
  run.namesReused = ids.length - run.nameIds.length;
  run.namesUpdated = 0;
  run.opportunitiesReady = true;
  if (!run.nameIds.length) run.status = "complete";
}
