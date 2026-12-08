# Opportunity Pipeline refresh efficiency

## Behavior

- Offset/count pagination no longer requires `next_link`. Optional links remain
  validated, and inconsistent totals, duplicate IDs within a stream, malformed
  records, empty non-final pages, and the 20,000-record cap still stop publication.
- The first successful refresh establishes a full baseline. Subsequent refreshes
  use separate `last_modified` and `date_added` queries, deduplicated by opportunity
  system ID. Both streams use a one-day overlap before the last successful scan's
  **start**, not its completion time, to tolerate delayed indexing.
- Unchanged rows remain unchanged during incremental publication, including their
  checked timestamps and any pre-existing missing-source warnings. Only a full
  scan can mark previously present but absent opportunities for review.
- A full scan is required for legacy/missing metadata, a different manager or NXT
  connection, or a baseline at least seven days old. This happens on an explicit
  refresh request; no new scheduler or background NXT requests are introduced.
- Managers can choose **More refresh options > Check all opportunities** to force
  a full check, with confirmation and the existing authorization/cooldown checks.
- Names saved by the same source less than 24 hours ago can be reused. Missing or
  unavailable names are not treated as fresh cached names. Local constituent-name
  lookups remain preferred to individual NXT requests. Reuse does not renew age.
- Batches remain serial, at most eight NXT GETs per turn, with the existing
  deadline, timeouts, shared-provider cooldown, and zero inline retries. The UI
  waits one second between turns and honors pause/unmount during that wait.

## Safety and storage

`pipeline_nxt_source.published_meta` is an additive nullable JSONB column. Its
idempotent migration uses the existing advisory-lock key and bounded lock timeout.
The actor/connection identity, full-check date, and incremental watermark publish
in the same lease-fenced SQL update as the complete rows. Interrupted work does
not advance metadata. Legacy in-flight work can finish but cannot establish an
incremental baseline; a subsequent full scan is required.

No NXT writes, portfolio ownership changes, opportunity forecasting changes, or
new report permissions are included. The original complete report stays visible
until all pages and required names finish. A changed provider total can still
require a restart; this fix does not conceal inconsistent results.

## Verification

- `npm run build`: mandatory offline workflow tests, route types, TypeScript,
  production bundle, and matching before/after source fingerprint.
- `npm run test:browser`: fictional-data desktop/mobile workflows, including
  incremental no-change preservation, full checks, and pause/resume; external
  requests blocked.
- `check-pipeline-nxt-source-sql.mjs`: disposable embedded PostgreSQL coverage for
  existing-table migration, lease fencing, metadata/snapshot atomicity, cooldowns,
  actor boundaries, and empty-source handling. Native integration tests cover the
  same publication boundary where a disposable PostgreSQL server is available.

The provider's published connector describes offset/count pagination and the two
date filters: https://learn.microsoft.com/en-us/connectors/blackbaudprospects/#list-opportunities.
No live NXT calls are necessary to run these tests.

## Rollout

Deployment is separate from implementation. After deployment, the paused legacy
refresh in the reported screenshot requires one explicit restart (or full check)
after its cooldown. Verify a complete baseline before measuring incremental call
savings. Real savings depend on the number of changed records and missing names;
test fixtures are not live quota or throughput measurements. A rollback can leave
the additive metadata column in place, but incremental metadata should not be
reused across an intervening older writer without a fresh full check.
