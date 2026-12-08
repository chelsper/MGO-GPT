# Pipeline Terminal Paging And Query Review

The live incremental refresh was paused before publication. A read-only probe
returned six distinct, valid opportunities and count=6, plus a next link on the
correct endpoint without an offset. No donor rows were logged or published.

The refresh now finishes when the validated cumulative row count equals the
unchanged advertised total; it never follows a redundant terminal link.
Non-final links still require the exact next offset. All provided links must
remain on the expected NXT endpoint. Duplicate IDs, changing totals, incomplete
pages and malformed opportunity fields still block publication. The change
applies to both changed/new streams and full scans without changing budgets,
name-cache behavior, access or schedules.

Query -695249 was executed read-only and returned 131 complete constituent rows,
matching its job count. It exposes three fixed opportunity slots, with 152 filled
opportunity import IDs, but no opportunity system record IDs. Its System Record
ID belongs to the constituent. It must not directly replace the pipeline source:
import IDs are not API opportunity IDs, fixed slots may omit additional asks,
and omitted opportunities are not evidence of deletion. Existing app-only
forecasts remain linked to their original opportunity IDs.

A future query-backed source needs a complete opportunity-level output with
verified opportunity and constituent system IDs, amounts, dates, status and
fundraiser mapping. Do not guess identities from names, amounts or lookup IDs.
The focused paging correction is the safer immediate recovery path.
