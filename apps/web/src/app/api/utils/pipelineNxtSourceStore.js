import sql from "./sql";

export const PIPELINE_BACKGROUND_TURNS = 24;

export async function ensurePipelineNxtSource(db = sql) {
  await db`DO $pipeline_nxt$
    BEGIN
      IF to_regclass('pipeline_nxt_source') IS NULL THEN
        PERFORM set_config('lock_timeout', '5s', true);
        PERFORM pg_advisory_xact_lock(734019, 91);
        CREATE TABLE IF NOT EXISTS pipeline_nxt_source (
          id integer PRIMARY KEY CHECK (id = 1),
          published_rows jsonb NOT NULL DEFAULT '[]'::jsonb,
          published_at timestamptz,
          published_meta jsonb,
          run jsonb,
          actor_id bigint,
          lease uuid,
          lease_until timestamptz,
          updated_at timestamptz NOT NULL DEFAULT NOW()
        );
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'pipeline_nxt_source'::regclass
          AND attname = 'background_enabled' AND NOT attisdropped) THEN
        PERFORM set_config('lock_timeout', '5s', true);
        PERFORM pg_advisory_xact_lock(734019, 91);
        ALTER TABLE pipeline_nxt_source ADD COLUMN IF NOT EXISTS background_enabled boolean NOT NULL DEFAULT false;
        ALTER TABLE pipeline_nxt_source ADD COLUMN IF NOT EXISTS background_turns integer NOT NULL DEFAULT 0;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'pipeline_nxt_source'::regclass
          AND attname = 'published_meta' AND NOT attisdropped) THEN
        PERFORM set_config('lock_timeout', '5s', true);
        PERFORM pg_advisory_xact_lock(734019, 91);
        ALTER TABLE pipeline_nxt_source ADD COLUMN IF NOT EXISTS published_meta jsonb;
      END IF;
      IF to_regclass('pipeline_native_changes') IS NULL THEN
        PERFORM set_config('lock_timeout', '5s', true);
        PERFORM pg_advisory_xact_lock(734019, 91);
        CREATE TABLE IF NOT EXISTS pipeline_native_changes (
          id uuid PRIMARY KEY, nxt_id text NOT NULL, constituent_id text NOT NULL,
          actor_id bigint NOT NULL, state text NOT NULL DEFAULT 'pending',
          patch jsonb NOT NULL, before_remote jsonb NOT NULL, source_row jsonb NOT NULL,
          funding_gift jsonb, operation text NOT NULL, created_at timestamptz NOT NULL DEFAULT NOW(), completed_at timestamptz
        );
        CREATE UNIQUE INDEX IF NOT EXISTS pipeline_native_one_pending ON pipeline_native_changes(nxt_id) WHERE state = 'pending';
        CREATE INDEX IF NOT EXISTS pipeline_native_history ON pipeline_native_changes(nxt_id,created_at DESC,id DESC);
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'pipeline_nxt_source'::regclass
          AND attname = 'native_change_id' AND NOT attisdropped) THEN
        PERFORM set_config('lock_timeout', '5s', true);
        PERFORM pg_advisory_xact_lock(734019, 91);
        ALTER TABLE pipeline_nxt_source ADD COLUMN IF NOT EXISTS native_change_id uuid;
      END IF;
    END $pipeline_nxt$`;
  await db`INSERT INTO pipeline_nxt_source(id) VALUES (1) ON CONFLICT DO NOTHING`;
}

export async function readPipelineNxtSource(db = sql) {
  await ensurePipelineNxtSource(db);
  const [state] = await db`SELECT *, (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'nxtId', nxt_id)), '[]'::jsonb)
    FROM pipeline_native_changes WHERE state = 'pending') AS native_pending FROM pipeline_nxt_source WHERE id = 1`;
  const pending = new Map((state.native_pending || []).map(item => [item.nxtId, item.id]));
  return { ...state, rows: (state.published_rows || []).map(row => pending.has(row.blackbaud_opportunity_id)
    ? { ...row, pipeline_change_id: pending.get(row.blackbaud_opportunity_id) } : row) };
}

export async function claimPipelineNxtSource(actorId, token, action, db = sql) {
  await ensurePipelineNxtSource(db);
  // One provider scan per organization. A resume never borrows another user's connection.
  const [state] = await db`UPDATE pipeline_nxt_source SET lease = ${token}::uuid,
    lease_until = NOW() + INTERVAL '90 seconds',
    run = CASE WHEN ${action} IN ('start', 'restart', 'full', 'query') THEN NULL ELSE run END,
    background_enabled = true,
    background_turns = CASE WHEN ${action} = 'background' THEN background_turns + 1 ELSE 0 END,
    actor_id = ${actorId}::bigint, updated_at = NOW()
    WHERE id = 1 AND native_change_id IS NULL AND (lease_until IS NULL OR lease_until <= NOW())
      AND NOT EXISTS (SELECT 1 FROM pipeline_native_changes WHERE state = 'pending')
      AND (${action} IN ('restart', 'full', 'query') OR run IS NULL OR run->>'status' = 'complete' OR actor_id = ${actorId}::bigint)
      AND (${action} <> 'start' OR run IS NULL OR run->>'status' = 'complete')
      AND (${action} NOT IN ('start', 'full', 'query') OR published_at IS NULL OR published_at <= NOW() - INTERVAL '30 seconds')
      AND (${action} <> 'continue' OR (actor_id = ${actorId}::bigint AND run IS NOT NULL AND run->>'status' <> 'complete'))
      AND (${action} <> 'background' OR (background_enabled AND background_turns < ${PIPELINE_BACKGROUND_TURNS}
        AND actor_id = ${actorId}::bigint AND run->>'status' IN ('running', 'paused')
        AND COALESCE(run->>'restartRequired', 'false') <> 'true'
        AND run->>'startedAt' IS NOT NULL AND (run->>'startedAt')::timestamptz > NOW() - INTERVAL '24 hours'
        AND (run->'query'->>'nextPollAt' IS NULL OR (run->'query'->>'nextPollAt')::timestamptz <= NOW())))
      AND (run IS NULL OR run->>'retryAt' IS NULL OR (run->>'retryAt')::timestamptz <= NOW())
    RETURNING *`;
  return state || null;
}

export async function savePipelineNxtSource(token, run, published, db = sql, namesOnly = false) {
  const [saved] = await db`UPDATE pipeline_nxt_source SET run = ${JSON.stringify(run)}::jsonb,
    background_enabled = background_enabled AND NOT ${run.status === 'complete' || Boolean(run.restartRequired) || Boolean(run.connectionRequired)},
    published_rows = CASE WHEN ${published !== null} THEN ${JSON.stringify(published || [])}::jsonb ELSE published_rows END,
    published_at = CASE WHEN ${published !== null && !namesOnly} THEN NOW() ELSE published_at END,
    published_meta = CASE WHEN ${published !== null && !namesOnly} THEN ${JSON.stringify(run.publicationMeta || null)}::jsonb ELSE published_meta END,
    lease = NULL, lease_until = NULL, updated_at = NOW()
    WHERE id = 1 AND lease = ${token}::uuid AND lease_until > NOW()
      AND (NOT ${namesOnly} OR (published_at IS NOT NULL
        AND COALESCE(published_meta, 'null'::jsonb) = ${JSON.stringify(run.publicationMeta || null)}::jsonb)) RETURNING id`;
  return Boolean(saved);
}

// Independent of the worker's JSON checkpoint so an in-flight save cannot undo Pause.
export async function pausePipelineNxtSource(actorId, db = sql) {
  await ensurePipelineNxtSource(db);
  const [saved] = await db`UPDATE pipeline_nxt_source SET background_enabled = false, updated_at = NOW()
    WHERE id = 1 AND actor_id = ${actorId}::bigint RETURNING id`;
  return Boolean(saved);
}

export async function pipelineRefreshActor(actorId, db = sql) {
  const [actor] = await db`SELECT id, name, email, role, active FROM users
    WHERE id = ${actorId}::bigint AND active = TRUE LIMIT 1`;
  return actor || null;
}

export async function savePipelineNxtNames(token, run, rows, db = sql) {
  return savePipelineNxtSource(token, run, rows, db, true);
}

export async function checkpointPipelineNxtRun(token, run, db = sql) {
  const [saved] = await db`UPDATE pipeline_nxt_source SET run=${JSON.stringify(run)}::jsonb,updated_at=NOW()
    WHERE id=1 AND lease=${token}::uuid AND lease_until>NOW() RETURNING id`;
  return Boolean(saved);
}

export async function savedPipelineConstituentNames(ids, db = sql) {
  if (!ids.length) return {};
  const rows = await db`SELECT DISTINCT ON (blackbaud_constituent_id) blackbaud_constituent_id, name
    FROM constituents WHERE blackbaud_constituent_id = ANY(${ids}::text[])
      AND NULLIF(BTRIM(name), '') IS NOT NULL ORDER BY blackbaud_constituent_id, updated_at DESC NULLS LAST, id`;
  return Object.fromEntries(rows.map(row => [row.blackbaud_constituent_id, row.name]));
}
