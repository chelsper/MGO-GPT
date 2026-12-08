# Query-assisted pipeline refresh

The optional **Refresh query prospects** control, under **More refresh options**,
uses the approved constituent query `-695249` only to choose people. The default
refresh still checks newly created and changed opportunities across NXT.

## Data boundaries

- Verify the query's own constituent System Record ID field using metadata,
  not its column label alone. Require a complete CSV matching the job row count.
- Ignore all query opportunity slots, amounts, and import IDs. Single-row output
  may contain only three opportunities per person; that is not a complete history.
- Read native opportunities for batches of at most 50 constituent system IDs,
  with all pages and inactive records included. Each returned opportunity must
  belong to that batch. Native IDs preserve existing app-only forecast links.
- Retain every previous opportunity not returned. Absence from a targeted query
  is not evidence of closure, deletion, or removal from the pipeline.
- Only publish after all opportunity batches validate. Name enrichment can
  finish afterward under the existing lease and cache rules.
- Keep the global successful-refresh checkpoint unchanged. A targeted check
  cannot claim global freshness or establish a full-scan baseline.

The native filter contract is documented in Microsoft's
[Blackbaud Raiser's Edge NXT Prospects connector](https://learn.microsoft.com/en-us/connectors/blackbaudprospects/):
`constituent_id` accepts comma-separated constituent system IDs; `count` describes
the filtered set independently of paging.

## Safety and limits

Only existing authorized pipeline managers can start this fixed-query operation,
using their own NXT connection. No changes to report audience, portfolio ownership,
NXT records, app-only installments, or goal calculations are made.

An NXT query execution job is submitted once per explicit start. Submission intent
is saved while retaining the worker lease. An uncertain response requires an
explicit restart, never an automatic duplicate submission. Polls are spaced and
bounded. A changed query definition, malformed result, mismatched row count,
out-of-scope native result, or changed connection stops publication.

The query result is limited to 12 MiB, 20,000 raw rows, 100 columns, and 5,000 unique
people. Only IDs and a definition fingerprint are checkpointed, never raw CSV,
donor names from the query, credentials, or signed result URLs. Downloads reject
redirects and unapproved hosts. Native reads retain the existing eight-call and
16-second turn limits, zero retries, subscription cooldown, and 90-second lease.

## Verification

The required workflow suites cover identity provenance, malformed/truncated CSV,
uncertain submissions, query changes, counts, batching, more than three asks per
person, empty scopes, ignored filters, and preserved global freshness. Isolated
PostgreSQL checks cover submission checkpoint fencing. Browser tests exercise the
explicit option at desktop, 390px and 320px widths, with preserved FY projections.
