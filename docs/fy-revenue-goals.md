# FY Revenue Goals

## Campaign goal cap (December 14, 2026)

The Campaign goal is a ceiling. Above that amount, eligible funding supports P&L instead. This rule supersedes earlier release notes about keeping excess amounts with Campaign.

- Counted funding moves as counted funding. Savings are not cash. The 10% set-aside and Impact Fund allocations go to Campaign only up to the remaining goal.
- Unpaid pledge amounts above the remaining goal move to P&L as pledges. Excluded dollars never enter either goal.
- Each projection uses its own amounts, including the original opportunity split. **Less: excess applied to P&L** on Campaign and **Excess above the Campaign goal** on P&L are equal and opposite. They do not change the counted or pledged headlines.
- The optional contingency view applies the same ceiling after the main plan. Raising or lowering the goal recalculates the amounts. The report never overwrites the saved splits or changes NXT.

## Future. Made. Impact Fund payments

1. Use **Refresh all dashboard sources** after posting payments in NXT. Refreshing cash alone updates receipts but not the separate unpaid balance. Check that both sources finished.
2. Under **Funding Details > Budget-relieving cash received > Future. Made. Impact Fund**, open **View gifts & payments**. Managers can see individual receipts and their P&L, campaign and excluded amounts. Excluded cash remains in gross receipts, not in either goal.
3. **From pledge** identifies a new payment matched to a saved installment. **Adjust allocation** changes that payment only. The three amounts must add up to the receipt. Enter a reason, preview both goals and save. A saved change or reset to automatic allocation takes precedence on later refreshes of the same payment.

Query 31075 needs Gift Type and Gift Date alongside the mapped system IDs, fund and amount. Constituent Name is for display only. A manager refresh can read NXT's payment, parent pledge, schedule and payment applications to verify a single fund and installment. The app never writes to NXT and does not match names. A payment that cannot be verified uses the normal campaign-first rule and is flagged for review. The receipt detail and pledge references are not returned to report-only viewers.

The saved **Expected** split (or an earlier explicit installment split) is applied once. For partial payments the app uses the decrease in each planned amount, leaving excluded dollars for last. For example, a $100 installment with $50 P&L, $30 campaign and $20 excluded produces $25 P&L and $15 campaign on the first $40 payment. The last $60 payment gets $25 P&L, $15 campaign and $20 excluded. Manual changes to one receipt do not replan the balance.

## Opportunity forecast scenarios

- Opportunity Pipeline's **Annual installment / FY goal** editor accepts optional **Conservative** and **High-end** amounts beside the expected annual installment. The same editor is available under Manage Entries in FY Revenue Goals.
- These are unpaid amounts for the configured fiscal year, not the entire opportunity or received cash. Conservative must be between zero and expected; high-end must be at least expected. Blank optional amounts use expected; an explicit zero remains zero.
- Only included, verified opportunities contribute. The existing identity, status, current-year, revision, linked-pledge overlap, and manual overlap-confirmation checks apply to all three alternatives. Shared opportunity copies count once. Source changes hold every scenario for review.
- Enter the part of the annual amount for **Campaign**. The rest goes to **P&L**. For example, $10,000 Expected with $4,000 for Campaign gives $6,000 to P&L. Existing opportunities stay entirely in P&L until you assign a Campaign amount.
- Leave a Conservative or High-end Campaign amount blank to use the Expected percentage, rounded to the nearest cent per opportunity. In this example, $8,000 Conservative gives $3,200 to Campaign. Enter zero for all P&L or the full amount for all Campaign.
- **Funding Details > Opportunity forecasts** shows each scenario by goal. Scenarios are alternatives, never added together. Only the year-end projections change, not counted or pledged amounts. A Campaign share reduces the remaining need covered by estimated Impact Fund cash; any released estimate goes to P&L. Reviewed overlaps still use the full opportunity amount.
- Changes require a planning note and retain before/after audit values. Existing clients omitting the optional fields retain saved scenarios; sending an explicit blank clears a scenario. No NXT records are changed. No additional NXT reads are needed to calculate scenarios.
- Older entries without scenarios use their expected amount. Invalid saved amounts or aggregate overflow stop the forecast rather than showing a partial total. Missing or stale required dashboard sources leave the combined scenarios unavailable.

Route: `/reports/dashboards/fy-revenue-goals`. Built-in dashboard, initially restricted to Admins until viewers are selected in Report configurations. Admins and Advancement Services manage sources; authorized viewers receive saved totals and the saved installment detail described below.

## Three Views (December 7, 2026)

- **Overview** opens by default with the unrestricted and salary goal cards, progress bars, and expandable breakdowns.
- **Funding Details** shows saved re-investment, budget cash, manual contributions, savings, pledge installments, and opportunity forecasts. Source refresh/setup controls remain manager-only. Entry edits are collected in Manage Entries rather than mixed into the readable tables.
- **Manage Entries**, available only to managers, contains contribution and savings edits, archive/restore/history, pledge adjustments, and opportunity forecast edits/removals. The original confirmation, revision, and permission checks still apply.
- Navigation stays visible while scrolling, with accessible links and a current-view indicator. Existing breakdown anchors reveal the correct view before scrolling/focusing; direct section links and browser Back/Forward work. A viewer opening the management link sees readable Funding Details, not edit controls.
- Data panels stay mounted across view changes. Drafts, searches, open details, and saved snapshots survive navigation without extra reads or automatic NXT refreshes. An open-work notice links back to unfinished entries or source settings; refresh-all stays locked until work is finished or canceled. An opportunity editor temporarily releases its modal when navigating away, retaining the draft for return.
- No arithmetic, saved data, API routes, source mappings, access grants, or NXT operations changed. QA covers desktop and 390px/320px mobile navigation, keyboard activation, deep links, shared-viewer restrictions, draft preservation, and existing refresh/save/roll-up workflows using fictional data only.

## Goal Overview And Labels (December 7, 2026)

- The unrestricted goal appears first, beside the salary goal on wide screens and above it on mobile. Both show Annual goal, Counted toward goal, Remaining to goal, and Projected year-end total before the refresh and source panels.
- Each goal's detailed allocation and projection breakdown is expandable and initially closed. Existing source dates, allocation explanations, links, surplus notices, and missing-source safeguards remain available. Reading or expanding a breakdown does not refresh any source.
- **Existing Cash - Counted** is the user-selected display name for manual contributions. Entries still carry Received, Expected, or Needs review status, with unchanged edit/archive/restore controls. The progress bar uses this label for its Expected-status manual segment and explicitly says so; received manual contributions remain in the Received segment. Renaming does not reclassify an entry as received or count it twice.
- **Pledge installments due** and **Opportunity forecasts** replace broad expected-funding headings. Both remain projection-only. Realized operating savings remain separate from received cash, and expected savings remain projection-only.
- No goal calculations, salary-first rules, data sources, permissions, saved entries, NXT operations, or refresh behavior change. Local browser checks use fictional data at desktop, 390px, and 320px widths; they cover card order, keyboard expansion, receipt statuses, and canceling manual edits without writes.

The dated sections below document the original implementations and subsequent allocation changes.

## First Source

Gift query **31074**, **Gifts Eligible for Gift Tax - JUMGOGPT**. The query defines eligibility and the fiscal period. This first release does not impose an additional fiscal-year filter or infer campaign goals.

1. Open Manage source and Load query fields (metadata only).
2. Verify Gift Information > System Record ID and the whole-gift received amount. Unambiguous names are suggested. Do not use constituent IDs, import IDs, fund split amounts, or pledge balances.
3. Choose the projected re-investment calculation and confirm the query contains received gifts, not unpaid commitments.
4. Save source and refresh totals. Subsequent refreshes use one button and the saved settings.

The requested columns are Total Gifts Received Eligible for Re-Investment and Projected Gift Re-Investment To Date. The user confirmed that projected re-investment means **10% set aside**, which is the default: $1,000,000 received yields $100,000 projected re-investment. The formula is always visible. Ten percent is rounded once on the aggregate in cents. Managers can explicitly switch the display to the 90% remainder in source settings if needed later; this is not the default.

## Safety And Operation

- Opening the dashboard reads the last saved snapshot, never NXT. Only an explicit manager refresh runs the saved query through the shared reporting account. No gifts or other NXT records are updated.
- For query 31074, duplicate gift system IDs with identical amounts count once. Conflicting values fail without replacing totals. This source does not persist or return donor rows or gift-ID collections.
- All rows must validate and match the completed query's row count. Limits: 100,000 raw rows, 25 columns, 25 MiB CSV. No truncation or treating invalid amounts as zero.
- Source settings and totals publish atomically in `report_snapshots_cache` under `report:fy-revenue-goals:v1`; no new database schema. Compare-and-swap prevents an older refresh overwriting a newer one. Failed refreshes retain the previous successful data.
- Query metadata is checked before and after execution. The existing query executor bounds polling; a timeout does not publish partial results. Neither cash source automatically retries or refreshes on a schedule. The installment source's explicit refresh continues in small batches as described below.
- Future additions can include other revenue sources, explicit fiscal-year comparisons, and targets. Keep them separate from this query's received total unless their overlap is defined.

Tests cover arithmetic/rounding, duplicate and malformed rows, 1,473-row results, roles, metadata-only reads, stale revisions, SQL publication races, and the setup/refresh UI. Live query outputs and totals must still be verified after deployment; local tests use fictional data.

## Budget-Relieving Cash

Deployed to JU on October 19, 2026 in `dpl_4yNAW8TKakARvMDr8FgNLFFFTmvT`, source `a97e7a75a604a36f5f980eca553a97a6180cb0f2`. See `ju-fy-budget-cash-release-2026-10-19.md` for release verification. Live source confirmation and the first cash refresh are still required.

Gift query **31075**, **Budget Relieving Cash - JUMGOGPT**, supplies a separate total and six rows beneath it:

- JU's Greatest Needs
- JU Parents Fund
- JU Scholarship Fund
- Future. Rising. Scholarship Fund
- Future. Made. Impact Fund
- Other Scholarships (every other fund returned by this query, as requested)

These rows reconcile to the cash total. The cash and full eligible re-investment totals can overlap, so the full totals are not added together. The unrestricted goal below uses only the 10% re-investment amount alongside budget-relieving cash, as requested. Query 31075 defines the fiscal period and which gifts are received cash; the app does not infer those facts from amounts.

### Setup

1. Choose Connect cash query, then Load cash query fields. This only reads metadata.
2. Verify the gift system record ID, fund system record ID (not its lookup code), fund description/name, and amount. Unambiguous mappings are suggested.
3. Use whole-gift amounts only when each gift belongs to one fund. Otherwise choose fund allocations and supply the gift split system record ID and split amount.
4. The five named funds are prefilled. Match the five named funds offers names from the saved query results and shows which saved fund IDs match. Matching ignores case, spacing, periods and curly apostrophes, but does not guess similar names. Included fund details show each returned name and system ID for checking. Already-configured sources do not need to reload fields just to edit names.
5. Confirm eligibility and amount basis once, then Save cash source and refresh. Later use Refresh cash totals; only this panel refreshes.

### Implementation And Checks

- `src/utils/fyBudgetCash.js`: fixed source, mapping validation and fund grouping.
- `src/app/api/utils/fyBudgetCash.js`: aggregation and atomic publication under independent cache key `report:fy-revenue-goals:budget-cash:v1`.
- `GET/POST /api/reports/fy-revenue-goals/budget-cash`: same dashboard permissions, manager-only metadata/refresh, fixed shared-account query. GET has no NXT calls.
- `BudgetCashPanel.jsx`: independent loading, errors, setup and saved totals. No NXT writes or donor identities returned. Existing re-investment behavior stays intact.
- Whole gifts deduplicate by gift system ID; conflicting funds/amounts stop the refresh. Split mode deduplicates by gift and split IDs and rejects a split associated with different gifts. Identical repeated rows count once. Overall gift count remains distinct across funds.
- All six groups appear even when empty. Before the first successful refresh, amounts are unknown, not zero. In a completed result, an absent named fund displays zero with a no-match note; verify its NXT name if unexpected.
- Uses the existing 100,000-row, 25-column and 25 MiB bounds; at most 2,000 funds. Integer-cent calculations and complete result-count verification prevent partial or inaccurate publication. Invalid amounts are never silently zeroed.
- Database compare-and-swap tests confirm that cash refreshes cannot replace re-investment snapshots and stale refreshes cannot overwrite newer cash results. No migration is required.

Validation on October 19: 100 focused tests passed (including isolated PostgreSQL), full suite 7,069 passed / 192 existing environment-dependent skips; typecheck and production build passed. Desktop and 390px mobile fictional previews checked, including setup and confirmation. Live query 31075 metadata, mappings, received-only scope and reconciliation to NXT remain to be verified after deployment.

## FY27 Unrestricted Goal

Deployed to JU on October 19, 2026 in `dpl_B7KZzcpv9tSc2FrxePFirUPaEosh`, source `2bcf21b5567f9c7a56df80ee2563dea081ab50a4`. See `ju-fy-unrestricted-goal-release-2026-10-19.md` for verification and recovery details.

The top summary tracks a **$6,500,000** unrestricted cash goal for **July 1, 2026 through June 30, 2027**. It displays cash received to date, the annual goal, remaining amount, percentage progress, and each component:

- Saved budget-relieving cash from query **31075**.
- **10%** of saved eligible gifts received from query **31074**, rounded once in cents. The goal always uses the 10% set-aside even if a manager switches the detail panel to its optional 90% remainder display.
- **Parmelee Estate: $2,300,000** fixed cash received.
- **Lovett Trust: $230,000** fixed cash received.
- **LINE Funding: $500,000** fixed cash received.

The user confirmed all three fixed contributions are separate from query 31075. Their subtotal is **$3,030,000**. Combined received cash equals budget-relieving cash + 10% re-investment + $3,030,000. Remaining equals the greater of zero or $6,500,000 minus combined received cash. Above-goal amounts appear separately; the progress bar caps at 100% while the displayed percentage remains actual.

### Implementation And Safeguards

- Fixed configuration is in server-only `src/app/api/utils/fyUnrestrictedGoal.js`. It is returned only by the existing authorized, no-store revenue endpoint, not embedded in public client JavaScript. Clients cannot override the hard-coded configuration through API requests.
- `src/utils/unrestrictedRevenueGoal.js` performs pure integer-cent arithmetic with overflow checks. `UnrestrictedGoalSummary.jsx` displays the authenticated configuration and existing snapshots. `BudgetCashPanel.jsx` reports saved data to the parent; no additional requests or NXT calls are introduced.
- If either source has no valid saved total, the combined total and remaining amount show **Awaiting source totals**, not zero or a partial total. A completed empty source is valid zero. Failed refreshes retain the last successful data; source timestamps remain visible. Loss of dashboard access clears the totals.
- The fixed entries and goal are bound to FY27. Outside that fiscal year, the roll-up requests a configuration update rather than combining FY27 fixed values with another year's sources. Managers must still ensure both saved queries cover the intended fiscal year; query scope remains defined in NXT.
- This is reporting only. No NXT writes, new database schema, source-cache changes, or scheduled jobs are introduced.

Validation: 117 focused tests passed, including actual page/panel refresh integration and isolated PostgreSQL source checks. Full suite: **7,093 passed / 192 existing environment-dependent skips**. Typecheck and production build passed. Fictional browser previews checked at desktop, 390px, and 320px widths; live cash totals were not fetched or changed.

## Impact Fund Salary Goal (November 5, 2026)

FY27 has a separate $850,000 salary-funding goal alongside the existing
$6,500,000 unrestricted goal. Production status is recorded in the release notes.

- The full 10% gift re-investment from query 31074 is allocated to salaries,
  not the unrestricted goal. This always uses the 10% set-aside even when the
  optional detail display shows the 90% remainder. Net received Future. Made.
  Impact Fund cash in query 31075 fills the remaining salary need; only the
  excess enters the unrestricted cash goal. Other funds and manual cash entries
  are unchanged. Source gift amounts and fund totals are retained.
- Impact cash allocation is
  `min(max(Impact cash, 0), max(salary target - reinvestment, 0))`. Salary cash
  is that allocation plus the full re-investment. Budget cash for the
  unrestricted roll-up is the source cash total minus the Impact allocation,
  without adding re-investment again. If re-investment alone exceeds the salary
  goal, it stays allocated to salaries and all Impact cash goes to unrestricted.
  Negative adjustments are retained; a decrease can reopen the salary need.
  This is cash earmarked for salaries, not evidence that payroll was paid.
- The salary panel shows its cash allocation, remaining need, Impact cash,
  re-investment, excess Impact cash, and separately labeled expected installment funding. The cash
  source panel reconciles its gross total to salaries and unrestricted cash.
- Query 31076's adjusted countable installments follow the same ordering in
  projections: Impact Fund installments first fill the salary need remaining
  after cash (including any negative cash offset). Other funds and only excess
  Impact installments count toward the unrestricted projection. Expected money
  never increases either cash progress bar. Refresh all sources after payments.
- The API derives `snapshot.fundTotals` from every saved adjusted installment,
  before search or pagination. Old saved rows can therefore support this rule
  on GET without rerunning NXT. The projection matches the saved cash source's
  Impact Fund mapping with existing punctuation/case normalization, not partial
  name matches. Query totals without a usable fund breakdown remain pending;
  missing allocations are not assumed to be zero.
- The additional target is server-configured for FY27 and returned only through
  existing authorized responses. No database migration, new NXT request, NXT
  mutation, inventory change, or automatic production refresh is introduced.
- Tests cover below/exactly/above-target cash, cent boundaries, refunds, unknown
  or conflicting allocations, adjusted installments, full-list aggregation,
  payment movement between expected and cash, fiscal-year boundaries, manual
  totals, and existing refresh/recovery/access behavior.

The November 5 follow-up keeps all other Impact Fund pledges and uses existing
audited installment adjustments for the two requested partial exclusions.
Only their uncounted remainders are excluded from FY Revenue Goals; no donor
IDs or amounts are hardcoded into the allocation code. The three selected
installments are still unpaid in the saved source, so they contribute to
expected funding, not cash received. The separate Future. Made. Campaign
dashboard and all NXT records remain unchanged. These adjustments persist
across refreshes using the existing amount cap, excluded-dollar rule, and
changed-installment review protections.

Follow-up validation: 8,068 full-suite tests passed; 338 existing
environment-dependent checks skipped. All 2,178 mandatory workflow tests ran
without skips. Six disposable-PostgreSQL checks, typecheck, production build,
and a fictional browser preview passed. The two approved live installment
adjustments were saved through the existing UI and verified after reload;
other Impact pledges were retained. No source refresh or NXT write was run.
The re-investment transfer is prepared on `codex/fy-salary-allocations` and
is not yet deployed. Keep it separate from the unfinished stewardship work.

## Refresh All Sources (October 30, 2026)

The new **Refresh all dashboard sources** control is for Admins and Advancement Services. It reads each source's latest saved settings and revision, then refreshes query 31074 (re-investment), 31075 (budget-relieving cash), and 31076 (pledge installments) sequentially through their existing endpoints. It does not change mappings, manual cash entries, installment adjustments, query criteria, or NXT records. The previous ambiguous **Refresh totals** label is now **Refresh re-investment totals**; individual panel refreshes remain available.

The page shows progress and a per-source outcome. Existing running pledge jobs resume from their checkpoint; a new pledge refresh continues in small batches until completed. Paused or blocked jobs retain their previous complete totals and show an actionable notice rather than being reported as updated. Provider pauses are respected. Ordinary source errors do not prevent other sources from refreshing; authorization loss stops the run and clears the displayed data. Unconnected sources are explicitly skipped, not treated as zero. Each source still publishes separately, so partial completion displays a warning to check refresh dates before using the combined projection.

Refresh all is disabled during current panel work, open source editors, unsaved mapping changes, installment adjustments, and manual cash edits. While it runs, dashboard forms are disabled to prevent competing actions. Keep the page open until completion; leaving aborts browser requests, but any already-saved totals or pledge checkpoint remain recoverable. There is no automatic refresh on page load and no new backend endpoint, database migration, or scheduled task.

The offline workflow gate includes source-orchestration tests plus FY Revenue Goals page/panel integration tests for successful completion, partial errors, missing sources, permission loss, duplicate clicks, unsaved edits, pledge continuation/resumption, provider pauses, and cancellation.

## Fund-Name Editing Correction

Deployed with the FY27 goal summary on October 19, 2026. Correct standard names are **JU Parents Fund** and **Future. Rising. Scholarship Fund**. Saved source names now control the main breakdown and included-fund group labels instead of hard-coded labels. Existing custom mappings are preserved. An explicit Use corrected standard names button offers replacement of the original defaults only; changes still require confirmation and Save cash source and refresh.

The form now permits name-only edits using existing saved field mappings without reloading metadata. Unsaved changes disable the saved-settings refresh button and explain how to apply edits; hiding the editor does not discard them. Inputs suggest returned fund names and describe exact matches by system ID. Failed refreshes keep previous source/totals together and preserve the draft for retry. Missing-fund messages explain that changing a group name cannot add gifts absent from query results. No new backend operation or NXT write is introduced.

Read-only live inspection on October 19 found both corrected names already saved in source settings, but the deployed table still showed its original labels. The saved 11:01:37 AM cash refresh contained 206 gifts across 14 funds; neither corrected fund appeared in the included-funds table. Therefore the label fix does not by itself produce nonzero amounts: review query 31075's criteria and qualifying gifts, then refresh. No live source settings, query criteria, or totals were changed during inspection.

Validation: 81 focused tests passed, including saved-name persistence/regrouping in isolated PostgreSQL, stale-update protection, no-metadata name edits, failed-refresh draft retention, and absent-fund diagnostics. Final full suite: **7,100 passed / 192 existing environment-dependent skips**. Typecheck, production build, release-worktree check, and diff whitespace check passed. Browser verification used fictional data for the correction/save flow and a 390px layout; production inspection was read-only. Fixed FY27 contribution details remain absent from public client assets.

## Budget-Relieving Pledge Installments

Deployed to JU on October 19, 2026: `dpl_3Aqs7kqYdN6S29J1G7HJsHUGvRxJ`, source `5ae5ab99256d03840ffe4ca6aa53befc5739f205`. Query **31076**, **FY27 Budget Relieving Payments Due - JUMGOGPT**. Its available outputs are **System Record ID**, **Installment Amount Due**, **Installment Date Due**, **Fund Description**, and **Name**. The first live refresh finished at 12:38:28 PM Eastern: 14 unpaid installments across 14 pledges, totaling **$2,092,000**. No NXT records were changed.

The user confirmed that installments belong in a separate **Received + expected this FY** projection. Cash received and its progress bar stay unchanged. Projected total = cash received roll-up + verified unpaid installment balances due within the goal's fiscal year. Projected remaining is clamped at zero; projected surplus is shown separately. Unknown, invalid, or wrong-year installment totals never become zero or enter the projection.

### Use

1. Choose **Connect pledge query**. This loads the output labels and suggests the five mappings without running the query.
2. Confirm the source is budget-relieving installments, with the pledge gift system ID, primary donor name, and one fund per pledge; save and refresh.
3. The query identifies candidate installments. The app checks each pledge and installment schedule in NXT, at most three pledges per continuation request. Progress continues automatically while the page is open after an explicit refresh. Pause or leave and resume later; simply opening the dashboard does not run NXT checks.
4. The panel total appears in the projection once all checks finish. Expand **View names, amounts, funds, and due dates** for the list. Search and pagination read only saved results and do not change totals.

### Financial And Data Safeguards

- The query's scheduled installment amount is **not** assumed to be unpaid. The existing gift and installment readers verify gift type, installment IDs, due dates, scheduled amounts, and remaining balances. Balances must reconcile to the pledge; scheduled amounts must reconcile to its full amount.
- Only matching returned installments due within the organization fiscal year are included. Date filtering is performed again server-side, even if the query returns other dates. Already-settled installments are excluded; partial payments reduce the amount shown. The UI distinguishes scheduled amount from amount still due.
- Duplicate query rows are collapsed for discovery only. Actual schedule IDs identify final installments, so equal-date/equal-amount installments remain distinct. Missing IDs, malformed dates, conflicting donors/funds, or changed schedules prevent publication rather than guessing.
- Multi-fund pledges require a verified installment allocation source and are not divided automatically. Matching-gift pledges are also held for a supported balance source. An unsupported pledge does not publish a partial total as if complete.
- Query results are bounded by 100,000 raw rows, 25 columns, 25 MiB CSV; this source additionally supports up to 2,000 pledges and 10,000 verified installments per refresh. Results are not truncated.
- The private cache key is `report:fy-revenue-goals:budget-pledges:v1`. It stores the previous complete source, snapshot and donor rows plus an optional in-progress job. Compare-and-swap protects every checkpoint and final publication. No migration is needed. Old cash, re-investment, and campaign data are never overwritten.
- `GET/POST /api/reports/fy-revenue-goals/budget-pledges` uses existing report access, manager checks, same-origin commands and `private, no-store`. GET returns only 50 saved rows at a time, with bounded search; provisional donor data and audit IDs are not returned. Managers alone can load fields, refresh, or continue.
- NXT requests are read-only, using the connected shared reporting account and no inline retries. Throttling preserves a checkpoint and observes the provider wait before continuing. Connection failures require explicit resume; financial conflicts require correction and a new query refresh. Checks expire after one hour or fiscal-year rollover to avoid resuming very old balances.
- Cash and pledge snapshots are separate point-in-time sources. Refresh both after payments to align received and expected totals; this is a projection, not a guarantee of collection or real-time accounting reconciliation. No donor messages, appeal updates, or gifts are created.

Implementation: `fyBudgetPledges.js` in shared and API utilities, `BudgetPledgePanel.jsx`, the new API route, and the expected-receipts section in `UnrestrictedGoalSummary.jsx`. The first live refresh verified the five mappings and reconciled the returned installment schedules and balances. Cash received stayed **$3,452,296.51**; received plus expected became **$5,544,296.51**, with **$955,703.49** remaining against the goal after expected receipts. These are point-in-time amounts, not permanent configuration.

Validation before deployment: **7,147 tests passed / 192 existing environment-dependent skips**. This includes isolated PostgreSQL checkpoint/publication tests and page integration confirming that refreshing installments changes only the projection, not received cash. Typecheck, production build, release-worktree check and diff whitespace check passed. Candidate and live release/asset/auth checks passed. JU settings and all five schedules were preserved; sandbox and all other deployments were unchanged. See `ju-fy-budget-pledges-release-2026-10-19.md`.

## Unrestricted Goal Progress Breakdown

- The unrestricted bar uses the existing **Cash counted toward goal** total, not the separate pledge projection. Staff confirmed that its Expected segment includes manual contributions only.
- Received is solid green, Expected is blue with diagonal stripes, Needs review is gold with dots, and To go is light gray. The legend shows exact dollar amounts and percentages at all viewport sizes, without requiring hover. Needs review appears only while unclassified manual entries remain; these amounts are never relabeled received or expected automatically.
- The overall progress and remaining amount stay unchanged when an item moves between receipt statuses. No expected installments are added to this bar. The salary bar, pledge projection, data sources and write paths are unchanged.
- Segment widths stop at the annual goal, counting received cash first, while labels retain full surplus amounts. If refunds create negative net received cash, a neutral bar shows net progress with an explanation and exact signed amounts; it does not draw misleading additive receipt colors. Missing or inconsistent totals do not produce a false zero bar.
- Screen readers receive the complete breakdown through the progress bar's value text. A responsive, labeled legend replaces the previously separate receipt-status totals rather than duplicating them.

## Operating And Salary Savings (December 2, 2026)

- **Operating & salary savings** is a separate app-only area below the goal summaries. Admins and Advancement Services can add, edit, archive and restore entries with a description, savings type, exact amount, Realized/Expected status, date and reason. Authorized report viewers can read it. Saving/restoring requires confirmation that the saving is not also entered as a manual contribution or another saving.
- Realized operating savings count toward the $6.5M unrestricted goal. The headline becomes **Total counted toward goal** when savings are present, and a distinct **Realized operating savings** bar segment prevents expense savings from being presented as received gift cash. Expected operating savings count only in the separate projection, not the headline/bar. Existing expected manual cash contributions retain their original headline treatment.
- Realized salary savings count toward the $850K salary goal, alongside the full 10% gift re-investment and Impact Fund cash. They reduce the remaining salary need before Impact cash is allocated; only freed Impact cash moves to unrestricted funding. The savings themselves are not credited to both goals. Excess salary savings stay with the salary goal.
- Expected salary savings fill the remaining salary need in the projection before expected Impact Fund installments. They never release already-allocated received cash; that cash is released only when savings are marked Realized. Consequently, realizing a saving larger than the remaining salary gap can increase the unrestricted forecast by the cash freed. Expected salary savings exceeding the remaining need stay visible in the savings ledger but are not credited to the unrestricted projection.
- Entries update goal summaries immediately without running NXT queries. Archive removes an entry from totals but retains its history; restore requires a fresh date/status confirmation. Realized dates must be within the configured FY and no later than today; Expected dates are optional but must be in-year. Saving after the FY changes is blocked pending configuration review.
- The separate `report:fy-revenue-goals:manual-savings:v1` ledger uses existing compare-and-swap publication and before/after actor/time/reason history. It never seeds, overwrites or reclassifies manual cash, query snapshots or pledge adjustments. Reads do not write. Active duplicate descriptions, unsafe totals, stale revisions and invalid dates are rejected. Limits match manual cash: 1,000 entries and 10,000 retained audit events.
- `GET/POST /api/reports/fy-revenue-goals/manual-savings` uses existing active-user/report access, manager-only writes, strict same-origin commands, bounded input and private no-store responses. Failed or uncertain saves keep the draft and require a saved-only reload plus renewed confirmation before retry. Missing savings withhold combined goals rather than treating an unavailable ledger as zero; source figures remain visible.
- No database migration, NXT write, query refresh, donor communication, access change or scheduled job is introduced. This section describes the implementation, not a production deployment.

## Remaining-FY Same-Period Estimates (December 7, 2026)

- Query `31162` supplies FY26 eligible non-pledge-payment receipts; its remaining-period total is multiplied by 10% once, rounded to cents. Query `31163` supplies FY26 budget-relieving non-pledge-payment receipts, with fund descriptions for the salary allocation. Both are estimates included in projected year-end totals, not in received cash, counted headlines, or progress bars.
- Dates use America/New_York. On December 7, 2026, include December 8, 2025 through June 30, 2026, inclusive. On December 8, start December 9, 2025. Saved daily aggregates are filtered again on opening and when the Eastern date changes in an open tab. No daily NXT execution is required. June 30 has zero remaining days; FY26 history is not reused for FY28.
- Managers connect each source in Funding Details with Gift System Record ID, Gift Date, Gift Type, and Gift Amount. Budget cash also needs Fund System Record ID and Fund Description; split mode requires each split's system ID and amount. The query must cover the complete remaining FY26 comparison window and exclude unpaid commitments and pledge payments. This is explicitly confirmed before publishing. The app independently excludes pledge/planned commitments and pledge-payment types (including matching-gift and stock payments), reports the excluded row count, and holds unfamiliar gift types for review. Recurring gift payments remain eligible. The app does not edit query criteria.
- Gift dates are checked first and the refresh's explicit remaining-period window is applied before validating fund allocations, amounts, and gift types. Older multi-fund gifts cannot block a later comparison. Contradictory gift dates crossing the window boundary still require review, and a missing/invalid date cannot be assumed to be outside the window. All downloaded rows still count toward completion verification; outside-window rows, excluded payments, and duplicate rows are reported separately.
- Exact gift IDs (or gift/split IDs) are deduplicated before daily aggregation. Invalid in-window amounts, contradictory in-window fund allocations, missing fields, incorrect query types, unverifiable result counts, stale revisions, or failures preserve the prior complete snapshot. Snapshots retain aggregate dates/fund amounts and the actual coverage starting date, not donor names or gift IDs. Earlier unverified dates are not inferred from the saved history. Signed corrections remain signed.
- Forecast gift tax follows the existing re-investment allocation (currently salaries). Expected salary savings and Impact Fund installments, then estimated Impact Fund cash, fill remaining projected salary need. Excess estimated Impact cash counts toward the unrestricted projection. Expected amounts do not release already-allocated received cash. Missing comparison sources withhold the combined projection rather than silently treating them as zero.
- Refresh all dashboard sources now includes both comparison sources, sequentially, after the three existing NXT sources. Editing a comparison blocks refresh-all and preserves its draft across navigation. Opening the dashboard uses saved history only. Explicit manager refreshes use the shared reporting connection and existing bounded query-download/revision safeguards.
- Excluding prior-year pledge payments reduces overlap with expected installments but does not prove that an opportunity or manual expected contribution is disjoint from the statistical estimate. The dashboard calls out this review requirement. No gift, portfolio, pledge, access, or schedule changes are made.
- This section documents implementation, not production deployment or verification of the live query criteria.

## Projection Review (December 8, 2026)

- Each goal's existing expandable breakdown begins with **How we reach the goal**: already counted, specific expected funding, and prior-year estimates. The overview stays compact; no new top-level cards or financial formulas are introduced.
- Received cash, expected manual cash already in the headline, unclassified manual cash, and realized savings are separately labeled. Expected manual entries are not added again. Salary rows use the existing salary allocation; gross Impact Fund cash and excess cash are explicitly reference-only below the review.
- The comparison includes its moving date range and each source's saved time in Eastern. Missing sources remain pending, zero and negative net amounts remain visible, and the review updates with the existing daily rollover without another source request.
- **Review possible overlap** links to readable manual entries, opportunity forecasts, and comparison sources. This is a staff review aid, not donor-level automatic matching or a verification sign-off. No amount is deducted, no entry is reclassified, and no NXT or app data is written by opening or navigating the review.
- Required tests cover component-to-headline reconciliation, receipt statuses, salary allocation, missing/wrong-year data, signed estimates, comparison dates, and unchanged inputs/no requests. Offline browser checks cover desktop/390px/320px layouts, source links, retained drafts, daily rollover, and read-only viewer access without edit controls.

## Manual Contribution Receipt Status (December 1, 2026)

- The unrestricted headline is **Cash counted toward goal**, with **GOAL TRACKING** instead of **CASH BASIS**. By staff request, active manual contributions remain included whether Received or Expected. Separate receipt-status subtotals distinguish received amounts, expected manual contributions, and older entries needing review.
- **Manual goal contributions** lets authorized managers choose Received or Expected when adding, editing, or restoring an item. Received requires an actual in-year date no later than today (the existing original-entry optional-date exception remains). Expected permits an optional in-year expected date. Changing status clears the inapplicable date and requires renewed duplicate-count confirmation.
- Older entries without an explicit status remain **Needs review**, not silently treated as received. Their amounts, saved dates, notes, and audit history are preserved. Reading the dashboard does not migrate or write the ledger. No live items are reclassified by this release.
- Moving Expected to Received changes the status subtotals, not the counted headline or remaining goal. The pledge projection adds eligible installments only once to that headline; it does not add expected manual entries again. Managers must confirm that manual entries do not overlap any dashboard query, including pledge installments.
- Existing role checks, fiscal-year boundaries, revision-based conflict protection, history limits, archive/restore behavior, salary allocation, and pledge adjustments remain. Status changes are recorded in the same before/after audit history. Stale clients without the status selector are instructed to reload rather than silently save as received.
- This change requires no schema migration and performs no NXT writes or source refreshes.

## Local Goal Adjustments And Manual Cash (Original Workflow)

Deployed to JU on October 19, 2026: `dpl_HQB8RYYStXn7xNvURobS8z8kkE3Q`, source `76072ec8ce5c8863794884e90b30ebfc37d669df`. See `ju-fy-revenue-adjustments-release-2026-10-19.md` for live verification and rollback considerations.

- The installment table adds **Count toward goal** directly after **Amount still due**. Admins and Advancement Services can enter a lower amount (including zero), provide a reason, or reset to the full unpaid balance. Viewers can see the amounts and latest adjustment but cannot edit.
- Adjustments never change the saved NXT balance, cash total, gift, or installment. They are keyed by fiscal-year start plus verified gift/installment IDs in the existing pledge cache, with an append-only before/after/actor/time/reason history. Source refreshes retain them and use the same revision CAS, preventing refreshes or edits from overwriting each other. Finish an in-progress balance job before editing.
- The saved excluded-dollar amount remains excluded after payments. Effective counted amount is `min(approved counted amount, max(0, current unpaid balance - saved exclusion))`. It never grows above the approved cap. Changes to fund description, due date, or scheduled amount set that adjusted row to zero with an explicit review notice. Managers can reapprove or reset it. FY changes do not carry old adjustments into another year.
- All rows, not just searched/paginated rows, contribute to the adjusted projection. The original unpaid total remains visible. An adjustment affects **Received + expected** only; cash received is unchanged. Refresh cash and pledge sources after payments because snapshots are still independent.
- **Manual cash contributions** displays the three original entries without adding them twice. Managers can add, edit, archive, and restore cash receipts. Each change requires a reason; saving/restoring also requires confirmation that the receipt is not counted in budget cash, the re-investment set-aside, or another entry. Duplicate active descriptions are rejected, but financial overlap cannot be automatically inferred from a label: staff must reconcile the source receipt.
- New entries require an actual receipt date in the configured/current FY, not later than today. The original entries retain their previously confirmed FY-only date until an actual date is supplied. Amounts are positive exact cents. The annual goal itself remains server-managed, not editable through this endpoint.
- Manual cash is stored under `report:fy-revenue-goals:manual-cash:v1`, independently of query snapshots. The server-only original configuration seeds the ledger on the first explicit edit, never on GET. Active entries replace the original contribution list in the authorized goal response. Archive keeps the entry and history; it does not delete anything. Recent 25 changes are shown, full history retained. Limits: 1,000 manual entries and 10,000 audit events per ledger; reaching the history limit refuses writes rather than discarding history.
- `GET/POST /api/reports/fy-revenue-goals/manual-cash` and pledge `adjust`/`reset-adjustment` operations use the existing dashboard authorization, manager roles, private no-store responses, origin checking, bounded commands, and revision checks. Neither constructs an NXT transport. No migrations, new dependencies, query criteria changes, schedules or donor messages are needed.

Validation: **7,190 tests passed / 192 pre-existing environment-dependent skips**; build, typecheck, release-worktree and whitespace checks passed. Tests include original-entry seeding, new receipts, edits/archive/restore, concurrent revisions in isolated PostgreSQL, invalid/future/wrong-year amounts and dates, exact cents, audit retention, source-refresh survival, payment reductions, cash/projection separation, search-invariant totals, and role checks. Local fictional-data browser checks covered adjustment/save, manual addition, immediate roll-ups and 390px mobile layout. No live adjustment or manual receipt was entered.

Release verification: **137 focused tests passed**, including isolated PostgreSQL checks; typecheck and release checks passed again. Hosted build, candidate and live release/asset/access checks passed. The normal signed-in dashboard URL showed the new installment column and manual cash controls. Cash remained $3,452,296.51 and received plus expected remained $5,544,296.51, with zero adjustments and the three original cash entries totaling $3,030,000. Opening and canceling the empty entry form did not save anything. JU settings and all five schedules were preserved. A separate sandbox CLI deployment occurred concurrently with a different source commit; no sandbox settings were changed by this release.

## PDF Export

`Download PDF` is available to authorized report viewers from every report view.
It creates a private browser download from the same saved state used on screen;
it does not refresh NXT, call a PDF service, change records, or save open drafts.
Loading, refreshes, and unfinished source/entry edits block export. If the data
changes, access is lost (the control unmounts), or the Eastern reporting day rolls
over during generation, the download is cancelled rather than using a mixed basis.

The letter-size PDF includes both goals, conservative/expected/high-end totals,
the shared allocation breakdowns, active manual contributions and savings, the
cash fund breakdown, export time, source dates, and the historical comparison
window. Missing totals remain unavailable, never zero. Expected manual cash stays
in the counted headline but is labeled Expected; savings are not labeled gifts.
Opportunity and pledge donor-level lists and audit history are omitted. The export
is a saved planning snapshot, not proof of a fresh NXT reconciliation. Long lists
paginate; labels that the PDF font cannot safely represent fail visibly instead
of silently dropping or changing characters.

Required workflow tests exercise calculation parity, unavailable and stale inputs,
salary allocation, scenario replacement, day rollover, archive exclusion, PDF text
and page bounds, export races, and failure recovery. Offline browser checks download
a real PDF at desktop and mobile widths with no extra data requests or writes.

## Needs Attention

The Overview lists saved entries that need review: expected contributions or savings
past an explicit date, missing receipt statuses, held opportunity forecasts, changed
pledge adjustments, unavailable totals, and current-year sources older than seven
calendar days. Dates use America/New_York. Today, undated items, received or realized
entries, and archived entries are not marked overdue. Active refreshes and future
provider cooldowns are normal waiting, not failures. Prior-year history is not stale
merely because it was saved earlier; its comparison window still advances daily.

Possible overlap with historical estimates is an advisory, not a confirmed duplicate
or an automatic deduction. Pledge review counts use the complete snapshot aggregate,
never the currently visible page. The list never changes financial calculations.
Loading and missing information are distinguished from a completed check with no flags.

Only five items initially show. Review links open the relevant entry or details,
including collapsed sections, without refreshing sources or discarding drafts.
Managers retain existing edit controls; shared viewers see readable details only.
No new API requests, permissions, writes, or schedules are introduced.

## Source Changes And Monthly Outlook

The two optional Overview sections start collapsed, below the goal cards and Needs
attention. What changed retains each source's previous and current aggregate at
its latest successful refresh, atomically with the source snapshot. No donor-level
history is copied. Existing caches have no invented baseline: the next successful
refresh captures one where an earlier verified amount and date are available.
Incomplete/failed refreshes and pledge checkpoints retain the old comparison.
Source-setting changes, fiscal-year changes, and missing values are not shown as
comparable increases. Re-investment compares the 10% set-aside, independent of the
optional 90% display. Historical estimates compare the same window on both sides,
with that exact window labeled. Source deltas are not summed into a goal delta:
salary allocation, manual entries, savings and opportunity edits are separate.

Monthly outlook uses the complete adjusted pledge snapshot, aggregated before
search or pagination, plus expected manual entries, expected savings, verified
opportunity forecasts, and the moving historical estimates. Cash and savings stay
separate; expected manual cash is clearly labeled already counted. Held amounts,
received/realized entries and archives are excluded. Missing or invalid receipt
dates and annual opportunities remain under Date not set. Historical estimates use
the corresponding FY27 month, with cumulative rounding so gift-tax months reconcile
to the aggregate estimate. Past expected months remain visible for review.
Missing/unreconciled sources show a partial outlook and suppress combined monthly
subtotals rather than imply zero. The schedule covers both goals before allocation;
it is not a promise of receipts or an additional amount to add to the headline.

All existing roles, revision fences, schedules, ledgers and NXT write boundaries are
unchanged. These sections add no opening-page NXT requests or automatic refreshes.
