# Outreach Practice And Mobile QA

## Staff Workflow

Open **My Tasks > Practice outreach safely**. Practice shows fictional people,
full example briefings and the same outreach forms used for real assignments.
Try recording an outcome, saving only a practice outcome, simulating an NXT
submission, linking one of three example actions, or choosing **No action
needed** with a reason. Restart clears the exercise. Leaving or reloading also
discards all temporary results.

Practice is deliberately separate from Chelsea's real outreach test list. That
list still contains real records and its NXT submission controls remain live.
Practice does not change access, assignments, portfolios, NXT data or app history.
Calls, copy controls and NXT profile links are unavailable in practice.

Choose **Spoke with them**, **No answer**, or **Left voicemail** directly on the
person's card. A shortcut only opens a draft; it does not save or submit anything.
**Other outcome**, **Already recorded in NXT**, and **No action needed** remain
separate choices.

**NXT action type for this call** starts with the project's default. Keep it or
choose the type that fits this interaction before confirming. The choice stays
with this call, even if saved as a draft. The next call starts with the project
default. Linking an existing NXT action keeps its original type.

Answer **Is another contact needed?** For a follow-up, choose a date. For
**No answer** or **Left voicemail**, review the short editable note and confirm it
is accurate, then save. The assignment stays open unless the caller explicitly
chooses **No - this outreach is complete**. **Change call date** allows backdating.
Changing an outcome never saves anything and requires confirmation again. Edited
notes are preserved, including when switching between activities.

Only a confirmed NXT result says **Saved to NXT**. Its confirmation also shows
whether outreach is complete or when follow-up is on the app's call list. The
follow-up is not a separate planned NXT action. Drafts, uncertain saves, app-only
decisions, and practice results must never imply successful live NXT submission.

Each assigned person's card shows **Recent outreach** once there is saved history
for that project. It lists the latest three activities by interaction date, the
staff member, and whether each is app-only, confirmed in NXT, or needs verification.
The current follow-up date appears separately; an old follow-up from a closed or
removed assignment is not presented as still due. **View notes & full history**
opens that person's complete saved notes without a lookup or write. These are
activities recorded or linked in this project, not a scan of all NXT activity.

On mobile, each assigned person's activity bar stays within that person's card
while scrolling. When a form is open, **Go to my notes** returns to it without
replacing the draft or submitting anything. The person's name remains on the bar.

## Calling Card Layout

The assigned call list opens in **Ready to call**: overdue follow-ups first, then
due assignments, then people not yet contacted. **Go to next person** uses the
same order. Future follow-ups appear in **Scheduled follow-ups**, with a clear
**Call again** date, and return to Ready when their due date arrives and the saved
list is reloaded. **Saved activity** separates completed outreach, no-action
decisions, and confirmed calls parked for today. **All my people** keeps the full
assignment history accessible.

**Review saved work** keeps drafts and unconfirmed saves separate from new calls,
including an earlier unfinished save behind a newer confirmed activity. It does
not offer dialing or new-outcome controls. Assignments unavailable for calling
also remain visible for checking. Changing views does not contact NXT or save
anything. An open draft locks view changes; canceling preserves the previous view.
A new save confirmation stays on its card until the caller changes views or
chooses the next person. Read-only previews use the same categories without
receiving recording permission.

The numbered card header identifies the person, due date, and outreach status.
**Why you're calling** and labeled contact details come first. Person-specific
manager notes remain expanded, including talking points and suggested next steps.
When no person-specific notes exist, the card refers to the project instructions
without inventing a call purpose.

At wide desktop sizes, the full donor briefing sits on the left and outreach
choices, the entry form, and save status sit on the right. Tablets and phones use
one column, with the briefing above the entry form. Mobile activity controls stay
within their person's card. Previous notes remain available under **Previous
activity**, with the latest project interactions and follow-up date visible.

Rearranging the card does not change assignment status, save/verification behavior,
NXT permissions, read-only previews, or practice isolation. Resizing does not
replace the form, discard a draft, or submit work. Briefings still load only as
their cards approach the viewport; the layout does not add live NXT lookups.

## Isolation Contract

The practice adapter accepts only `practice:outreach` operations and briefings.
It stores results in the mounted tab's memory, not the database or browser
storage, and contains no fetch/provider client. Missing or broken adapters fail
without falling back to the live request helper. The live helper rejects practice
targets and requests originating on `/tasks/practice`. List API context rejects
the reserved practice list key or practice marker before auth, database or NXT
work. These guards do not grant new access to any real list.

## Release QA

Run `npm run build` and `npm run test:browser` from `apps/web`. The first runs the
mandatory workflow suites, typecheck and production build. The second requires
installed Chrome/Chromium and uses only fictional data. No live donor interaction,
NXT creation, email send or authenticated provider flow is tested or implied.

Browser results are viewport checks in Chromium, not proof of behavior in iOS
Safari. Before broad rollout, spot-check the sticky bar with a long donor name,
the mobile keyboard and increased text size on an actual phone. Keep live NXT
acceptance separate and use an explicitly approved record and operation.

Calling-card layout checks cover 1440, 1280, 1024, 768, 390, and 320 pixel widths,
long instructions and contact values, tap-target size, visible briefing content,
desktop columns versus mobile stacking, draft preservation across resizing, and
absence of horizontal overflow. These run alongside the existing end-to-end save,
link-existing-action, no-action-needed, recovery, preview, and practice checks.

The mandatory browser checks exercise both quick-retry outcomes on desktop and
mobile: no automatic save, required date and confirmation, correct notes and
follow-up state, app-only versus NXT submission, next-person navigation, and the
same paths in practice with no network requests. Component tests also cover edited
or cleared notes, explicit completion, backdating, canceled discard and rejected
saves retaining the draft.

Direct-outcome checks cover keyboard activation, focus on the next question,
clearing dates when completing outreach, restoring follow-up without silently
restoring an old date, changing the outcome without losing notes, explicit NXT
confirmation, and next-person navigation at desktop and narrow phone widths.
Read-only previews cannot enter or save outcomes through any shortcut.

Per-call type checks at desktop, 390px and 320px widths cover the default,
changing the type, confirming again, the saved type, and a fresh default for
the next person. Practice uses the same choice without contacting NXT.

Ready-view checks cover desktop, 390px and 320px phones: matching list/next-person
order, separate future follow-ups/completed work/drafts, no calls from the saved
work review, readonly previews, pagination, and follow-ups returning on their due
date without another NXT write. Component and utility checks cover reassigned or
removed unfinished work, invalid/unavailable assignments, date rollover, and
retaining save confirmations until the caller moves on.
