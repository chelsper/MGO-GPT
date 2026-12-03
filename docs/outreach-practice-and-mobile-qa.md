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

For **No answer** or **Left voicemail**, choose when to try again, review the
short editable note and confirm it is accurate, then save. The assignment stays
open for follow-up. **More options: call date or finish outreach** keeps backdating
and explicit completion available without adding steps to a routine missed call.
Changing an outcome never saves anything and requires confirmation again. Edited
notes are preserved, including when switching between activities.

Each assigned person's card shows **Recent outreach** once there is saved history
for that project. It lists the latest three activities by interaction date, the
staff member, and whether each is app-only, confirmed in NXT, or needs verification.
The current follow-up date appears separately; an old follow-up from a closed or
removed assignment is not presented as still due. **View notes & full history**
opens that person's complete saved notes without a lookup or write. These are
activities recorded or linked in this project, not a scan of all NXT activity.

On mobile, each assigned person's activity bar stays within that person's card
while scrolling. When a form is open, **Go to open activity** returns to it without
replacing the draft or submitting anything. The person's name remains on the bar.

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

The mandatory browser checks exercise both quick-retry outcomes on desktop and
mobile: no automatic save, required date and confirmation, correct notes and
follow-up state, app-only versus NXT submission, next-person navigation, and the
same paths in practice with no network requests. Component tests also cover edited
or cleared notes, explicit completion, backdating, canceled discard and rejected
saves retaining the draft.
