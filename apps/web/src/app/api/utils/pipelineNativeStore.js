import sql from "./sql";
import { ensurePipelineNxtSource, readPipelineNxtSource } from "./pipelineNxtSourceStore";
import { pipelineError } from "./pipelineOpportunityValues";

export async function readNativeContext(nxtId, db = sql) {
  const source = await readPipelineNxtSource(db);
  const rows = source.published_rows.filter(row => row.blackbaud_opportunity_id === nxtId);
  if (rows.length !== 1 || rows[0].not_seen || rows[0].status_missing) throw pipelineError("Refresh or review this opportunity in NXT before editing.");
  const copies = await db`SELECT id FROM prospect_opportunities WHERE blackbaud_opportunity_id = ${nxtId} LIMIT 1`;
  if (copies.length) throw pipelineError("This opportunity now has a linked app record. Reload the pipeline and use its editor.");
  const [pending] = await db`SELECT * FROM pipeline_native_changes WHERE nxt_id = ${nxtId} AND state = 'pending'`;
  return { source, row: rows[0], pending: pending || null };
}

export async function claimNativeChange(receipt, db = sql) {
  // The source-row lock serializes this intent with refresh claims. A pending
  // write has no automatic expiry: a timeout must be verified, never replayed.
  const claimed = await db`WITH eligible AS (UPDATE pipeline_nxt_source SET native_change_id=${receipt.id}::uuid,updated_at=NOW()
    WHERE id=1 AND native_change_id IS NULL AND (lease_until IS NULL OR lease_until <= NOW())
      AND (run IS NULL OR run->>'status' = 'complete')
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(published_rows) row WHERE row = ${JSON.stringify(receipt.source_row)}::jsonb)
      AND NOT EXISTS (SELECT 1 FROM pipeline_native_changes WHERE state = 'pending')
      AND NOT EXISTS (SELECT 1 FROM pipeline_native_changes WHERE id=${receipt.id}::uuid)
      AND NOT EXISTS (SELECT 1 FROM prospect_opportunities WHERE blackbaud_opportunity_id = ${receipt.nxt_id}) RETURNING id)
    INSERT INTO pipeline_native_changes(id,nxt_id,constituent_id,actor_id,operation,patch,before_remote,source_row,funding_gift)
    SELECT ${receipt.id}::uuid,${receipt.nxt_id},${receipt.constituent_id},${receipt.actor_id}::bigint,${receipt.operation},
      ${JSON.stringify(receipt.patch)}::jsonb,${JSON.stringify(receipt.before_remote)}::jsonb,${JSON.stringify(receipt.source_row)}::jsonb,
      ${receipt.funding_gift ? JSON.stringify(receipt.funding_gift) : null}::jsonb FROM eligible
    RETURNING id`;
  if (!claimed.length) throw pipelineError("The report changed, a refresh is unfinished, or another edit needs confirmation. Finish that work, then reopen this editor.");
}

export async function rejectNativeChange(id, db = sql) {
  await db`WITH rejected AS (UPDATE pipeline_native_changes SET state='rejected',completed_at=NOW()
    WHERE id=${id}::uuid AND state='pending' RETURNING id)
    UPDATE pipeline_nxt_source SET native_change_id=NULL,updated_at=NOW()
    WHERE native_change_id IN (SELECT id FROM rejected)`;
}

export async function completeNativeChange(receipt, next, db = sql) {
  const result = await db`WITH locked AS MATERIALIZED (SELECT * FROM pipeline_nxt_source WHERE id=1 FOR UPDATE),
    applied AS (UPDATE pipeline_nxt_source SET published_rows=(SELECT jsonb_agg(CASE
        WHEN row = ${JSON.stringify(receipt.source_row)}::jsonb THEN ${JSON.stringify(next)}::jsonb ELSE row END ORDER BY position)
      FROM locked, jsonb_array_elements(locked.published_rows) WITH ORDINALITY AS items(row,position)),native_change_id=NULL,updated_at=NOW()
      WHERE id IN (SELECT id FROM locked WHERE native_change_id=${receipt.id}::uuid AND (lease_until IS NULL OR lease_until <= NOW())
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(published_rows) row WHERE row=${JSON.stringify(receipt.source_row)}::jsonb))
        AND EXISTS (SELECT 1 FROM pipeline_native_changes WHERE id=${receipt.id}::uuid AND state='pending')
        AND NOT EXISTS (SELECT 1 FROM prospect_opportunities WHERE blackbaud_opportunity_id=${receipt.nxt_id}) RETURNING id)
    UPDATE pipeline_native_changes SET state='complete',completed_at=NOW()
    WHERE id=${receipt.id}::uuid AND state='pending' AND EXISTS (SELECT 1 FROM applied) RETURNING id`;
  if (!result.length) throw pipelineError("NXT was checked, but the saved report changed. This edit remains held for administrator review and will not be resent.");
}

export async function nativeFundingReceipts(nxtId, db = sql) {
  await ensurePipelineNxtSource(db);
  return db`SELECT * FROM pipeline_native_changes WHERE nxt_id=${nxtId} AND state IN ('complete','pending')
    ORDER BY created_at DESC,id DESC LIMIT 201`;
}
