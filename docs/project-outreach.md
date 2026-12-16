# Project Outreach Pilot

## Team outreach for managers

From your own **My Tasks** page, choose **Manage assignments & progress**.
This view is for Admin and Advancement Services staff, not MGO previews.
It covers the active Prospect Pool and outreach projects explicitly shared
with you. Reload for the latest saved activity. Opening the dashboard does
not refresh NXT or change any assignments.

1. Choose a list, then **Unassigned**. Select people from one project, choose
   the caller and due date, then **Review assignments**. Review the names
   before choosing **Confirm assignments**. This changes app assignments only.
2. For new Pool assignments, choose **Add a Pool prospect**. To update one,
   choose **Review in Pool**. Save in the Pool form: that workflow can also
   change prospect status in NXT. It does not assign portfolio ownership.
3. For team follow-up, select a caller's name or search for a person or outcome.
   **Show overdue** includes open calls and past-due callbacks. Follow-ups
   scheduled for later have their own dates. Dates use Eastern time.
4. Check **Needs attention** before asking someone to repeat a call. A draft
   was not sent. An unconfirmed action may already be in NXT. Only the caller
   should check the existing save. **No action needed** includes a reason and
   stays in the app. A qualification alone does not prove a call took place.

Each assignment counts once, not once per attempt. One person on two lists has
two assignments. The caller table excludes unassigned work. The dashboard
allows reassignment only before activity starts. The server rechecks access,
the current list, assignment versions and saved activity before a batch save.
If one selection changed, reload and review the whole selection.

## Prospect Pool and project calls in My Tasks (December 16, 2026)

1. Open **My Tasks**. **Ready to call** includes both Prospect Pool and project
   assignments. Use **Show calls from** to focus on one list. A Pool assignment
   is labeled **Prospect qualification**. Its first call has no assigned deadline.
2. Read **Why you're calling** and the donor briefing. If the person appears on
   two lists, check both assignments before calling. Saving on one card does not
   close the other one. Do not enter the same interaction twice.
3. Choose what happened. For a callback, choose the next date. The person
   returns to **Ready to call** when due. Until then, look in **Scheduled
   follow-ups** after the action is confirmed.
4. Choose **Save to NXT** for a completed interaction. Check for **Saved to NXT**.
   A draft is not sent. If the save is not confirmed, review the saved work;
   do not record another call. If already entered in NXT, use **Already
   recorded in NXT** to select and confirm the matching action.
5. If a call is unnecessary, select **No action needed** and give the reason.
   This stays in the app. Find closed cards in **Saved activity**.

On a Pool card, **Qualification** is a separate, optional relationship
decision. **Save qualification to NXT** updates the existing MGOGPT field,
not the call. After saving a qualified result, **Request portfolio assignment**
asks Advancement Services to review it. This request does not assign a solicitor.

Managers still assign people in the original Pool or project. The Pool shows
the latest saved call result, NXT confirmation status and next date, or the
reason no action was needed. Viewing an MGO's Tasks is read-only.

### Assignment boundaries

Opening My Tasks reads saved information only. The app uses the current Pool
assignment, not a name match. Missing or conflicting NXT IDs and pending help
or assignment requests are held for review. A previous qualification alone
is not proof of a call. Pool calls use the same action history and verification
as projects. Each assignment cycle has its own inactive, unshared internal
record, created on first explicit outreach activity; it is not a report or
new portfolio assignment. Changing callers does not transfer the prior
caller's drafts. No bulk import, query refresh or data migration is needed.

## Labeled contact fields (December 8, 2026)

Managers can select up to ten additional phone/email output columns, with a type
and short display label, in Outreach setup. Existing primary/alternate/email
mappings continue to work unchanged. Choosing additional fields opts that project
into labeled contact rows; known Cell/Home/Business/Primary/Preferred column
names receive readable labels. Email output called "Phone Number" by NXT is
still email when mapped as email. No field is enabled merely because it appears
in a refreshed query.

Mappings require exact, unambiguous headers. Missing/renamed fields do not fall
back to old contact values. Empty values stay hidden, identical dialable phone
numbers are combined while extensions remain distinct, and email duplicates
are case-insensitive. Saved coverage includes additional phone fields but never
counts email fields as phone availability. Read-only previews cannot dial/copy.

Contact activity filtering remains in the selected query. If the output omits
active/inactive flags, the app cannot independently certify that every returned
contact is active; output names alone do not establish activity or consent.
Contact mapping changes use existing manager access, revision checks and audits.
They do not change assignments, guidance, history, NXT contacts or NXT actions.

## Call briefing and plain-language instructions (December 1, 2026)

The call card's **Donor briefing** uses fixed rules, not an AI service.
It reads only the project's authorized saved query results. Opening a card does
not call NXT, submit an action, send a message, or save a new briefing.

- Last gift amount, date, type and fund are shown when explicitly identified by
  Last Gift output fields. Largest-gift and spouse fields are not substituted.
- Last Action fields, including date, summary, notes, type and status, are shown
  when available. Complete numbered Actions slots can also supply the most
  recent listed past action; future-only actions are labeled upcoming, not
  completed contact. This is not proof of a complete action history.
- Gift and action details stay within their source row and repeated-field slot.
  Duplicate rows are not summed. Conflicting values, ambiguous fields and
  invalid dates/amounts are left for review instead of guessed.
- Matching unpaid installment balance/due-date fields appear automatically
  unless the manager explicitly disabled pledge reminders. Existing pairing,
  past-due/project-deadline filters and conflict checks are unchanged. Whole
  pledge balances and original installment amounts are not substituted for
  unpaid installment balances or added to a misleading total.
- The short summary describes those facts, with the full gift/action text
  under Gift and action details. The list update date remains visible. Missing
  values mean unavailable information, not no giving, no actions, or no pledges.
- New query fields become available after the existing list refresh completes.
  Read-only inspection of Erica and Leslie's saved output on December 1 found
  last-gift and installment fields but no last-action fields yet. No live query
  was refreshed or modified as part of this implementation.

As of December 3, project instructions appear once above the assignments and
remain available during guided calls and read-only previews, not repeated inside
each call card. Generic contact-preference reminders are removed for assigned
outreach. Specific recorded restrictions remain visible. The recording checkbox
confirms the actual outcome rather than asserting a contact-preference check.
New events store `outcomeConfirmed`; legacy `contactReviewed` events and clients
remain supported without rewriting history. Exact saved-result verification
compares both fields, so an omitted or changed acknowledgment cannot advance a call.

The outreach briefing shares the portfolio briefing's presentation, with Last
gift, Pledges and Last action sections from available saved query facts. Future
actions remain labeled Upcoming action; full gift/action details are expandable
in both compact and guided views. Missing/conflicting data and the saved update
date stay explicit. No new AI service, provider lookup or database schema is added.

Manager-written instructions and notes are preserved. Only the known stock
year-end/outline wording is updated for display; custom instructions and specific
cautions are never broadly stripped. App-only choices, duplicate-action
safeguards, access rules, ownership, NXT submission and recovery are unchanged.

Project Outreach extends explicitly shared Project Prospecting constituent lists. It does not assign an NXT solicitor, change a portfolio, add a membership custom field, make calls, or send email.

## Staff workflow

1. Admin or Advancement Services creates a project using the intended saved constituent query and explicitly grants access to managers and callers. Check the query ID before refreshing; no new query is selected or run by Outreach itself.
2. Refresh the list through the existing query workflow. Map Constituent System Record ID, not the lookup ID or query row ID. Include constituent name, phone and contact restrictions in query outputs where available.
3. Open Outreach assignments. Save the name/contact columns, project deadline, caller instructions and NXT action type. Changing the project deadline does not silently change existing assignments.
4. Select people individually or in batches of up to 100, choose an active project member and due date, review, then confirm. Reassignments preserve history. One caller per constituent per project; different projects may have separate assignments.
5. MGOs open Tasks and choose Start / continue my calls or View my assignments. The dedicated caller workspace shows only their own assignments and their unfinished NXT updates, even if the caller is also a manager. Project instructions appear once above the list; donor briefings and person-specific notes accompany each call. Specific recorded restrictions remain visible, without a generic contact-preference review prompt.
6. Start with **Record outreach**, **Already recorded in NXT**, or **No action needed**. Only the selected path's fields appear. For Record outreach, enter an outcome, actual date and notes, then choose completion or a follow-up date. Save outcome only keeps the result locally; Save & submit NXT action saves first and then attempts the NXT action using the recording user's own NXT connection and verified fundraiser ID.
7. NXT confirmation is separate from outreach completion. An unsubmitted/unconfirmed action stays visible in Open outreach even if outreach is complete. Reopen recorded outcomes to submit a saved draft or verify an existing action. Verification never creates, resends or edits an action.

## Security and durability

### Three-choice activity entry

Each person's call details starts with three explicit choices, not a preselected
interaction form. Selecting a choice only changes the display; even the existing
action picker waits for an explicit lookup. **Change activity** returns to the
choices, restores keyboard focus and keeps unsaved interaction notes, app-only
reasons and existing-action selections for that person during this open session.
Only the selected path's explicit save applies. Cancel warns before discarding
unsaved work, including a hidden existing-action selection. A fresh choice screen
alone does not raise an unsaved-work warning.

Busy or unavailable assignments cannot switch into a new path. Pending NXT work
still blocks existing-action links and app-only closures. An uncertain link keeps
its recovery screen rather than offering a replacement outcome. The next person
starts with fresh choices after the existing saved-result verification succeeds.
Read-only MGO previews can navigate the same choices, but all data-entry, NXT
lookup and save controls remain disabled. There are no schema, permission,
assignment, NXT-write or provider-request changes in this display improvement.

### Personal priorities overview

Tasks is a primary Home and navigation shortcut. `/tasks` opens the current
assigned call list directly, without a management step or report tabs. Multiple
active projects use a picker; changing projects requires confirmation to avoid
silently losing an open outcome. Project Prospecting remains separate in Reports.
The existing signed-in-only priorities endpoint is unchanged for other callers.

The new saved workspace overview honors the validated selected MGO workspace.
An Admin/Executive viewing an MGO sees a clearly labeled read-only preview, not
their own empty queue. Both accounts must have explicit project access. Persisted
roles, active status, origin and sharing are checked in the aggregate SELECT.
Invalid workspace selections fail closed, rather than falling back to another
person or showing a false zero. The dedicated preview route rechecks access after
reading, returns only that caller's assignments/authored history, strips all write
capabilities and rejects POST. Recording, NXT submission and verification still
require the actual caller's login. No impersonation, grants or reassignment.

Call instructions open by default in personal Tasks and workspace previews.
Preview call details opens the same saved contact, restriction, pledge, instruction
and latest-outcome context, plus a disabled rendering of the caller's outcome form.
Preview dialing, clipboard, save and NXT controls cannot be used. No draft or unload
warning is created. Back to assignments restores the originating card's focus and
the list's filters/page. A failed access reload hides preview content; an assignment
removed from saved status cannot continue to show stale call details. Own-login call
recording and the server's existing read-only preview boundary remain unchanged.

Valid phone numbers are `tel:` links on the signed-in caller's current assignment
cards and in their call details, including alternate numbers and supported
extensions. They open the device's configured calling application, not an
in-app dialer. Clicking never records an outcome or creates an NXT action.
Read-only previews and other callers' cards stay non-dialing. Malformed numbers
remain visible as text, and contact-preference warnings remain in place.

Personal Tasks and the caller view contain no team-management links, even for an
Admin viewing the MGO layout. The existing explicit manager routes retain their
permissions and tools. Portfolio follow-ups remain in Follow-ups & Discussion.
No new tasks, provider requests, schedule changes or schema changes are introduced.

Opening outreach from Tasks uses `?from=tasks`. `/project-outreach/:listKey`
defaults to a dedicated assigned-outreach workspace with a fixed return to My
Tasks. It has no Reports navigation, prospecting tabs, query refresh controls,
bulk assignment controls or team statistics. Direct links use this same caller
view. Only the explicit `?view=manage` route opens the existing manager workspace;
existing server permissions still control every read and write. Project
management remains on the separate outreach landing page, not My Tasks.
Project Prospecting stays in Reports; it is not shown as personal work
without actual assignments or unfinished actions.

The Start shortcut consumes `start=calls` once, preserves other safe URL context,
and opens only the signed-in caller's next eligible assignment. View my
assignments opens the personal list without opening an outcome. The separate
Finish NXT updates shortcut uses `focus=nxt` to show the caller's own unfinished
events, including after reassignment, without placing the person back in the
calling queue. Status filters, saved activity, instructions and personal NXT
help remain available. Opening an individual call shows contact context before
the outcome form; cancellation returns to the originating assignment when it
is still visible, otherwise to the call launcher. The existing unsaved-edit
confirmation, serial saves, verification and no-replay protections are unchanged.

Project Outreach's landing page shows the signed-in caller's saved workload
across explicitly shared projects: overdue, due today and upcoming assignments,
plus their own NXT drafts and actions awaiting verification. Projects with due
work appear first. Local filters narrow the project list; Open outreach uses the
existing workflow and does not start a call or submit an action automatically.

One aggregate database SELECT checks the persisted active account, caller role,
project sharing and app origin in the same statement. Managers do not bypass
project sharing or receive other callers' personal counts. Assignment and event
aggregates stay separate so multiple outcomes cannot multiply assignment totals.
Authored NXT work follows the original recorder after reassignment. No names,
contact details, outcome notes, credentials or provider responses enter this API.

These are scheduled-work counts, not live contact eligibility or a guarantee of
the guided-call queue size. Missing query members remain counted until staff
resolves the saved assignment; the individual project still applies its existing
membership, uncertainty and contact-review safeguards. Completed outreach is not
made due again because it has NXT paperwork outstanding. Assignments can count
in multiple projects; action counts are not unique people.

The overview uses the server's Eastern date and displays when saved counts were
read. Reload reads saved aggregates only. Errors, malformed payloads and missing
project counts never become false zero totals; project navigation remains usable.
No new schema, NXT requests, refreshes, notifications, grants or mutations.

### Manager progress

The collapsible Team progress panel uses the existing saved project payload for
Admin/Advancement Services managers only. It does not fetch NXT, change access,
assign callers or submit outcomes. Counts always cover the accessible project,
not the current table search or pagination. Unassigned counts use unique system
record IDs in the current saved query. Former/inactive callers remain visible
when they own assignments or outstanding action history; they are not added to
the eligible caller picker.

Assigned/not-started/overdue/due-today/complete and assignment-review counts use
current assignment ownership. NXT draft/verification counts use each event's
recording user, even after reassignment, and count actions rather than people.
Complete is not a claim of NXT confirmation. Overdue excludes completed work and
uses the server-supplied date, not the browser's local date. Counts overlap.

Selecting a count opens the matching people, clears hidden search/status/scope
filters and existing selections, and focuses an explanatory heading. Back to
previous view restores prior filters/page. Manual filter edits exit the progress
focus. Open outcome drafts disable count navigation; the guided caller workflow
remains caller-specific and retains the prior focused view on cancellation.
Existing per-user submit/verify controls remain unchanged; no manager can submit
someone else's action from this panel.

### Guided calling queue

Start my next call opens the signed-in caller's own available assignments across
the current project, independent of the overview's filters or page. Overdue
follow-ups come first, then overdue/today assignments, then not-started work.
Future follow-ups, completed outreach (even with unsubmitted NXT paperwork),
inactive/unshared callers, missing query members and uncertain NXT actions are
not suggested. This is a saved-data work queue, not permission to contact someone.

The guided view shows one person's combined saved phone values, restrictions,
project overlap warning, caller instructions and latest outcome. Focus moves to
the person's name, so contact checks appear before outcome entry. No call, query
refresh, portfolio change or NXT request occurs when starting the queue.

Save & next (local only) records the outcome without NXT. Save, submit & next also
explicitly submits its NXT action using the existing receipt safeguards. Both
reload saved status and compare the exact immutable outcome before advancing;
the latter also requires persisted NXT confirmation. An uncertain response stops
the flow. Reload can recover a saved outcome, after which the caller explicitly
continues or verifies/submits that same saved event. No automatic resend occurs.

The next person is selected from the refreshed assignments. People already
handled during this page session are not automatically offered again, including
same-day follow-ups. Nothing is silently marked complete. Cancel asks before
discarding edits and returns to the prior list filters; existing list/history
controls remain available. No database/schema or provider-write contract changes.
Explicitly rejected saves can be retried or cancelled without hiding the person.
Unconfirmed attempts left for the list are paused separately, not counted as
handled. Reloading an exhausted queue offers newly available assignments without
automatically opening a call or losing the previous result.

### Setup and readiness checklist

Outreach now includes a collapsible checklist of saved query results, system-ID
and contact mappings, deadline, instructions and eligible caller access. Links
open the current project's configuration/access tab or focus the relevant setup
field. Go to list refresh only focuses the existing control; it does not run a
query. Empty complete query results are not displayed as a refresh failure.

Caller NXT setup is advisory and reads database flags only. It does not retrieve
tokens, renew credentials, call NXT, or promise successful submission. Managers
see only active, explicitly shared eligible callers; MGOs see only themselves;
executive-only viewers get no connection metadata. Saved mappings are not proof
of an active fundraiser: the existing live identity/permission checks still run
on submission. An expired access token with a saved refresh token is described
as renewal due, not a failed connection. Connection status unavailable, missing
phone/restriction outputs, or missing instructions do not add write gates.
Save outcome only remains independent of NXT connectivity. No schema migration,
automatic access grants, source refresh, or action submission is introduced.

### Existing safeguards

- Existing active-account and explicit project-viewer authorization applies to every endpoint; Admin does not bypass project access. Executive-only viewers cannot assign, record or submit.
- Managers assign only active, explicitly shared callers with MGO or management roles. MGOs record only their own assignments and submit/verify only their own immutable outcomes.
- Same-origin JSON writes, bounded inputs, optimistic report/settings/task revisions, current snapshot checks and transaction row locks protect mutations. Audit insertion is part of each assignment/outcome/settings transaction.
- Assignments and outcomes are application-only durable tables. A refreshed query does not delete assignments, outcomes or NXT receipts. Missing query members pause new outcomes but retain history and existing-action verification.
- Overlap warnings reveal only other accessible projects. Identity deduplication uses the explicitly mapped NXT system record ID; never names.
- Each outcome has a stable UUID. A durable local claim plus the existing global NXT create receipt prevents replay. Unknown POST/PATCH results remain held; there is no timer-based unlock or automatic resend. Exact existing-record verification includes constituent, date, notes/reference, completion, category/type and fundraiser.
- A create guard that explicitly refuses before any provider call because of an unrelated pending receipt can return that outcome to draft only if no matching durable receipt exists. All uncertain creates remain protected.
- NXT verification and its local event confirmation commit atomically. Receipt fallback can recover a lost local receipt checkpoint using owner and exact saved payload.
- Calls are serial per UI submission, with 12-second provider timeouts and zero POST/PATCH retries. The UI times out after 60 seconds and asks for saved-status reload rather than resubmitting.

## Pilot limits and recovery

Existing query result limits still apply (see Project Prospecting documentation). The view supports 10,000 saved assignments/outcomes per project and 25 visible people per page; use a new project for a new cycle. No automatic notifications, outbound calls or second planned NXT follow-up actions are created. The follow-up date is tracked in this project and the completed action notes.

If an action exists but differs from the immutable saved outcome, staff must inspect/correct that existing record in NXT, then verify its system ID. Do not create a replacement. If no receipt or record can be confirmed, escalate for administrator review; this pilot deliberately has no unsafe release button. Staff losing project access cannot submit or verify until authorized access is restored. No background or shared-account impersonation is used.

The first real query ID, deadline and authorized callers must be supplied before the live pilot. End-to-end NXT writes require a staff-controlled test constituent or an explicitly supervised real action. Local tests never use production donor records or NXT.

## Verification

Required workflow tests cover mapping, deduplication, form flow, role/API boundaries, timeout handling and action receipts. `projectOutreach.integration.test.js` additionally runs real prepared SQL against a disposable PostgreSQL fixture, enabled only by `PROJECT_OUTREACH_TEST_PG_SOCKET=/private/tmp/project-outreach-pg.<suffix>` on port 55451. It never reads `DATABASE_URL`. Test roles, snapshots and constituents are fictional.

## Saved Outreach Statuses

The call history, today's saved summary, team progress and event-save notices use
shared display labels. These are separate from assignment completion:

- **Saved in app only:** the outcome is saved, but has not been submitted to NXT.
  This is a neutral state, not a failed call. Only its recording user can submit it.
- **Confirmed in NXT:** the saved event confirms the NXT action. It does not mean
  a message was sent to the constituent.
- **Existing NXT action linked:** a confirmed saved event links an existing action;
  no new NXT action was created. A source marker alone never earns this label.
- **Needs NXT verification:** processing, review or unrecognized states require
  checking the existing action, not creating a replacement. The recording user's
  existing verification controls remain unchanged.

Today's confirmed count still includes confirmed existing-action links and says
so explicitly. Counts, action ownership, permissions and retry rules are unchanged.
Save notices use the reloaded event, not only a successful POST acknowledgement;
specific server guidance is preserved. Missing saved-event evidence prompts a
reload instead of a success claim. A separate **Link not yet confirmed** heading
covers an uncertain app link without implying that the NXT action itself failed.
**Outreach complete** describes the assignment, not NXT confirmation. **No action
needed** remains a separate app-only disposition, not an attempted call or NXT
submission backlog.

## No action needed (app only)

The assigned caller can choose **No action needed** from call details, select **Already handled**, **Duplicate outreach**, **Assigned to another team**, **Not appropriate now**, or **Other**, then explicitly save. Nothing is preselected or saved by selecting a reason. Notes are optional for the four quick reasons; **Other** requires a nonblank explanation. The selected reason and notes together must fit within 2,000 characters, with no silent truncation. Both are preserved when switching activity paths; leaving unsaved edits still requires confirmation. If an interaction already exists in NXT, use **Already recorded in NXT** to link it rather than closing without an action.

This closes only that project's assignment. It does not record an interaction, create an NXT action or receipt, send a message, change portfolio ownership, or add a pending NXT update. Historical interactions remain unchanged. No-action closures have a separate count and status filter, distinct from completed outreach and attempted/reached metrics. Quick reasons and notes are stored together in the existing plain-text `reason` field; older free-text closures remain readable and reopenable without a database migration.

The separate **No action needed (app only)** status view shows the saved reason, staff member and timestamp. The current assigned caller can explicitly reopen the assignment; its previous not-started/follow-up stage and current due date are retained. Managers viewing another MGO's Tasks cannot close or reopen it on that person's behalf. A refresh or reassignment does not silently erase a closure.

Both operations recheck explicit active project access, caller ownership, task revision, settings revision, source snapshot and constituent membership under the existing transaction locks. Any draft, processing or review NXT event blocks the change, including one recorded by a previous caller. Existing pending/uncertain NXT work must be finished first, not hidden by an app-only decision. Closed-without-action tasks cannot accept a new interaction until reopened.

The additive startup migration adds nullable `project_outreach_tasks.no_action_needed` JSONB. Existing rows are unchanged. Closure records reason, actor, timestamp and previous stage there; closure and reopening also append to `project_outreach_audits` in the same transaction. An audit failure rolls back the status change. Stale or duplicate requests are refused with 409 rather than replayed. The UI disables repeat writes and advances only after reloading the exact saved disposition; uncertain responses require a saved-status reload. No automatic resubmission is added.

Use **Already recorded in NXT** for interactions entered directly in NXT, as described below. Use the existing receipt verification workflow for previously submitted app actions.

## Already recorded in NXT

In call details, the signed-in assigned caller chooses **Already recorded in NXT**,
then **Show my recent NXT actions**. Up to 20 eligible completed actions appear
newest first, with date, summary and the credited caller. **Review this action**
rereads the selected action and opens its details; selecting it does not link it.
**Use an action system record ID instead** retains the single-action fallback.
Nothing loads automatically and no NXT write occurs. Their own NXT connection and
directly verified active fundraiser mapping are required; names, shared reporting
credentials and workspace previews cannot substitute for that identity.

The check requires the same constituent, completed status, valid non-future action
and completion dates, and the caller among the credited fundraisers. The caller
reviews the original date, category, type and notes, selects the actual outcome
and an app-only next step, then explicitly confirms that the interaction belongs
to this project. No project relationship is inferred from a fundraiser or date
alone. Missing action details fail closed.

The picker makes one action-list GET to `/constituent/v1/constituents/{id}/actions`
after verifying the caller's fundraiser. The ID comes from the authorized saved
assignment, never from a client-supplied constituent ID. The single-constituent
endpoint has no documented limit/date filter; the app validates a maximum of
2,000 returned rows and offers manual lookup for oversized/malformed responses.
It does not scan all actions, follow `next_link`, fetch each row separately, or
cache donor actions across people. Matching results are sorted locally and capped
at 20. Partial results and empty matches have distinct, non-alarming explanations.
The cap is a display limit, not an assertion that NXT returned only 20 records.
See the [Blackbaud Interactions connector contract](https://learn.microsoft.com/en-us/connectors/blackbaudinteraction/#list-constituent-actions).

Persisted access, ownership, revisions, current query membership and pending
outcomes are checked both before and after provider reads. Already-linked actions
and conflicting duplicate IDs are excluded. Full notes and fingerprints are not
returned in the picker. Selecting an action uses the unchanged exact-action
verification path; final linking still performs a fresh NXT check. Stale responses
are hidden if the assignment, report, snapshot or viewer changes. Read-only MGO
workspace previews cannot load or link actions. No new schema is required.

**Link existing action** rereads NXT and rejects changed details using a server
fingerprint. Persisted access, sharing, assignment ownership, task/settings/report
revisions and current query membership are rechecked. Completed or app-only-closed
tasks, missing query members and any unconfirmed outcome block a new link. An
action carrying the app's outreach reference must use existing receipt recovery,
not this path. Managers cannot link on another caller's behalf.

The additive `project_outreach_action_links` table has a unique app-origin/action-ID
key and a unique event reference. Transactional locking serializes competing links
across projects; existing app-submitted event action IDs are also checked. Linking
inserts one confirmed event, preserves the checked NXT details as a snapshot,
updates the assignment's stage/due date and records an audit atomically. Audit or
uniqueness failure rolls everything back. No NXT create receipt, action, message,
follow-up action, portfolio assignment or notification is created or modified.

The UI advances only after the exact link is present in reloaded saved status.
An uncertain save stops for a status reload and explicit continuation; it never
automatically retries. Linked events are labeled **Existing NXT action linked**
and keep their original interaction date. The link is a checked-at-link-time
snapshot, not continuous synchronization of later NXT edits or deletions. The
existing app submission and exact receipt-verification workflow is unchanged.

## Manager instructions and person-specific guidance

In **Manage team outreach**, managers can choose **Edit project instructions**
without reopening technical setup. Instructions apply to all callers in that
project, support up to 2,000 characters, and have an optional suggested outline.
The caller view also explains how to record an actual interaction, save locally,
submit to NXT, or close an assignment with an app-only no-action reason.

Each assigned person has **Add outreach details** (or **Edit outreach details**).
Managers can enter an outreach objective (300 characters), talking points and
background (4,000), and a suggested ask or next step (1,000). The caller sees
these details in the call view; the list keeps longer guidance collapsed. These
are internal project instructions, not outcome notes. They are visible to staff
with project access, remain app-only, and are never automatically copied into
an NXT action. Saving does not send a notification or modify NXT.

Guidance survives source refresh, reassignment, and no-action closure. Saving it
does not change the caller, deadline, stage, outcome events, or NXT receipts.
The additive migration adds nullable `project_outreach_tasks.outreach_guidance`
JSONB. Explicit active project access and a management role are rechecked under
transaction locks; caller-only and workspace-preview views cannot edit it.
Saved source, report, settings and task revisions protect against stale edits.
Guidance and instruction changes have transactional before/after audit records;
an audit failure rolls back the edit. Clearing saved text requires confirmation,
as does cancelling a changed draft. An uncertain save requires reloading saved
status, never an automatic resend.

### Optional preparation queue

Managers can filter the list to **Project instructions only** or **Has
person-specific details**. Extra guidance is optional, not a readiness failure:
callers are never blocked just because no personal brief has been added.
**Prepare details one person at a time** captures the eligible open assignments
from the current filters across all pages. It excludes unassigned people,
unavailable callers, former query members, finished/no-action assignments and
people who already have guidance.

**Save details & next** advances only after reloading and verifying the exact
saved guidance. **Skip for now** writes nothing; changed drafts require discard
confirmation. **Return to list** restores the same filters and page. Reloaded
people who became ineligible or received guidance elsewhere are skipped, and
newly appearing people are never silently added to the captured selection.
The queue uses the existing guidance endpoint and its access, audit and revision
checks. It does not change assignment stages, create outcomes, or submit NXT
actions. No additional schema change is required.

# Conditional Pledge Context

Project managers can optionally enable saved pledge reminders when a single-row
query includes matching `Gifts N N Installments N N Installment Balance` and
`Installment Date Due` fields. Call cards show positive unpaid balances that are
past due or due by the project deadline; paid, empty and later installments stay
hidden. This is saved context, not a live balance, complete pledge history, or a
financial rollup. Missing/conflicting pairs require checking NXT. Fields are
paired within the same query row and exact gift/installment slot, never across
aggregated values. Default list-display columns can hide the underlying repeated
fields without deleting them or changing NXT. Existing projects are unchanged
unless a manager enables this option.
