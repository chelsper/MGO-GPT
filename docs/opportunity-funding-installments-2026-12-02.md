# Opportunity Funding And Annual Installments

## User Workflow

In Opportunity Pipeline, open an opportunity's Details:

- Mark funded reads current NXT values, requires a funded amount/date and explicit
  confirmation, and uses the existing durable verified PATCH workflow. It updates
  linked app copies without creating a gift. Existing Admin/MGO ownership rules apply.
- Annual installment / FY goal is separate app-only planning for Admin and
  Advancement Services users with pipeline access. The optional annual amount is
  not inferred from the full ask or funded amount. A checkbox includes the unpaid,
  eligible portion in FY Revenue Goals' Expected this FY section and unrestricted
  projection. It does not change the received-cash headline/bar or salary goal.
- Inclusion applies only to the configured fiscal year; it does not renew itself.
  Uncheck after receipt or when the amount is represented elsewhere.

## Accounting And Recovery

The new ledger uses report_snapshots_cache, a distinct key, revision CAS and
authenticated audit history. No schema migration, NXT permission or schedule changes.
Explicit shared opportunity identities count once. Known linked pledge overlap,
overlapping selected opportunities, changed opportunity details, pending NXT saves,
closed/inactive records, and incomplete pledge checks hold amounts out for review.
Unlinked gifts cannot be reconciled automatically; the manager must confirm the
amount is separate from cash, manual contributions, savings and existing installments.
The projection waits if this source is unavailable or its pledge check is stale.
Raw cash/source totals remain visible. Reloading this ledger makes no NXT requests.
An uncertain app save requires a saved-only reload before another submission.
An uncertain NXT funding write uses Check sync status, not a second PATCH.

## Verification

Fictional-data tests cover role/origin boundaries, cents, fiscal rollover, shared
copies, overlapping gifts, holds, concurrent saved revisions, focus/confirmation,
lost responses, and the actual dashboard roll-up. An opt-in PGlite suite checks
real PostgreSQL query/JSONB/CAS behavior without any production database access.
Existing pipeline receipt/reconciliation tests remain in the mandatory release gate.
No real NXT opportunity is funded as a deployment or development smoke test.
