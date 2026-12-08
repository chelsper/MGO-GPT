# Pipeline Names and FY Revenue Planning

This change is prepared locally; it does not deploy, refresh production, change
access, or write NXT records.

## Donor Names

- Names checked within 30 days can be reused only for the same actor and NXT
  connection. Their original check dates are preserved.
- Older names remain display fallbacks; missing names are checked first, then
  older names. Future or invalid dates do not establish a fresh cache entry.
- A complete validated opportunity scan is published before name-only batches.
  Partial opportunity pages, malformed source rows, and broken identities still
  cannot replace the last complete opportunity snapshot.
- Name-only saves preserve the opportunity publication time and incremental
  watermark. The worker lease and matching publication metadata fence updates.
- A newly checked name or access-denied result also updates the names on other
  saved opportunities for that exact constituent, without changing their
  financial fields or financial check dates.
- Eight-call and 16-second turn limits, existing cooldowns, and explicit resume
  remain unchanged. No new schedules or background services are introduced.
  The existing browser continuation loop runs name batches while the report is
  usable; closing the page retains progress for a later resume.
- Runs created before this change keep their original resume behavior.

## FY Revenue Amounts

- Authorized managers can open FY Revenue amount entry on a pipeline row, or
  through its existing Annual installment / FY goal detail control.
- Newly discovered NXT opportunities use their existing `nxt:<id>` reference.
  Planning does not create a prospect or portfolio opportunity, fund a gift, or
  change NXT. NXT editing/funding still requires the existing portfolio link.
- Forecasts use the same merged saved pipeline as the report. Ledger entries
  remain unique by NXT opportunity ID, including after portfolio linking.
- Role/report access, revision/version guards, audit notes, fiscal-year checks,
  pledge/gift overlap checks, and manual non-overlap confirmation remain intact.
- Source warnings and missing/closed statuses hold included amounts for review.
  Donor-name-only updates do not invalidate a saved forecast.

## Verification

Coverage includes cached 3,150-opportunity scans requiring 13 list calls and no
name calls; 30-day boundaries; actor/connection isolation; cooldowns; legacy
resumes; early opportunity publication; name-only timestamp preservation;
source-only FY planning; existing ledger retention; later portfolio linking;
gift overlap; unauthorized users; and desktop/390px/320px browser workflows.
Database integration checks use disposable embedded PostgreSQL, not production.

Final local verification passed: 5,441 workflow tests across 302 files (none
skipped), 75 desktop/mobile browser scenarios, typechecking, production build,
the standalone pipeline PostgreSQL checks, and three forecast PostgreSQL tests.
The browser tests made zero external requests and zero live writes. The final
build and browser receipts match source fingerprint
`079e30d1af813a95ae11b7276977688b0cb1cee9daf9b90e3dae3c24f55a3df8`.
These are local checks, not a production promotion or a live refresh benchmark.
