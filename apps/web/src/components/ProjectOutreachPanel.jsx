import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { INTERACTION_TYPES, validActionDate } from "@/utils/actionEntryOptions";
import {
  outreachPeople,
  outreachCounts,
  outreachPledgeColumns,
  outreachPledgeContext,
  outreachFollowUpDates,
  OUTREACH_OUTCOMES,
  OUTREACH_NO_ACTION_REASONS,
  OUTREACH_DISPOSITION_LIMIT,
  outreachDispositionReason,
  validateOutreachOutcome,
  validateOutreachSettings,
  validateOutreachDisposition,
  noActionNeeded,
  outreachTaskStatus,
} from "@/utils/projectOutreach";
import { projectIdentity } from "@/utils/projectProspecting";
import { requestProjectOutreach } from "@/utils/projectOutreachRequest";
import { assignedTask, postAssignedCall, loadAssignedCalls } from "@/utils/assignedCalls";
import PoolQualification from "./PoolQualification";
import { buildBlackbaudConstituentProfileUrl } from "@/utils/blackbaudLinks";
import styles from "./projectOutreach.module.css";
import ProjectOutreachReadiness from "./ProjectOutreachReadiness";
import ProjectOutreachProgress from "./ProjectOutreachProgress";
import OutreachGuidanceEditor, { CallerInstructions, PersonGuidance } from "./OutreachGuidance";
import { hasOutreachGuidance, normalizeGuidance, sameGuidance, matchesGuidanceFilter, canPrepareGuidance, nextGuidanceTask } from "@/utils/outreachGuidance";
import OutreachContactDetails, { OutreachPhoneSummary } from "./OutreachContactDetails";
import OutreachBriefing from "./OutreachBriefing";
import OutreachDonorBriefing from "./OutreachDonorBriefing";
import OutreachCardBriefing from "./OutreachCardBriefing";
import OutreachRecentHistory from "./OutreachRecentHistory";
import OutreachSaveStatus from "./OutreachSaveStatus";
import { briefingDate, outreachBriefings } from "@/utils/outreachBriefing";
import { outreachPhoneCoverage } from "@/utils/outreachReadiness";
import OutreachCallSummary from "./OutreachCallSummary";
import { outreachCallSummary, outreachResumeQueue, outreachCallerViews } from "@/utils/outreachCallSummary";
import { matchesOutreachProgress } from "@/utils/outreachProgress";
import OutreachExistingAction from "./OutreachExistingAction";
import { AddOutreachPerson, RemoveOutreachPerson } from "./OutreachRosterControls";
import { verifiedExistingLink } from "@/utils/outreachExistingAction";
import { outreachEventStatus, outreachEventNotice } from "@/utils/outreachStatus";
import {
  outreachCallLabel,
  recordedCallOutcome,
  canAdvanceCall,
} from "@/utils/outreachCallQueue";

const emptySettings = {
  nameColumn: "",
  phoneColumn: "",
  restrictionColumn: "",
  deadline: "",
  instructions: "",
  interactionType: "Solicitation",
};
const stageLabel = {
  not_started: "Not started",
  follow_up: "Follow-up needed",
  complete: "Outreach complete",
  no_action_needed: "No action needed (app only)",
};
const retryNotes = {
  no_answer: "Called; no answer.",
  voicemail: "Called; left voicemail.",
};
const callOutcomes = [["reached", "Spoke with them"], ["no_answer", "No answer"], ["voicemail", "Left voicemail"]];
const callerViews = {
  ready: ["Ready to call", "Overdue follow-ups first, then calls due today, then people not yet contacted."],
  scheduled: ["Scheduled follow-ups", "These people are scheduled for a later day. They return to Ready to call when their follow-up is due."],
  activity: ["Saved activity", "Completed outreach, no-action decisions, and calls already saved today. History stays on each person's card."],
  nxt: ["Saved work to check", "Review drafts and unconfirmed NXT saves here. Please do not enter the same call again. Some assignments may need help from Advancement Services."],
  all: ["All my people", "All your assignments and saved work, including previous activity."],
};

function OutreachActivityBar({ label, children }) {
  const bar = useRef(null);
  useLayoutEffect(() => {
    const node = bar.current, card = node?.closest("article");
    if (!card) return;
    const measure = () => card.style.setProperty("--outreach-toolbar-height", `${Math.ceil(node.getBoundingClientRect().height)}px`);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    return () => observer?.disconnect();
  }, [children]);
  return <section ref={bar} data-outreach-toolbar className={styles.inlineActivities} aria-label={label}>{children}</section>;
}

function savedDispositionTime(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime())
    ? date.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York", timeZoneName: "short" })
    : "Time unavailable";
}

function Setup({ saved, headers, report, snapshot, busy, onSave }) {
  const [settings, setSettings] = useState(saved.settings || emptySettings);
  const error = validateOutreachSettings(settings, headers);
  const coverage = outreachPhoneCoverage(report, snapshot, settings);
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!error) onSave(settings);
      }}
    >
      <p>
        Choose the query's contact columns. Assignment does not add a custom
        field or change a solicitor in NXT.
      </p>
      <div className={styles.fields}>
        {[
          ["nameColumn", "Constituent name", true],
          ["phoneColumn", "Phone number", false],
          ["alternatePhoneColumn", "Alternate phone number", false],
          ["restrictionColumn", "Contact restrictions / do-not-call", false],
        ].map(([key, label, required]) => (
          <label key={key}>
            {label}
            <select
              data-outreach-field={key}
              value={settings[key] || ""}
              required={required}
              disabled={busy}
              onChange={(e) =>
                setSettings({ ...settings, [key]: e.target.value })
              }
            >
              <option value="">
                {required ? "Choose output column" : "Not in this query"}
              </option>
              {headers.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label>
          Project deadline
          <input
            type="date"
            data-outreach-field="deadline"
            required
            value={settings.deadline}
            disabled={busy}
            onChange={(e) =>
              setSettings({ ...settings, deadline: e.target.value })
            }
          />
        </label>
        <label>
          Default NXT action type
          <select
            value={settings.interactionType}
            disabled={busy}
            onChange={(e) =>
              setSettings({ ...settings, interactionType: e.target.value })
            }
          >
            {INTERACTION_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      <section className={styles.brief} aria-label="Contact coverage preview">
        <strong>Contact coverage preview</strong>
        {coverage ? <p role="status">
          {coverage.withPhone} of {coverage.total} identified people have a phone in the selected columns.
          {coverage.withAlternateOnly > 0 && ` ${coverage.withAlternateOnly} ${coverage.withAlternateOnly === 1 ? "relies" : "rely"} on the alternate phone.`}
          {` ${coverage.missingPhone} ${coverage.missingPhone === 1 ? "has" : "have"} no mapped phone.`}
        </p> : <p>Coverage is unavailable until a complete list and constituent system ID mapping are saved.</p>}
        <small>Based on saved query values, not a live contact check. Changes apply only after Save outreach setup.</small>
        {!settings.restrictionColumn && <p>Optional: include a contact-preferences column to show any recorded restrictions beside the person's details.</p>}
      </section>
      <details>
        <summary>Additional contact details (optional)</summary>
        <p>Choose the phone and email fields to show on call cards. Use query outputs filtered to current contacts. Blank values stay hidden, and the same contact is shown only once.</p>
        <div className={styles.fields}>
          {[["emailColumn", "Email address"]].map(([key, label]) => (
            <label key={key}>{label}
              <select data-outreach-field={key} value={settings[key] || ""} disabled={busy}
                onChange={e => setSettings({...settings, [key]:e.target.value})}>
                <option value="">Not shown</option>
                {headers.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
            </label>
          ))}
        </div>
        {(settings.additionalContacts || []).map((contact, index) => <fieldset key={index} disabled={busy}>
          <legend>Additional contact {index + 1}</legend>
          <div className={styles.fields}>
            <label>Contact type {index + 1}<select value={contact.type} onChange={e => setSettings({ ...settings,
              additionalContacts: settings.additionalContacts.map((item, i) => i === index ? { ...item, type: e.target.value } : item) })}>
              <option value="phone">Phone</option><option value="email">Email</option>
            </select></label>
            <label>Contact column {index + 1}<select value={contact.column} onChange={e => setSettings({ ...settings,
              additionalContacts: settings.additionalContacts.map((item, i) => i === index ? { ...item, column: e.target.value } : item) })}>
              <option value="">Choose output column</option>{headers.map(h => <option key={h} value={h}>{h}</option>)}
            </select></label>
            <label>Contact label {index + 1}<input value={contact.label} maxLength={40} placeholder="Business phone"
              onChange={e => setSettings({ ...settings, additionalContacts: settings.additionalContacts.map((item, i) =>
                i === index ? { ...item, label: e.target.value } : item) })} /></label>
          </div>
          <button type="button" onClick={() => setSettings({ ...settings,
            additionalContacts: settings.additionalContacts.filter((_, i) => i !== index) })}>Remove contact field {index + 1}</button>
        </fieldset>)}
        <button type="button" disabled={busy || (settings.additionalContacts || []).length >= 10}
          onClick={() => setSettings({ ...settings, additionalContacts: [...(settings.additionalContacts || []),
            { column: "", type: "phone", label: "" }] })}>Add phone or email field</button>
      </details>
      {!!outreachPledgeColumns(headers).length && (
        <label className={styles.check}>
          <input type="checkbox" checked={settings.showPledgeContext !== false}
            disabled={busy} onChange={(e) => setSettings({ ...settings, showPledgeContext: e.target.checked })} />
          Show unpaid pledge installments that are past due or due by the project deadline
        </label>
      )}
      <label>
        Instructions for callers
        <textarea
          data-outreach-field="instructions"
          value={settings.instructions}
          maxLength={2000}
          disabled={busy}
          onChange={(e) =>
            setSettings({ ...settings, instructions: e.target.value })
          }
          placeholder="Purpose of the call, talking points, and next steps"
        />
      </label>
      <small>
        Changing the project deadline sets the default for new assignments.
        Existing due dates stay unchanged unless you explicitly assign them a
        new date.
      </small>
      <button disabled={busy || !!error} className={styles.primary}>
        Save outreach setup
      </button>
    </form>
  );
}

function OutcomeForm({
  task,
  saved,
  busy: working,
  onSave,
  onCloseWithoutAction,
  onCheckExisting,
  onRecentActions,
  onLinkExisting,
  onContinueExisting,
  onCancel,
  guided = false,
  unavailable = false,
  readOnly = false,
  initialActivity = null,
  initialOutcome = "",
  simple = false,
  practice = false,
}) {
  const busy = working || readOnly;
  const [activity, setActivity] = useState(initialActivity);
  const [existingOpened, setExistingOpened] = useState(initialActivity === "existing");
  const [existingDirty, setExistingDirty] = useState(false);
  const [notesEdited, setNotesEdited] = useState(false);
  const [showOutcomes, setShowOutcomes] = useState(!initialOutcome);
  const choiceButtons = useRef({});
  const returnToChoice = useRef(null);
  const [reasonCode, setReasonCode] = useState("");
  const [reasonNotes, setReasonNotes] = useState("");
  const disposition = outreachDispositionReason(reasonCode, reasonNotes);
  const reason = disposition.reason;
  const reasonError = disposition.error || validateOutreachDisposition({taskId: task.id, version: task.version, reason});
  const pendingNxt = task.events.some(event => event.state !== "confirmed");
  const [result, setResult] = useState(() => ({
    eventId: crypto.randomUUID(),
    taskId: task.id,
    version: task.version,
    outcome: initialOutcome,
    interactionType: saved.settings.interactionType,
    notes: retryNotes[initialOutcome] || "",
    actionDate: saved.today,
    stage: "follow_up",
    nextDate: "",
    outcomeConfirmed: false,
  }));
  const error = validateOutreachOutcome(result, saved.today);
  const followUpRef = useRef(null);
  const followUpDates = outreachFollowUpDates(saved.today);
  const retryOutcome = Object.hasOwn(retryNotes, result.outcome);
  const field = (name, value) =>
    setResult((current) => ({ ...current, [name]: value }));
  function chooseNextStep(stage) {
    setResult(current => ({ ...current, stage, nextDate: stage === "complete" ? "" : current.nextDate, outcomeConfirmed: false }));
  }
  function chooseOutcome(outcome) {
    setResult(current => ({
      ...current,
      outcome,
      notes: notesEdited ? current.notes : retryNotes[outcome] || "",
      stage: Object.hasOwn(retryNotes, outcome) ? "follow_up" : current.stage,
      outcomeConfirmed: false,
    }));
  }
  function changeActivity() {
    returnToChoice.current = activity;
    setActivity(null);
  }
  useEffect(() => {
    if (!activity && returnToChoice.current) {
      choiceButtons.current[returnToChoice.current]?.focus();
      returnToChoice.current = null;
    }
  }, [activity]);
  function chooseFollowUpDate() {
    followUpRef.current?.focus();
    try {
      followUpRef.current?.showPicker?.();
    } catch {
      // Keep the focused input usable when a browser does not allow the picker.
    }
  }
  const dirty = Boolean(
      existingDirty ||
      result.outcome ||
      reasonCode ||
      reasonNotes ||
      result.notes ||
      result.nextDate ||
      result.outcomeConfirmed ||
      result.interactionType !== saved.settings.interactionType ||
      result.stage !== "follow_up" ||
      result.actionDate !== saved.today,
  );
  function cancel() {
    if (
      dirty &&
      !window.confirm(
        "Leave this outcome? Unsaved edits will be discarded. If a save was attempted, check saved status before recording a replacement.",
      )
    )
      return;
    onCancel();
  }
  useEffect(() => {
    if (readOnly || !dirty) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [readOnly, dirty]);
  const actionDateField = <label>
      Interaction date
      <input type="date" value={result.actionDate} max={saved.today}
        onChange={e => field("actionDate", e.target.value)} disabled={busy} required />
    </label>;
  const interactionOptions = <div className={styles.fields}>
    {actionDateField}
    <label>
      Next step
      <select value={result.stage} disabled={busy}
        onChange={e => chooseNextStep(e.target.value)}>
        <option value="follow_up">Follow-up needed</option>
        <option value="complete">Outreach complete</option>
      </select>
    </label>
  </div>;
  if (noActionNeeded(task)) return <section className={styles.brief}>
    <h3>No action needed (app only)</h3>
    <p className={styles.notes}>{task.noActionNeeded.reason}</p>
    <p>No call or NXT action was created. Reopen this assignment from the No action needed view if further work is required.</p>
    {!readOnly && <button type="button" disabled={busy} onClick={onCancel}>Back to assignments</button>}
  </section>;
  return <>
    {!activity && <section className={styles.form} aria-label={`Choose outreach activity for ${task.name}`}>
      <h3>How would you like to handle this assignment?</h3>
      <p className={styles.help}>{readOnly
        ? "Preview only. Choose a path to see the caller's fields. NXT checks, entry and saving are disabled."
        : "Choose one path. Nothing is saved or submitted until you confirm in that path."}</p>
      <div className={styles.activityChoices}>
        {[
          ["record", simple ? "Other outcome" : "Record outreach", "Enter what happened, then save in the app or submit an NXT action."],
          ["existing", "Already recorded in NXT", "Find and link your completed action without creating another one."],
          ["no_action", "No action needed", "Close this assignment with a reason. App only; no NXT action."],
        ].map(([key, label, description], index) => <button key={key} type="button"
          ref={node => { choiceButtons.current[key] = node; }}
          autoFocus={!guided && !readOnly && index === 0}
          className={styles.activityChoice} aria-label={label}
          disabled={working || unavailable || (key !== "record" && (pendingNxt || task.stage === "complete"))}
          onClick={() => { setActivity(key); if (key === "existing") setExistingOpened(true); }}>
          <strong>{label}</strong><span>{description}</span>
        </button>)}
      </div>
      {pendingNxt && <p className={styles.help}>Finish or verify the existing NXT updates before linking an action or closing this assignment without action. Saved outcomes are kept.</p>}
      {!pendingNxt && task.stage === "complete" && <p className={styles.help}>This assignment is already complete. You can record a later interaction; the existing completion and history are kept.</p>}
      {dirty && !readOnly &&
        <p className={styles.help}>Unsaved details are kept while you switch choices here. Only the path you explicitly save will be recorded.</p>}
      {!readOnly && <div className={styles.tools}><button type="button" disabled={busy} onClick={cancel}>Cancel</button></div>}
    </section>}
    {existingOpened && <div hidden={activity !== "existing"}>
      <OutreachExistingAction task={task} saved={saved} busy={working} readOnly={readOnly} active={activity === "existing"}
        unavailable={unavailable || pendingNxt || task.stage === "complete"}
        guided={guided} onRecent={onRecentActions} onCheck={onCheckExisting} onLink={onLinkExisting} onContinue={onContinueExisting}
        onDirtyChange={setExistingDirty} onBack={changeActivity} onCancel={cancel} practice={practice} />
    </div>}
    {activity === "no_action" && <form className={styles.form} aria-label={`No action needed for ${task.name}`}
    onSubmit={event => event.preventDefault()}>
    <h3>No action needed: {task.name}</h3>
    {readOnly && <p>Preview only. Nothing can be entered or saved here.</p>}
    <p>{practice ? "Try closing this fictional assignment with a reason. This decision lasts only until you restart or leave practice. No real assignment or NXT record changes."
      : "Close this project assignment in the app only. This does not record a call, create an NXT action, or change portfolio ownership. You can reopen it later."}</p>
    <fieldset className={styles.outcomePicker} disabled={busy}>
      <legend>Reason no action is needed</legend>
      <div className={styles.outcomeOptions}>
        {Object.entries(OUTREACH_NO_ACTION_REASONS).map(([key, label], index) => <label key={key}
          className={`${styles.outcomeChoice} ${reasonCode === key ? styles.outcomeSelected : ""}`}>
          <input type="radio" name={`no-action-reason-${result.eventId}`} value={key}
            checked={reasonCode === key} required
            autoFocus={!readOnly && (reasonCode ? reasonCode === key : index === 0)}
            onChange={() => setReasonCode(key)} />
          <span>{label}</span>
        </label>)}
      </div>
      <small>Choose a reason, then save. Selecting a reason does not save or submit anything.</small>
    </fieldset>
    {reasonCode === "handled" && <p className={styles.help}>If you want to link an interaction already recorded in NXT, use Change activity and choose Already recorded in NXT instead.</p>}
    <label>{reasonCode === "other" ? "Explanation (required)" : "Additional notes (optional)"}
      <textarea value={reasonNotes} maxLength={OUTREACH_DISPOSITION_LIMIT} required={reasonCode === "other"} disabled={busy}
        aria-describedby={`no-action-help-${result.eventId}`}
        aria-invalid={Boolean(reasonCode && reasonNotes && disposition.error)}
        onChange={event => setReasonNotes(event.target.value)} />
    </label>
    <small id={`no-action-help-${result.eventId}`} role="status">
      {disposition.error || `${reason.length.toLocaleString("en-US")} / 2,000 characters, including the selected reason. ${practice ? "Temporary practice result only." : "Saved only in this project's history."}`}
    </small>
    <div className={styles.tools}>
      <button type="button" className={styles.primary}
        disabled={busy || unavailable || pendingNxt || task.stage === "complete" || !!reasonError}
        onClick={() => onCloseWithoutAction(task, reason)}>
        {practice ? "Save practice decision" : guided ? "Save no action needed & next" : "Save no action needed (app only)"}
      </button>
      <button type="button" disabled={working} onClick={changeActivity}>Change activity</button>
      {!readOnly && <button type="button" disabled={busy} onClick={cancel}>Cancel</button>}
    </div>
  </form>}
    {activity === "record" && (
    <form
      className={styles.form}
      onSubmit={(e) => e.preventDefault()}
      aria-label={`${readOnly ? "Preview outcome" : "Record outcome"} for ${task.name}`}
    >
      <h3>{readOnly ? "What the assigned caller can record" : `Record outcome: ${task.name}`}</h3>
      {readOnly && <p>Preview only. These fields show the caller's workflow; nothing can be entered, saved, or submitted here.</p>}
      {simple && !showOutcomes ? <div className={styles.chosenOutcome}>
        <p><strong>What happened?</strong> {callOutcomes.find(([key]) => key === result.outcome)?.[1] || OUTREACH_OUTCOMES[result.outcome]}</p>
        <button type="button" disabled={busy} onClick={() => setShowOutcomes(true)}>Change outcome</button>
      </div> : <fieldset className={styles.outcomePicker} disabled={busy}>
        <legend>What happened?</legend>
        <div className={styles.outcomeOptions}>
          {Object.entries(OUTREACH_OUTCOMES).map(([key, label], index) => (
            <label key={key} className={`${styles.outcomeChoice} ${result.outcome === key ? styles.outcomeSelected : ""}`}>
              <input
                type="radio"
                name={`outcome-${result.eventId}`}
                value={key}
                checked={result.outcome === key}
                onChange={() => chooseOutcome(key)}
                autoFocus={!readOnly && index === 0}
                required
              />
              <span>{simple && key === "reached" ? "Spoke with them" : key === "contact_issue" ? "Contact issue" : label}</span>
            </label>
          ))}
        </div>
        <small>{readOnly ? "Outcome choices available to the assigned caller. Selection is disabled in this preview."
          : "Selecting an outcome only fills this form. Nothing is saved or submitted yet."}</small>
      </fieldset>}
      {simple ? <label>
        Is another contact needed?
        <select value={result.stage} disabled={busy} onChange={e => chooseNextStep(e.target.value)} autoFocus={!readOnly && !!initialOutcome}>
          <option value="follow_up">Yes - keep on my follow-up list</option>
          <option value="complete">No - this outreach is complete</option>
        </select>
      </label> : retryOutcome ? <p className={styles.help}>
        {result.stage === "follow_up"
          ? "Choose when to try again. This person will stay on your follow-up list."
          : "You chose to finish outreach. This person will leave your open assignments."}
      </p> : interactionOptions}
      {result.stage === "follow_up" && (
        <div className={styles.followUp}>
          {simple && <p className={styles.help}>{retryOutcome ? "When should you try again?" : "When will you follow up?"} This person will stay on your follow-up list.</p>}
          <div className={styles.followUpControls}>
            <label>
              Follow-up date
              <input
                ref={followUpRef}
                type="date"
                value={result.nextDate}
                min={result.actionDate}
                onChange={(e) => field("nextDate", e.target.value)}
                disabled={busy}
                required
              />
            </label>
            <div className={styles.dateShortcuts} role="group" aria-label="Follow-up date shortcuts">
              {followUpDates.map(({ label, value }) => (
                <button key={label} type="button" disabled={busy || value < result.actionDate}
                  aria-pressed={result.nextDate === value} title={value}
                  onClick={() => field("nextDate", value)}>{label}</button>
              ))}
              <button type="button" disabled={busy} onClick={chooseFollowUpDate}>Choose date</button>
            </div>
          </div>
          {!!followUpDates.length && <small>Tomorrow and Next week are based on {saved.today}.</small>}
        </div>
      )}
      <label>
        Notes
        <textarea
          value={result.notes}
          maxLength={4000}
          className={retryOutcome ? styles.retryNotes : undefined}
          rows={retryOutcome ? 2 : undefined}
          onChange={(e) => { setNotesEdited(true); field("notes", e.target.value); }}
          disabled={busy}
          required
        />
      </label>
      <label>
        NXT action type for this call
        <select
          name="interactionType"
          value={result.interactionType}
          disabled={busy}
          required
          onChange={e => {
            const interactionType = e.target.value;
            setResult(current => ({ ...current, interactionType, outcomeConfirmed: false }));
          }}
        >
          {INTERACTION_TYPES.map(type => <option key={type}>{type}</option>)}
        </select>
      </label>
      {simple ? <details>
        <summary>Change call date</summary>
        {actionDateField}
      </details> : retryOutcome && <details>
        <summary>More options: call date or finish outreach</summary>
        {interactionOptions}
      </details>}
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={result.outcomeConfirmed}
          onChange={(e) => field("outcomeConfirmed", e.target.checked)}
          disabled={busy}
        />
        I confirm this records what actually happened.
      </label>
      {practice ? <p>Practice only. No real NXT action will be created.</p> : <p>
        Save to NXT records this activity here and in NXT under your name. Nothing is sent to the donor.
      </p>}
      <div className={styles.tools}>
        <button
          type="button"
          className={styles.primary}
          disabled={busy || unavailable || !!error}
          onClick={() => { if (!readOnly) onSave(result, true); }}
        >
          {working ? "Saving..." : practice ? "Save practice action" : "Save to NXT"}
        </button>
        <button type="button" disabled={working} onClick={changeActivity}>Change activity</button>
        {!readOnly && <button type="button" disabled={busy} onClick={cancel}>
          Cancel
        </button>}
      </div>
      <div className={styles.draftSave}>
        <span>Not ready to send?</span>
        <button
          type="button"
          disabled={busy || unavailable || !!error}
          onClick={() => { if (!readOnly) onSave(result, false); }}
        >
          {practice ? "Save practice draft" : "Save draft (not sent to NXT)"}
        </button>
      </div>
    </form>
  )}
  </>;
}

function EventActions({ event, own, busy, run, practice = false }) {
  const status = outreachEventStatus(event);
  if (event.state === "confirmed")
    return (
      <p className={styles.positive}>{practice ? "Practice result saved. No real NXT action was created." : `${status.label}. ${status.description}`}</p>
    );
  if (!own)
    return (
      <p className={event.state === "draft" ? styles.help : styles.warning}>
        {status.label}. {status.description}{" "}
        Ask the staff member who recorded it to {event.state === "draft" ? "save it to NXT" : "check it"}.
      </p>
    );
  return event.state === "draft" ? (
    <div className={styles.tools}>
      <span>{practice ? "Practice outcome saved in this tab only." : outreachEventNotice(event)}</span>
      <button
        disabled={busy}
        onClick={() =>
          run({ operation: "submit", eventId: event.id, confirm: true })
        }
      >
        {practice ? "Save practice action" : "Save this draft to NXT"}
      </button>
    </div>
  ) : (
    <div className={styles.warning}>
      <p>
        {status.label}. Your outcome is saved in the app. {status.description}
      </p>
      <p>If this remains unconfirmed, ask Advancement Services to check it. Please do not enter it again.</p>
      <button
        disabled={busy}
        onClick={() =>
          run({
            operation: "verify",
            eventId: event.id,
          })
        }
      >
        Check NXT again
      </button>
    </div>
  );
}

function CallContext({ task, person, saved, focusRef, readOnly = false, reportKey, active = true }) {
  const latest = task.events[0];
  const overlap = saved.overlaps?.find(
    (item) => item.constituent_id === task.constituentId,
  );
  return (
    <section className={styles.callContext} aria-label={readOnly ? "Call details (read-only)" : "Current call details"}>
      <span className={styles.eyebrow}>
        {outreachCallLabel(task, saved.today)}
      </span>
      <h3 ref={focusRef} tabIndex={-1}>
        {person?.name || task.name}
      </h3>
      <p className={styles.help}>
        Due {task.dueDate}
      </p>
      <PersonGuidance guidance={task.guidance} />
      {!!person?.restrictions.length && (
        <p className={styles.warning}>
          Review contact restrictions: {person.restrictions.join(" / ")}
        </p>
      )}
      <OutreachContactDetails key={task.id} person={person} readOnly={readOnly} />
      <OutreachDonorBriefing reportKey={reportKey} task={task} person={person} saved={saved} active={active} />
      {overlap && (
        <p className={styles.warning}>
          Open outreach in {overlap.count} other project(s) you can access.
          Coordinate before calling.
        </p>
      )}
      <a
        href={buildBlackbaudConstituentProfileUrl(task.constituentId)}
        target="_blank"
        rel="noreferrer"
      >
        Open NXT record
      </a>
      {latest && (
        <details>
          <summary>Latest recorded outcome</summary>
          <p>
            {latest.result.actionDate}:{" "}
            {OUTREACH_OUTCOMES[latest.result.outcome]}
          </p>
          <p>{latest.actorName}</p>
          <p className={styles.notes}>{latest.result.notes}</p>
          {latest.result.nextDate && (
            <p>Follow-up date: {latest.result.nextDate}</p>
          )}
        </details>
      )}
    </section>
  );
}

export default function ProjectOutreachPanel({
  report,
  snapshot,
  refreshing = false,
  onReviewSource,
  startCalls = false,
  onStartCallsHandled,
  callerMode = false,
  initialStatus = "open",
  managementHref,
  previewUserId = null,
  practice = null,
  assigned = null,
}) {
  const request = practice ? practice.request : requestProjectOutreach;
  const panelRef = useRef(null);
  useEffect(() => {
    if (!callerMode) return;
    const panel = panelRef.current, header = document.querySelector("[data-app-header]");
    if (!panel || !header) return;
    const update = () => panel.style.setProperty("--outreach-header-height", `${Math.ceil(header.getBoundingClientRect().height)}px`);
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(header);
    window.addEventListener("resize", update);
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); panel.style.removeProperty("--outreach-header-height"); };
  }, [callerMode]);
  const [stored, setSaved] = useState(null),
    [listFilter, setListFilter] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const poolLinkHandled = useRef(false);
  const saved = assigned && stored && listFilter
    ? { ...stored, tasks: stored.tasks.filter(task => task.source.key === listFilter) } : stored;
  const [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false);
  const [search, setSearch] = useState(""),
    [scope, setScope] = useState(""),
    [status, setStatus] = useState(initialStatus === "nxt" ? "nxt" : callerMode ? "ready" : "open");
  const [selected, setSelected] = useState([]),
    [assignee, setAssignee] = useState(""),
    [dueDate, setDueDate] = useState("");
  const [confirm, setConfirm] = useState(false),
    [editing, setEditing] = useState(null),
    [page, setPage] = useState(0);
  const [callMode, setCallMode] = useState(false),
    [handledCalls, setHandledCalls] = useState([]),
    [pausedCalls, setPausedCalls] = useState([]),
    [callAttempt, setCallAttempt] = useState(null);
  const [progressFocus, setProgressFocus] = useState(null);
  const [reviewTaskId, setReviewTaskId] = useState(null);
  const [previewTaskId, setPreviewTaskId] = useState(null);
  const [inlineActivity, setInlineActivity] = useState(null);
  const [inlineOutcome, setInlineOutcome] = useState("");
  const [retainedCards, setRetainedCards] = useState([]);
  const [inlineFocus, setInlineFocus] = useState(null);
  const cardHeadings = useRef(new Map());
  const savedConfirmations = useRef(new Map());
  const focusSavedResult = useRef(false);
  const savedDay = useRef(null);
  const [guidanceEdit, setGuidanceEdit] = useState(null);
  const [guidanceFilter, setGuidanceFilter] = useState("all");
  const preparationHeading = useRef(null);
  const guidanceOpener = useRef(null);
  useEffect(() => { if (!guidanceEdit && guidanceOpener.current)
    (guidanceOpener.current.isConnected && !guidanceOpener.current.disabled ? guidanceOpener.current : preparationHeading.current)?.focus();
  }, [guidanceEdit]);
  function editGuidance(kind, task, opener, queueIds = null) {
    guidanceOpener.current = opener;
    setGuidanceEdit({kind,task,instructions:saved.settings.instructions,settingsVersion:saved.settingsVersion,
      snapshotAt:saved.snapshotAt,reportRevision:report.revision,reportKey:report.key,queueIds});
  }
  function advanceGuidance(data, edit) {
    const remaining = edit.queueIds.slice(1);
    const next = data.canManage && nextGuidanceTask(data.tasks, remaining);
    if (next) setGuidanceEdit({...edit,task:next,queueIds:remaining.slice(remaining.indexOf(next.id)),
      instructions:data.settings.instructions,settingsVersion:data.settingsVersion,snapshotAt:data.snapshotAt});
    else {
      setGuidanceEdit(null);
      setNotice("Outreach detail preparation finished for this selection. Skipped people still use project instructions. No outcomes or NXT actions were changed.");
    }
  }
  async function saveGuidance(value) {
    const edit = guidanceEdit;
    if (!edit || edit.reportKey !== report.key || edit.reportRevision !== report.revision || edit.snapshotAt !== saved.snapshotAt) return;
    const isProject = edit.kind === "project";
    const data = await run({operation:isProject ? "instructions" : "guidance",
      settingsVersion:edit.settingsVersion,snapshotAt:edit.snapshotAt,
      ...(isProject ? {instructions:value.trim()} : {taskId:edit.task.id,version:edit.task.version,guidance:normalizeGuidance(value)})});
    if (!data) return;
    const task = data.tasks.find(item => item.id === edit.task?.id);
    const verified = isProject
      ? data.settingsVersion === edit.settingsVersion + 1 && data.settings.instructions === value.trim()
      : task?.version === edit.task.version + 1 && task.guidance?.actorId === data.viewerId && sameGuidance(task.guidance,normalizeGuidance(value));
    if (!verified) {
      setNotice("");
      setError("The saved guidance could not be confirmed. Reload saved outreach before continuing; do not repeat the save.");
    } else if (edit.queueIds) advanceGuidance(data, edit);
    else setGuidanceEdit(null);
  }
  const previewHeading = useRef(null), previewOpener = useRef(null);
  function closePreview() {
    setPreviewTaskId(null);
  }
  const summaryOpener = useRef(null), reviewHeading = useRef(null);
  const previousFilters = useRef(null),
    progressHeading = useRef(null),
    progressOpener = useRef(null);
  const controller = useRef(null),
    writing = useRef(false),
    outcomeOpener = useRef(null),
    callStartRef = useRef(null),
    callLaunchRef = useRef(null),
    callFocusRef = useRef(null),
    returnCallFocus = useRef(false),
    callReturnRef = useRef(null),
    callReturnTaskId = useRef(null),
    callEntryHandled = useRef(false),
    setupRef = useRef(null);
  function openSetup(field) {
    if (!setupRef.current) return;
    setupRef.current.open = true;
    setupRef.current.querySelector(`[data-outreach-field="${field}"]`)?.focus();
  }
  function selectProgress(selection, opener) {
    if (busy || editing) return;
    if (!progressFocus)
      previousFilters.current = { scope, status, search, page, guidanceFilter };
    progressOpener.current = opener;
    setProgressFocus(selection);
    setScope("all");
    setStatus("all");
    setSearch("");
    setGuidanceFilter("all");
    setPage(0);
    setSelected([]);
    setConfirm(false);
  }
  function clearProgress(restore = false) {
    if (restore && previousFilters.current) {
      const previous = previousFilters.current;
      setScope(previous.scope);
      setStatus(previous.status);
      setSearch(previous.search);
      setPage(previous.page);
      setGuidanceFilter(previous.guidanceFilter || "all");
      progressOpener.current?.focus();
    }
    setProgressFocus(null);
    previousFilters.current = null;
    setSelected([]);
    setConfirm(false);
  }
  useEffect(() => {
    if (progressFocus && !callMode) progressHeading.current?.focus();
  }, [progressFocus, callMode]);
  useEffect(() => {
    if (reviewTaskId && !loading && !saving && !refreshing && !error) reviewHeading.current?.focus();
  }, [reviewTaskId, loading, saving, refreshing, error]);
  useEffect(() => {
    if (previewTaskId && !loading && !refreshing && !error) previewHeading.current?.focus();
    else if (!previewTaskId) previewOpener.current?.focus();
  }, [previewTaskId, loading, refreshing, error]);
  useEffect(() => {
    if (callMode && !callerMode) callFocusRef.current?.focus();
    else if (returnCallFocus.current) {
      (callReturnRef.current?.isConnected ? callReturnRef.current : callStartRef.current?.disabled
        ? callLaunchRef.current
        : callStartRef.current
      )?.focus();
      returnCallFocus.current = false;
    } else if (!editing) outcomeOpener.current?.focus();
  }, [editing, callMode, callAttempt]);
  const endpoint = practice ? "practice:outreach" : previewUserId
    ? `/api/project-outreach/${encodeURIComponent(report.key)}/preview?workspaceId=${encodeURIComponent(previewUserId)}`
    : `/api/reports/lists/${encodeURIComponent(report.key)}/outreach`;
  async function load(signal, changedKey = null) {
    const data = assigned ? await loadAssignedCalls(assigned, signal, stored, changedKey)
      : await request(endpoint, { signal });
    if (
      (!assigned && (data.revision !== report.revision ||
      data.snapshotAt !== (snapshot?.generatedAt || null))) ||
      !Array.isArray(data.tasks) ||
      !Array.isArray(data.callers) ||
      (previewUserId && (data.workspace?.id !== previewUserId || data.workspace?.readOnly !== true ||
        data.canRecord !== false || data.canManage !== false || data.canManageAccounts !== false))
    )
      throw new Error(
        "The saved query changed. Reload the project to continue; your recorded outcomes are kept.",
      );
    if (!signal.aborted) {
      if (savedDay.current && savedDay.current !== data.today) {
        setHandledCalls([]); setPausedCalls([]);
        if (!editing && !callAttempt) setRetainedCards([]);
      }
      savedDay.current = data.today;
      if (assigned && !poolLinkHandled.current) {
        poolLinkHandled.current = true;
        const poolId = new URLSearchParams(window.location.search).get("pool");
        if (poolId) {
          const match = data.tasks.find(task => task.poolId === poolId);
          if (match) {
            setListFilter(match.source.key);
            setStatus("all");
            setInlineFocus(match.id);
          } else setNotice("That call is not in your current assignments.");
        }
      }
      setSaved(data);
      setError("");
      setSelected([]);
      setConfirm(false);
    }
    return data;
  }
  useEffect(() => {
    const current = new AbortController();
    controller.current = current;
    setPreviewTaskId(null);
    setLoading(true);
    setSaving(false);
    load(current.signal)
      .catch((e) => {
        if (!current.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!current.signal.aborted) setLoading(false);
      });
    return () => current.abort();
  }, [endpoint, report.revision, snapshot?.generatedAt]);
  async function reload() {
    if (writing.current) return;
    setLoading(true);
    try {
      await load(controller.current.signal);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  async function run(body, afterSave, throwFailure = false) {
    if (previewUserId || writing.current || loading || refreshing || error) return;
    if (callerMode && status === "nxt" && ["submit", "verify"].includes(body.operation)) {
      const task = saved.tasks.find(item => item.events.some(event => event.id === body.eventId));
      if (task) setRetainedCards([task.id]);
    }
    writing.current = true;
    setSaving(true);
    setNotice("Saving...");
    const signal = controller.current.signal;
    let acknowledged = false;
    try {
      const target = assigned ? assignedTask(saved, body) : null;
      const result = assigned ? await postAssignedCall(saved, target, body, signal) : await request(endpoint, {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, revision: report.revision }),
      });
      if (signal.aborted) return;
      acknowledged = true;
      if (afterSave) await afterSave(result, signal);
      const data = await load(signal, target?.source.key);
      if (!signal.aborted) {
        if (
          result.state === "confirmed" &&
          !data.tasks.some((task) =>
            task.events.some(
              (event) =>
                event.id === (body.eventId || body.result?.eventId) &&
                event.state === "confirmed",
            ),
          )
        )
          throw new Error(
            "NXT confirmation is not present in saved status. Reload saved outreach before continuing; do not submit a replacement.",
          );
        if (["addPerson", "removePerson", "restorePerson"].includes(body.operation)) {
          const task = data.tasks.find(item => item.id === (body.taskId || result.id));
          const verified = body.operation === "addPerson"
            ? task?.constituentId === body.constituentId && task.assigneeId === body.assigneeId && task.dueDate === body.dueDate && task.manuallyAdded && !task.removed
            : task?.version === body.version + 1 && (body.operation === "removePerson" ? task.removed?.reason === body.reason.trim() : !task.removed);
          if (!verified) throw new Error("This assignment change is not yet confirmed in saved outreach. Reload saved status before trying again.");
          setSelected([]); setConfirm(false);
        }
        const eventOperation = ["record", "submit", "verify", "linkExisting"].includes(body.operation);
        const savedEvent = body.operation === "record"
          ? recordedCallOutcome(data, body)
          : eventOperation && data.tasks.flatMap(task => task.events).find(event => event.id === body.eventId);
        if (callerMode && status === "nxt" && savedEvent) {
          const task = data.tasks.find(item => item.events.some(event => event.id === savedEvent.id));
          if (task) setInlineFocus(task.id);
        }
        setNotice(practice ? "Practice result saved for this session only. Nothing was sent to NXT." : eventOperation
          ? savedEvent
            ? outreachEventNotice(savedEvent, callerMode ? undefined : result.message)
            : "Saved outcome not yet verified. Reload saved outreach before continuing; do not record a replacement."
          : result.message || "Changes saved. Portfolio ownership is unchanged.");
        return data;
      }
    } catch (e) {
      if (!signal.aborted) {
        if (
          body.operation === "record" &&
          !acknowledged &&
          [400, 403, 409, 413, 422].includes(e.status)
        )
          setCallAttempt(null);
        setNotice("");
        setError(e.message);
      }
      if (throwFailure) throw e;
    } finally {
      writing.current = false;
      if (!signal.aborted) setSaving(false);
    }
  }
  async function readExisting(body, operation) {
    if (previewUserId || writing.current || loading || refreshing || error) throw new Error("Reload saved outreach before checking an action.");
    writing.current = true;
    setSaving(true);
    try {
      if (assigned) return await postAssignedCall(saved, assignedTask(saved, body), { ...body, operation }, controller.current.signal);
      return await request(endpoint, { signal: controller.current.signal, method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, operation, revision: report.revision }) });
    } finally { writing.current = false; if (!controller.current.signal.aborted) setSaving(false); }
  }
  const checkExisting = body => readExisting(body, "checkExisting");
  const recentActions = body => readExisting(body, "recentActions");
  function continueExisting(attempt, data = saved) {
    if (!verifiedExistingLink(data, attempt)) return;
    if (callMode) advanceCall(data, attempt.taskId);
    else setEditing(null);
  }
  async function linkExisting(body) {
    const data = await run({ ...body, operation: "linkExisting" }, null, true);
    if (!verifiedExistingLink(data, body)) {
      const message = "The saved action link could not be confirmed. Reload saved outreach before continuing; do not record a replacement outcome.";
      setError(message); setNotice(""); throw new Error(message);
    }
    continueExisting(body, data);
  }
  async function record(result, send) {
    if (writing.current || loading || refreshing || error) return;
    const attempt = { result, send };
    if (callMode) setCallAttempt(attempt);
    let data = await run(
      {
        operation: "record",
        result,
        settingsVersion: saved.settingsVersion,
        snapshotAt: saved.snapshotAt,
      },
      async (value, signal) => {
        if (value.id !== result.eventId)
          throw new Error(
            "The save returned incomplete status. Reload saved outreach before continuing; do not record a replacement.",
          );
        setEditing(null);
        if (send) {
          let synced;
          try {
            synced = assigned ? await postAssignedCall(saved, assignedTask(saved, { result }),
              { operation: "submit", eventId: value.id, confirm: true }, signal) : await request(endpoint, {
              signal,
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                operation: "submit",
                eventId: value.id,
                confirm: true,
                revision: report.revision,
              }),
            });
          } catch {
            // Read the saved event before deciding whether a lost response means failure.
            if (!callerMode) throw new Error("Your notes are saved here. The NXT save is not yet confirmed. Please do not enter it again.");
            return;
          }
          if (synced.state !== "confirmed" && !callerMode)
            throw new Error(
              synced.message ||
                "Outcome saved; NXT is not yet confirmed. Reload saved outreach to check.",
            );
          value.state = synced.state;
        }
      },
    );
    const event = recordedCallOutcome(data, attempt);
    // One read-only NXT check after this explicit save, never another create request.
    if (callerMode && !practice && send && data?.canRecord && event?.state === "review" && event.actionId) {
      const checked = await run({ operation: "verify", eventId: event.id });
      if (checked) data = checked;
    }
    if (callMode && data) {
      if (canAdvanceCall(data, attempt)) advanceCall(data, result.taskId);
      else if (!callerMode) {
        setNotice("");
        setError(
          "The saved outcome is not confirmed in the reloaded status. Reload saved outreach before continuing; do not record a replacement.",
        );
      }
    }
  }
  async function changeDisposition(task, reason, reopen = false) {
    const data = await run({
      operation: reopen ? "reopen" : "closeWithoutAction",
      taskId: task.id, version: task.version,
      ...(!reopen ? { reason: reason.trim() } : {}),
      settingsVersion: saved.settingsVersion, snapshotAt: saved.snapshotAt,
    });
    if (!data) return;
    const current = data.tasks.find(item => item.id === task.id);
    const verified = current?.version === task.version + 1 && current.assigneeId === saved.viewerId &&
      (reopen ? !noActionNeeded(current) && current.stage !== "complete"
        : noActionNeeded(current) && current.stage === "complete" &&
          current.noActionNeeded.reason === reason.trim() && current.noActionNeeded.actorId === saved.viewerId);
    if (!verified) {
      setNotice("");
      setError("The assignment's saved status changed. Reload saved outreach before continuing; do not repeat the change.");
      return;
    }
    if (reopen) {
      setHandledCalls(current => current.filter(id => id !== task.id));
      setStatus(callerMode ? "ready" : "open");
      setPage(0);
    } else if (callMode) advanceCall(data, task.id);
    else setEditing(null);
  }
  function advanceCall(data, taskId) {
    const handled = [...new Set([...handledCalls, taskId])];
    setHandledCalls(handled);
    setCallAttempt(null);
    if (callerMode) {
      setCallMode(false);
      setEditing(null);
      focusSavedResult.current = true;
      setInlineFocus(taskId);
      return;
    }
    const next = outreachResumeQueue(data, [...handled, ...pausedCalls])[0];
    setEditing(next?.id || null);
  }
  function stopCalls() {
    returnCallFocus.current = true;
    if (callAttempt) {
      const remember = canAdvanceCall(saved, callAttempt)
        ? setHandledCalls
        : setPausedCalls;
      remember((current) => [
        ...new Set([...current, callAttempt.result.taskId]),
      ]);
    }
    setCallMode(false);
    setCallAttempt(null);
    setEditing(null);
  }
  function beginCalls(task, opener = null, activity = null, outcome = "") {
    if (callerMode) {
      if (!opener) {
        focusCard(task);
        return;
      }
      focusSavedResult.current = false;
      setInlineFocus(null);
      setInlineActivity(activity);
      setInlineOutcome(outcome);
      setRetainedCards([task.id]);
    }
    callReturnRef.current = opener;
    callReturnTaskId.current = opener ? task.id : null;
    setReviewTaskId(null);
    setCallAttempt(null);
    setCallMode(true);
    setEditing(task.id);
    setConfirm(false);
    setSelected([]);
    setNotice("");
  }
  function focusCard(task) {
    focusSavedResult.current = false;
    if (callerMode) {
      setStatus("ready");
      setSearch("");
      setRetainedCards([]);
    } else if (!visible.some(person => person.task?.id === task.id)) {
      setStatus("all");
      setSearch("");
    }
    setInlineFocus(task.id);
  }
  async function resumeCalls() {
    if (writing.current || blocked || editing) return;
    const signal = controller.current.signal;
    setLoading(true);
    try {
      const data = await load(signal);
      if (signal.aborted) return;
      if (!assigned && (!data.settings || validateOutreachSettings(data.settings, snapshot?.headers) || identity.error))
        throw new Error("Review the project's saved setup before resuming calls. Your outcomes are kept.");
      const exclusions = data.today === saved?.today ? [...handledCalls, ...pausedCalls] : [];
      const scoped = assigned && listFilter ? { ...data, tasks: data.tasks.filter(t => t.source.key === listFilter) } : data;
      const next = (callerMode ? outreachCallerViews(scoped, exclusions).ready
        : outreachResumeQueue(data, exclusions))[0];
      if (next) beginCalls(next);
      else setNotice("No calls are ready for you right now. Saved outcomes and future follow-ups remain in the list; nothing was changed.");
    } catch (e) {
      if (!signal.aborted) setError(e.message);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }
  const identity = assigned ? {} : projectIdentity(snapshot, report.dataConfiguration);
  const settingsError =
    !assigned && saved?.settings &&
    validateOutreachSettings(saved.settings, snapshot?.headers);
  const busy = loading || saving || refreshing;
  const blocked = busy || !!error;
  const tasks = saved?.tasks || [];
  const pledgeContexts = outreachPledgeContext(snapshot, report.dataConfiguration, saved?.settings, saved?.today);
  const briefings = outreachBriefings(snapshot, report.dataConfiguration, saved?.today);
  const people = outreachPeople(
    snapshot,
    report.dataConfiguration,
    saved?.settings,
    saved?.manualPeople,
  ).map((person) => ({ ...person, pledgeContext: pledgeContexts.get(person.constituentId), briefing: briefings.get(person.constituentId) }));
  const peopleById = new Map(people.map((p) => [p.constituentId, p]));
  const tasksById = new Map(tasks.map((t) => [t.constituentId, t]));
  const rows = assigned ? tasks.map(task => ({ ...task.person, task })) : [
    ...people.map((p) => ({ ...p, task: tasksById.get(p.constituentId) })),
    ...tasks
      .filter((t) => !peopleById.has(t.constituentId))
      .map((t) => ({
        constituentId: t.constituentId,
        name: t.name,
        phones: [],
        restrictions: [],
        task: t,
      })),
  ];
  const canManage = !!saved?.canManage && !callerMode;
  const effectiveScope = callerMode ? "mine" : scope || (saved?.canManage ? "all" : "mine");
  const callerLists = outreachCallerViews(saved, [...handledCalls, ...pausedCalls]);
  const callerList = callerLists[status] || [];
  const callerIds = new Set(callerList.map(task => task.id));
  const matchingRows = rows.filter((p) => {
    const t = p.task;
    return (
      ((callerMode && (callerIds.has(t?.id) || retainedCards.includes(t?.id) || t?.id === editing || t?.id === callAttempt?.result.taskId)) ||
        (status === "removed" ? canManage && !!t?.removed : !t?.removed)) &&
      (!canManage ||
        matchesOutreachProgress(p, progressFocus, saved.today)) &&
      (!search ||
        `${p.name} ${p.constituentId} ${t?.assigneeName || ""}`
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (effectiveScope === "all" || (callerMode && t?.id === editing) ||
        t?.assigneeId === saved?.viewerId ||
        t?.events.some(
          (e) => e.actorId === saved?.viewerId && e.state !== "confirmed",
        )) &&
      (callerMode ? (callerIds.has(t?.id) || retainedCards.includes(t?.id) || t?.id === editing || t?.id === callAttempt?.result.taskId) : (status === "all" || status === "removed" ||
        (status === "unassigned" && !t) ||
        (status === "open" &&
          (t?.stage !== "complete" ||
            t.events.some((e) => e.state !== "confirmed"))) ||
        status === outreachTaskStatus(t) ||
        (status === "attention" &&
          t &&
          (!t.inCurrentQuery ||
            !t.assigneeAvailable ||
            t.events.some((e) => e.state !== "confirmed")))))
    );
  });
  const visible = matchingRows.filter(person => !canManage || matchesGuidanceFilter(person.task, guidanceFilter));
  if (callerMode) {
    const order = new Map([...new Set([...retainedCards, ...callerList.map(task => task.id)])].map((id, index) => [id, index]));
    visible.sort((a, b) => (order.get(a.task?.id) ?? -1) - (order.get(b.task?.id) ?? -1));
  }
  const preparationTasks = visible.map(person => person.task).filter(canPrepareGuidance);
  const counts = outreachCounts(
    effectiveScope === "all"
      ? tasks
      : tasks.filter((t) => t.assigneeId === saved?.viewerId),
  );
  const selectable = (p) =>
    canManage &&
    !!saved.settings &&
    !settingsError &&
    !identity.error &&
    !p.task?.removed &&
    peopleById.has(p.constituentId) &&
    !p.task?.events.some((e) => ["processing", "review"].includes(e.state));
  const pages = Math.max(1, Math.ceil(visible.length / 25)),
    currentPage = Math.min(page, pages - 1);
  const editingTask = tasks.find((t) => t.id === editing);
  const callSummary = outreachCallSummary(saved);
  const reviewTask = tasks.find(task => task.id === reviewTaskId);
  const previewTask = previewUserId && tasks.find(task => task.id === previewTaskId);
  const callQueue = callerMode ? (saved?.canRecord ? callerLists.ready : []) : outreachResumeQueue(saved, [...handledCalls, ...pausedCalls]);
  const callEvent = recordedCallOutcome(saved, callAttempt);
  const canContinueCall = canAdvanceCall(saved, callAttempt);
  const activeCallTask =
    editingTask || tasks.find((t) => t.id === callAttempt?.result.taskId);
  const callUnavailable =
    !!activeCallTask &&
    (!saved?.canRecord ||
      activeCallTask.assigneeId !== saved.viewerId ||
      !activeCallTask.assigneeAvailable ||
      !activeCallTask.inCurrentQuery ||
      !!activeCallTask.removed ||
      !!settingsError ||
      !!identity.error ||
      activeCallTask.events.some((e) =>
        ["processing", "review"].includes(e.state),
      ));
  const inlineLocked = callerMode && !!(editing || callAttempt || previewTaskId);
  function changeCallerView(view) {
    if (blocked || inlineLocked) return;
    setStatus(view); setRetainedCards([]); setSearch(""); setPage(0);
    setSelected([]); setConfirm(false);
  }
  useEffect(() => {
    if (callerMode && previewTaskId && !loading && !tasks.some(task => task.id === previewTaskId && !task.removed)) {
      setPreviewTaskId(null);
      setNotice("This assignment is no longer available in the saved preview.");
    }
  }, [callerMode, previewTaskId, loading, tasks]);
  useEffect(() => {
    if (!callerMode || !inlineFocus) return;
    const index = visible.findIndex(person => person.task?.id === inlineFocus);
    if (index < 0) { setInlineFocus(null); return; }
    const targetPage = Math.floor(index / 25);
    if (currentPage !== targetPage) { setPage(targetPage); return; }
    const heading = (focusSavedResult.current && savedConfirmations.current.get(inlineFocus)) || cardHeadings.current.get(inlineFocus);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: focusSavedResult.current ? "start" : "nearest" });
    if (focusSavedResult.current && typeof requestAnimationFrame === "function") {
      // Let the form collapse and the sticky bar resize before positioning the receipt.
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (heading?.isConnected && document.activeElement === heading) heading.scrollIntoView?.({ block: "start" });
          setInlineFocus(null);
          focusSavedResult.current = false;
        });
      });
      return () => cancelAnimationFrame(frame);
    }
    setInlineFocus(null);
    focusSavedResult.current = false;
  }, [callerMode, inlineFocus, visible, currentPage]);
  useEffect(() => {
    if (
      !startCalls ||
      callEntryHandled.current ||
      blocked ||
      !saved ||
      saved.revision !== report.revision ||
      saved.snapshotAt !== (snapshot?.generatedAt || null)
    )
      return;
    // Consume navigation once, never on each reload or after cancelling a call.
    callEntryHandled.current = true;
    onStartCallsHandled?.();
    if (editing || callMode) return;
    if (!saved.canRecord) {
      setNotice(
        "Your account can view this project, but cannot record calls. No assignment or action was changed.",
      );
    } else if (!saved.settings || settingsError || identity.error) {
      setNotice(
        "This project's saved setup needs attention before calls can open. Review the details below; your assignments and outcomes are kept.",
      );
    } else {
      const next = callQueue[0];
      if (next) beginCalls(next);
      else
        setNotice(
          "No calls are ready for you right now. Future follow-ups, completed outreach and actions awaiting verification stay in the project. Nothing was marked complete.",
        );
    }
  }, [startCalls, blocked, saved, report.revision, snapshot?.generatedAt, settingsError, identity.error, editing, callMode, handledCalls, pausedCalls, onStartCallsHandled]);
  return (
    <section
      ref={panelRef}
      className={styles.panel}
      aria-label="Project outreach"
      aria-busy={busy}
    >
      <div className={styles.heading}>
        <div>
          {!callerMode && <span className={styles.eyebrow}>PROJECT OUTREACH</span>}
          <h2>{previewUserId ? "Assigned people (read-only)" : callerMode ? "My assigned people" : "Call assignments & outcomes"}</h2>
          {!callerMode && <p>
            Temporary project work, not portfolio ownership. Opening this view
            does not contact NXT.
          </p>}
        </div>
        <button disabled={busy} onClick={reload}>
          Reload saved outreach
        </button>
      </div>
      {loading && <p role="status">Loading saved outreach...</p>}
      {error && (
        <div className={styles.warning} role="alert">
          {callerMode ? callAttempt
            ? "We could not confirm this save. Please check the saved work before continuing. Do not enter the action again."
            : editing ? "We could not finish this change. Your notes are still here. Check the saved work before trying again."
              : "We could not load your outreach. Please try again. If you still need help, contact Advancement Services."
            : error}{" "}
          <button disabled={busy} onClick={reload}>
            {callerMode ? "Check saved work" : "Reload saved status"}
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {guidanceEdit && saved && !canManage && <div role="alert" className={styles.warning}>
        Editing access changed. Nothing more can be saved from this editor.
        <button type="button" disabled={saving} onClick={() => {
          if (window.confirm("Discard this unsaved guidance draft and return to outreach?")) setGuidanceEdit(null);
        }}>Close guidance editor</button>
      </div>}
      {guidanceEdit && canManage && <OutreachGuidanceEditor key={`${guidanceEdit.kind}:${guidanceEdit.task?.id || "project"}`}
        edit={guidanceEdit} busy={blocked}
        stale={guidanceEdit.reportKey !== report.key || guidanceEdit.reportRevision !== report.revision || guidanceEdit.snapshotAt !== saved.snapshotAt ||
          guidanceEdit.settingsVersion !== saved.settingsVersion || (guidanceEdit.kind === "person" &&
          saved.tasks.find(task => task.id === guidanceEdit.task.id)?.version !== guidanceEdit.task.version)}
        onSave={saveGuidance} onCancel={() => setGuidanceEdit(null)} onSkip={() => advanceGuidance(saved,guidanceEdit)} />}
      <div hidden={!!guidanceEdit}>
      {canManage && saved.settings && !identity.error && !settingsError && !callMode && !editing &&
        <AddOutreachPerson key={`${report.key}:${report.revision}:${saved.snapshotAt}:${saved.settingsVersion}`}
          endpoint={endpoint} report={report} saved={saved} busy={blocked} onSave={body => run(body)} />}
      {callerMode && saved && !saved.canRecord && !previewUserId && <p role="status">Your account has viewing access, not personal call recording access. Ask a project manager if you need outreach assignments.</p>}
      {callerMode && saved?.canManage && managementHref && !callMode && !editing && !busy && (
        <p className={styles.help}><a href={managementHref}>Manage this project's setup &amp; assignments</a> (separate from your calls)</p>
      )}
      {saved && !callerMode && (
        <div hidden={callMode}>
          <ProjectOutreachReadiness
            report={report}
            snapshot={snapshot}
            saved={saved}
            busy={blocked}
            onSetup={openSetup}
            onReviewSource={onReviewSource}
          />
        </div>
      )}
      {identity.error && (
        <p className={styles.warning}>
          {callerMode ? "This list needs attention from Advancement Services before you can record calls. Your previous work is kept." : "Map the constituent system record ID in Project settings before assigning people."}
        </p>
      )}
      {canManage && (
        <details hidden={callMode} ref={setupRef} open={!saved.settings || !!settingsError}>
          <summary>Outreach setup</summary>
          <Setup
            key={saved.settingsVersion}
            saved={saved}
            headers={snapshot?.headers || []}
            report={report}
            snapshot={snapshot}
            busy={blocked}
            onSave={(settings) =>
              run({
                operation: "settings",
                settings,
                settingsVersion: saved.settingsVersion,
              })
            }
          />
        </details>
      )}
      {saved && !saved.settings && (
        <p>
          No outreach assignments yet. An Admin or Advancement Services user
          needs to save the project deadline and contact columns.
        </p>
      )}
      {saved?.settings && (
        <>
          {!callerMode && (
            <div className={styles.brief}>
              <strong>Project deadline: {saved.settings.deadline}</strong>
              <CallerInstructions instructions={saved.settings.instructions} />
              {canManage && <button type="button" disabled={blocked || !!editing}
                onClick={event => editGuidance("project",null,event.currentTarget)}>Edit project instructions</button>}
            </div>
          )}
          {settingsError && (
            <p className={styles.warning}>
              {callerMode ? "This list needs attention from Advancement Services before you can record calls." : settingsError} Existing assignments and history are kept.
            </p>
          )}
          {callerMode && <section className={styles.callerViewSection} aria-label="Call list views">
            {!!saved.missing?.length && <p className={styles.warning} role="alert">
              We could not load: {saved.missing.join(", ")}. Reload saved outreach to try again.
            </p>}
            {assigned && (listFilter || saved.lists.filter(list => list.tasks.length).length > 1) &&
              <label>Show calls from
                <select value={listFilter} disabled={blocked || inlineLocked}
                  onChange={event => { setListFilter(event.target.value); changeCallerView("ready"); }}>
                  <option value="">All assignments</option>
                  {saved.lists.filter(list => list.tasks.length).map(list =>
                    <option key={list.key} value={list.key}>{list.title}</option>)}
                </select>
              </label>}
            <div className={styles.callerViews}>
              {["ready", "scheduled", "activity"].map(view => <button key={view} type="button"
                aria-pressed={status === view} disabled={blocked || inlineLocked}
                onClick={() => changeCallerView(view)}>
                {callerViews[view][0]} <strong>{callerLists[view].length}</strong>
              </button>)}
            </div>
            <button type="button" className={styles.allPeople} aria-pressed={status === "all"}
              disabled={blocked || inlineLocked} onClick={() => changeCallerView("all")}>All my people</button>
            {(callerLists.nxt.length > 0 || status === "nxt") && <div className={styles.savedWorkNotice}>
              <p>{callerLists.nxt.length > 0
                ? <><strong>{callerLists.nxt.length} {callerLists.nxt.length === 1 ? "person has" : "people have"} saved work to check.</strong> Review it here before recording another call.</>
                : "No saved work needs checking. Choose Ready to call to continue."}</p>
              <button type="button" aria-pressed={status === "nxt"} disabled={blocked || inlineLocked}
                onClick={() => changeCallerView("nxt")}>Review saved work</button>
            </div>}
            <h3>{callerViews[status]?.[0]}</h3>
            <p>{callerViews[status]?.[1]}</p>
          </section>}
          {saved.canRecord && (!callMode || callerMode) && (!callerMode || status === "ready") && (
            <section
              className={styles.callLaunch}
              aria-label="My next call"
              ref={callLaunchRef}
              tabIndex={-1}
            >
              <div>
                <h3>{callerMode ? "Your next call" : "Work through my calls"}</h3>
                <p>
                  {callQueue.length}{" "}
                  {callQueue.length === 1 ? "person ready" : "people ready"}.
                  {!callerMode && "Overdue follow-ups first, then due assignments, then people not yet contacted."}
                </p>
                {!callerMode && <p className={styles.help}>
                  Uses your assignments across this project, not the list
                  filters. Future follow-ups, completed outreach and uncertain
                  NXT actions stay in the list, not this call queue.
                </p>}
                {callerMode ? <p className={styles.help}>Calls saved today will not be offered again. You can find them in Scheduled follow-ups or Saved activity.</p>
                  : <p className={styles.help}>People with a saved outcome today are not repeated here. You can still record a later interaction from their individual record.</p>}
                {pausedCalls.length > 0 && (
                  <p className={styles.warning}>
                    {pausedCalls.length} paused after an unconfirmed save.
                    Review saved history in the list before recording a
                    replacement outcome.
                  </p>
                )}
              </div>
              <button
                className={styles.primary}
                disabled={
                  blocked ||
                  !!settingsError ||
                  !!identity.error ||
                  !!editing ||
                  !callQueue.length
                }
                ref={callStartRef}
                onClick={() => callSummary?.hasHistory ? resumeCalls() : beginCalls(callQueue[0])}
              >
                {callerMode ? "Go to next person" : callSummary?.hasHistory ? "Resume my calls" : "Start my next call"}
              </button>
            </section>
          )}
          {callerMode && !assigned && <details className={styles.brief} open>
            <summary>Call instructions / Due {saved.settings.deadline}</summary>
            <CallerInstructions instructions={saved.settings.instructions} inline />
          </details>}
          {previewUserId && !previewTaskId && <p className={styles.help}>
            Each card shows the donor briefing and contact information. Choose an activity to preview the caller's fields.
            Recording and NXT submission are available only to the assigned caller in their own login.
          </p>}
          {!callerMode && !editing && !callAttempt && saved.canRecord && (
            <div hidden={blocked}><OutreachCallSummary summary={callSummary} today={saved.today} busy={blocked}
              onReview={(taskId, opener) => {
                summaryOpener.current = opener;
                setReviewTaskId(taskId);
              }} /></div>
          )}
          {callerMode && saved.canRecord && status === "activity" && (
            <details className={styles.brief}>
              <summary>Today's saved activity</summary>
              <OutreachCallSummary summary={callSummary} today={saved.today} busy={blocked || inlineLocked}
                onReview={(taskId, opener) => { summaryOpener.current = opener; setReviewTaskId(taskId); }} />
            </details>
          )}
          {reviewTaskId && !editing && !callAttempt && saved.canRecord && (
            <section hidden={blocked} className={styles.callRecovery} aria-label="Review saved call outcomes">
              <h3 ref={reviewHeading} tabIndex={-1}>{reviewTask ? `Saved outcomes for ${reviewTask.name}` : "Saved outcomes unavailable"}</h3>
              <p className={styles.help}>Review existing outcomes below. No new call, action, or message is created by opening this panel.</p>
              {reviewTask?.events.filter(event => event.actorId === saved.viewerId).map(event => (
                <div key={event.id} className={styles.event}>
                  <strong>{event.result.actionDate}: {OUTREACH_OUTCOMES[event.result.outcome]}</strong>
                  {event.result.interactionType && <p>Action type: {event.result.interactionType}</p>}
                  <p className={styles.notes}>{event.result.notes}</p>
                  {event.result.nextDate && <p>Follow-up date: {event.result.nextDate}</p>}
                  <EventActions event={event} own busy={blocked} run={run} practice={!!practice} />
                </div>
              ))}
              <button onClick={() => { setReviewTaskId(null); summaryOpener.current?.focus(); }}>Back to call summary</button>
            </section>
          )}
          {!callerMode && previewUserId && previewTaskId && <section hidden={blocked} className={styles.callWorkspace} aria-label="Read-only call preview">
            <div className={styles.heading}>
              <div>
                <h3>Call workflow preview</h3>
                <p>Viewing {saved.workspace.name}'s assignment. This does not start a call, record an outcome, or submit anything to NXT.</p>
              </div>
              <button type="button" onClick={closePreview}>Back to assignments</button>
            </div>
            {previewTask ? <>
              <CallContext task={previewTask} person={peopleById.get(previewTask.constituentId)}
                saved={saved} focusRef={previewHeading} readOnly reportKey={report.key} active={!blocked} />
              {(!previewTask.inCurrentQuery || !previewTask.assigneeAvailable) && <p className={styles.warning}>
                This assignment needs review before the caller can record a new outcome. Saved history is unchanged.
              </p>}
              <OutcomeForm key={previewTask.id} task={previewTask} saved={saved} guided readOnly />
            </> : <h3 ref={previewHeading} tabIndex={-1}>This assignment is no longer available in the saved preview.</h3>}
            <button type="button" onClick={closePreview}>Back to assignments</button>
          </section>}
          {callMode && !callerMode ? (
            <section
              className={styles.callWorkspace}
              aria-label="Guided call workspace"
            >
              <div className={styles.heading}>
                <div>
                  <h3>One person at a time</h3>
                  <p className={styles.help}>
                    Save locally, or explicitly submit an NXT action. We move on
                    only after reloading and confirming the saved result.
                  </p>
                </div>
                <span>{handledCalls.length} handled this session</span>
              </div>
              {activeCallTask && (
                <CallContext
                  task={activeCallTask}
                  person={peopleById.get(activeCallTask.constituentId)}
                  saved={saved}
                  focusRef={callFocusRef}
                  reportKey={report.key}
                  active={!blocked}
                />
              )}
              {callEvent || (callAttempt && !editingTask) ? (
                <div className={styles.callRecovery}>
                  <h3>Check this saved outcome before moving on</h3>
                  {callEvent ? (
                    <>
                      <p>
                        {callEvent.result.actionDate}:{" "}
                        {OUTREACH_OUTCOMES[callEvent.result.outcome]}
                      </p>
                      {callEvent.result.interactionType && <p>Action type: {callEvent.result.interactionType}</p>}
                      <p className={styles.notes}>{callEvent.result.notes}</p>
                      <EventActions
                        event={callEvent}
                        own={
                          saved.canRecord &&
                          callEvent.actorId === saved.viewerId
                        }
                        busy={blocked}
                        run={run}
                      />
                    </>
                  ) : (
                    <p>
                      The save was acknowledged, but its current status has not
                      loaded. Reload saved status; do not record a replacement.
                    </p>
                  )}
                  <button
                    disabled={blocked || !canContinueCall}
                    onClick={() =>
                      advanceCall(saved, callAttempt.result.taskId)
                    }
                  >
                    Continue to next person
                  </button>{" "}
                  <button disabled={busy} onClick={stopCalls}>
                    {callerMode ? "Back to my assignments" : "Return to list"}
                  </button>
                </div>
              ) : editingTask ? (
                <>
                  {callUnavailable && (
                    <p className={styles.warning}>
                      This assignment or its saved status changed. New outcomes
                      are paused. Return to the list to review; no replacement
                      action will be submitted.
                    </p>
                  )}
                  <OutcomeForm
                    key={editingTask.id}
                    task={editingTask}
                    saved={saved}
                    busy={blocked}
                    unavailable={callUnavailable}
                    onSave={record}
                    onCloseWithoutAction={changeDisposition}
                    onRecentActions={recentActions} onCheckExisting={checkExisting} onLinkExisting={linkExisting} onContinueExisting={continueExisting}
                    onCancel={stopCalls}
                    guided
                  />
                </>
              ) : callQueue.length > 0 ? (
                <div role="status">
                  <h3 ref={callFocusRef} tabIndex={-1}>
                    More people are ready
                  </h3>
                  <p>Saved assignments have changed. Continue when ready.</p>
                  <button
                    disabled={blocked || !!settingsError || !!identity.error}
                    onClick={() => setEditing(callQueue[0].id)}
                  >
                    Start next available call
                  </button>{" "}
                  <button disabled={busy} onClick={stopCalls}>
                    {callerMode ? "Back to my assignments" : "Return to list"}
                  </button>
                </div>
              ) : (
                <div role="status">
                  <h3 ref={callFocusRef} tabIndex={-1}>
                    No more people ready in this session
                  </h3>
                  <p>
                    Future follow-ups and any saved NXT paperwork remain in the
                    list. Nothing was marked complete automatically.
                  </p>
                  <button onClick={stopCalls}>{callerMode ? "Back to my assignments" : "Return to list"}</button>
                </div>
              )}
            </section>
          ) : (
            <div hidden={!callerMode && !!previewUserId && !!previewTaskId}>
              {!callerMode && <ProjectOutreachProgress
                saved={saved}
                people={people}
                busy={blocked || !!editing}
                onSelect={selectProgress}
              />}
              {!callerMode && <div className={styles.metrics}>
                {[
                  ["Assigned", counts.assigned],
                  ["Attempted", counts.attempted],
                  ["Reached", counts.reached],
                  ["Follow-up", counts.followUp],
                  ["Outreach complete", counts.complete],
                  ["No action needed", counts.noActionNeeded],
                  ["NXT updates to finish", counts.pendingNxt],
                ].map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>}
              <div className={styles.tools}>
                {!callerMode && <label>
                  Queue
                  <select
                    value={effectiveScope}
                    onChange={(e) => {
                      clearProgress();
                      setScope(e.target.value);
                      setPage(0);
                      setSelected([]);
                      setConfirm(false);
                    }}
                  >
                    <option value="mine">My outreach</option>
                    <option value="all">Project overview</option>
                  </select>
                </label>}
                {!callerMode && <label>
                  Status
                  <select
                    value={status}
                    disabled={inlineLocked}
                    onChange={(e) => {
                      setRetainedCards([]);
                      clearProgress();
                      setStatus(e.target.value);
                      setPage(0);
                      setSelected([]);
                      setConfirm(false);
                    }}
                  >
                    {[
                      ["open", "Open outreach"],
                      ["all", "All people"],
                      ["unassigned", "Unassigned"],
                      ["follow_up", "Follow-up needed"],
                      ["complete", "Outreach complete"],
                      ["no_action_needed", "No action needed (app only)"],
                      ["attention", "Needs attention"],
                      ...(canManage ? [["removed", "Removed (history kept)"]] : []),
                    ].map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>}
                {canManage && <label>Outreach details
                  <select value={guidanceFilter} disabled={blocked || !!editing} onChange={event => {
                    clearProgress(); setGuidanceFilter(event.target.value); setPage(0); setSelected([]); setConfirm(false);
                  }}>
                    <option value="all">All guidance</option>
                    <option value="shared">Project instructions only</option>
                    <option value="specific">Has person-specific details</option>
                  </select>
                </label>}
                <label>
                  {callerMode ? "Find one of my people" : "Find a person or caller"}
                  <input
                    type="search"
                    value={search}
                    disabled={inlineLocked}
                    onChange={(e) => {
                      setRetainedCards([]);
                      clearProgress();
                      setSearch(e.target.value);
                      setPage(0);
                      setSelected([]);
                      setConfirm(false);
                    }}
                  />
                </label>
              </div>
              {canManage && <section className={styles.brief} aria-label="Optional outreach preparation">
                <h3 ref={preparationHeading} tabIndex={-1}>Prepare person-specific details</h3>
                <p>{preparationTasks.length} available open {preparationTasks.length === 1 ? "assignment uses" : "assignments use"} project instructions only in this filtered view, across all pages.</p>
                <p className={styles.help}>Extra details are optional, not a missing requirement. Callers can continue using the project instructions. This prepares guidance only; it does not record outreach or submit NXT actions.</p>
                <button disabled={blocked || !!editing || !!identity.error || !!settingsError || !preparationTasks.length}
                  onClick={event => editGuidance("person",preparationTasks[0],event.currentTarget,preparationTasks.map(task => task.id))}>
                  Prepare details one person at a time
                </button>
              </section>}
              {canManage && progressFocus && (
                <section
                  className={styles.progressFocus}
                  aria-label="Focused outreach list"
                >
                  <h3 ref={progressHeading} tabIndex={-1}>
                    {progressFocus.label}
                  </h3>
                  <p>
                    {visible.length} matching {visible.length === 1 ? "person" : "people"}. This uses saved outreach,
                    not a live NXT check.
                  </p>
                  <button
                    disabled={busy || !!editing}
                    onClick={() => clearProgress(true)}
                  >
                    Back to previous view
                  </button>
                </section>
              )}
              {canManage && (
                <div className={styles.assignment}>
                  <div className={styles.tools}>
                    <button
                      disabled={blocked}
                      onClick={() => {
                        setSelected(
                          visible
                            .filter(selectable)
                            .slice(0, 100)
                            .map((p) => p.constituentId),
                        );
                        setConfirm(false);
                      }}
                    >
                      Select up to 100 matching people
                    </button>
                    <button
                      disabled={blocked || !selected.length}
                      onClick={() => {
                        setSelected([]);
                        setConfirm(false);
                      }}
                    >
                      Clear selection
                    </button>
                    <span>{selected.length} selected</span>
                    <label>
                      Assign caller
                      <select
                        value={assignee}
                        disabled={blocked}
                        onChange={(e) => {
                          setAssignee(e.target.value);
                          setConfirm(false);
                        }}
                      >
                        <option value="">Choose a project member</option>
                        {saved.callers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Assignment due date
                      <input
                        type="date"
                        value={dueDate || saved.settings.deadline}
                        disabled={blocked}
                        onChange={(e) => {
                          setDueDate(e.target.value);
                          setConfirm(false);
                        }}
                      />
                    </label>
                    <button
                      className={styles.primary}
                      disabled={
                        blocked ||
                        !selected.length ||
                        !assignee ||
                        !!settingsError
                      }
                      onClick={() => setConfirm(true)}
                    >
                      Review assignments
                    </button>
                  </div>
                  {confirm && (
                    <div className={styles.confirm}>
                      <p>
                        Assign {selected.length} people to{" "}
                        <strong>
                          {
                            saved.callers.find((u) => String(u.id) === assignee)
                              ?.name
                          }
                        </strong>
                        , due {dueDate || saved.settings.deadline}?{" "}
                        {selected.filter((id) => tasksById.has(id)).length}{" "}
                        existing assignments will be updated. Previous outcomes
                        remain saved. No NXT portfolios or custom fields will
                        change.
                      </p>
                      <button
                        className={styles.primary}
                        disabled={blocked || !selected.length}
                        onClick={() =>
                          run({
                            operation: "assign",
                            people: selected.map((id) => ({
                              constituentId: id,
                              version: tasksById.get(id)?.version || 0,
                            })),
                            assigneeId: Number(assignee),
                            dueDate: dueDate || saved.settings.deadline,
                            settingsVersion: saved.settingsVersion,
                            snapshotAt: saved.snapshotAt,
                          })
                        }
                      >
                        Confirm assignments
                      </button>{" "}
                      <button
                        disabled={blocked}
                        onClick={() => setConfirm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
              {editingTask && !callerMode && (
                <div>
                <PersonGuidance guidance={editingTask.guidance} />
                <OutcomeForm
                  key={editingTask.id}
                  task={editingTask}
                  saved={saved}
                  busy={blocked}
                  onSave={record}
                  onCloseWithoutAction={changeDisposition}
                  onRecentActions={recentActions} onCheckExisting={checkExisting} onLinkExisting={linkExisting} onContinueExisting={continueExisting}
                  unavailable={callUnavailable}
                  onCancel={() => setEditing(null)}
                />
                </div>
              )}
              <p className={styles.help}>
                {visible.length} {visible.length === 1 ? "person" : "people"} shown.
                {!previewUserId && saved.canRecord && (!callerMode || ["ready", "all"].includes(status)) &&
                  " Select a phone number to call, then record what happened."}
              </p>
              {inlineLocked && <p className={styles.help}>Finish or cancel the open activity before switching people or changing the list.</p>}
              <div className={styles.list} hidden={!!previewUserId && !!error}>
                {visible
                  .slice(currentPage * 25, (currentPage + 1) * 25)
                  .map((person, index) => {
                    const task = person.task,
                      overlap = task?.overlap || (saved.overlaps || []).find(
                        (o) => o.constituent_id === person.constituentId,
                      );
                    const inlineOpen = callerMode && task && (task.id === editing || task.id === callAttempt?.result.taskId);
                    const inlinePreview = callerMode && task && task.id === previewTaskId;
                    const ownTask = task?.assigneeId === saved.viewerId;
                    const cardSaved = assigned ? { ...saved, ...task.source } : saved;
                    const inlineUnavailable = blocked || !task?.inCurrentQuery || !task?.assigneeAvailable ||
                      (task?.poolId && (task.stage === "complete" || task.events.some(event => event.state !== "confirmed"))) ||
                      !!task?.removed || !!settingsError || !!identity.error;
                    const inlineRecovery = inlineOpen && !!callAttempt;
                    const historyEvents = task?.events.filter(event => !inlineRecovery || event.id !== callEvent?.id) || [];
                    const position = currentPage * 25 + index + 1;
                    return (
                      <article
                        key={assigned ? task.id : person.constituentId}
                        className={`${styles.person} ${callerMode ? styles.callerPerson : ""} ${inlineOpen || inlinePreview ? styles.activePerson : ""}`}
                        aria-label={person.name}
                      >
                        <div className={styles.heading}>
                          <div className={styles.identity}>
                            {canManage && (
                              <input
                                type="checkbox"
                                aria-label={`Select ${person.name}`}
                                disabled={
                                  blocked ||
                                  !selectable(person) ||
                                  (!selected.includes(person.constituentId) &&
                                    selected.length >= 100)
                                }
                                checked={selected.includes(
                                  person.constituentId,
                                )}
                                onChange={(e) => {
                                  setSelected((current) =>
                                    e.target.checked
                                      ? [...current, person.constituentId]
                                      : current.filter(
                                          (id) => id !== person.constituentId,
                                        ),
                                  );
                                  setConfirm(false);
                                }}
                              />
                            )}
                            <div>
                              {callerMode && <p className={styles.personNumber}>Person {position} of {visible.length}</p>}
                              {assigned && <strong>{task.source.title}</strong>}
                              {task?.alsoAssigned && <p className={styles.warning}>Also on another call list. Check the other assignment before calling.</p>}
                              <h3 tabIndex={callerMode ? -1 : undefined}
                                ref={node => { if (task) { if (node) cardHeadings.current.set(task.id, node); else cardHeadings.current.delete(task.id); } }}>{person.name}</h3>
                              {!callerMode && <small>System ID {person.constituentId}</small>}
                              {callerMode && task && (!task.poolId || task.stage === "follow_up") && <small>{task.stage === "follow_up" ? "Call again " : "Due "}<time dateTime={validActionDate(task.dueDate) ? task.dueDate : undefined}>
                                {validActionDate(task.dueDate) ? briefingDate(task.dueDate) : "date not available"}
                              </time>{task.dueDate < saved.today && task.stage !== "complete" ? " / Overdue" : ""}</small>}
                              {!callerMode && task?.manuallyAdded && <p className={styles.help}>Added in app; kept when the query refreshes.</p>}
                            </div>
                          </div>
                          <span className={callerMode ? styles.cardStage : undefined}>
                            {task?.removed ? "Removed" : task?.qualificationOnly ? "Qualification recorded" : task ? stageLabel[outreachTaskStatus(task)] : "Unassigned"}
                          </span>
                        </div>
                        <div className={callerMode ? styles.cardPreparation : undefined} data-outreach-preparation={callerMode || undefined}>
                          <div>
                            <PersonGuidance guidance={task?.guidance} compact={!callerMode}
                              title={callerMode ? "Why you're calling" : undefined} />
                            {assigned && !task.poolId && <details className={styles.brief} open={!hasOutreachGuidance(task.guidance)}>
                              <summary>Call instructions</summary>
                              <CallerInstructions instructions={task.source.settings.instructions} inline />
                            </details>}
                            {callerMode && !assigned && !hasOutreachGuidance(task?.guidance) && <section className={styles.personGuidance}>
                              <h4>Why you're calling</h4>
                              <p>Follow the project instructions above and review this person's donor briefing.</p>
                            </section>}
                          </div>
                          <div>
                            {callerMode && <h4 className={styles.contactHeading}>Contact details</h4>}
                            {callerMode
                              ? <OutreachContactDetails person={person} practice={!!practice} reviewing={status === "nxt"} readOnly={!!practice || !!previewUserId || inlineUnavailable || !ownTask || !saved.canRecord || noActionNeeded(task)} />
                              : <OutreachPhoneSummary person={person} canCall={!previewUserId && !blocked && !noActionNeeded(task) && saved.canRecord && ownTask && task.inCurrentQuery && task.assigneeAvailable} />}
                            {person.restrictions.length > 0 && (
                              <p className={styles.warning}>
                                Review contact restrictions:{" "}
                                {person.restrictions.join(" / ")}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className={callerMode ? styles.cardWorkspace : undefined} data-outreach-workspace={callerMode || undefined}>
                        {callerMode && task && (status !== "nxt" || inlineOpen || inlinePreview) && (inlineOpen || inlinePreview || previewUserId || (ownTask && saved.canRecord && !noActionNeeded(task))) &&
                          <OutreachActivityBar label={`${inlineOpen || inlinePreview ? "Current" : "Choose"} outreach activity for ${task.name}`}>
                            <strong className={styles.stickyPersonName}>{practice ? "Practice: " : ""}{position} of {visible.length}: {task.name}</strong>
                            {(inlineOpen || inlinePreview) ? <button type="button" onClick={event => {
                              const editor = event.currentTarget.closest("article").querySelector("[data-outreach-editor]");
                              editor?.scrollIntoView({ block: "start" }); editor?.focus({ preventScroll: true });
                            }}>Go to {inlineRecovery ? "save status" : "my notes"}</button> : handledCalls.includes(task.id) ? <div className={`${styles.tools} ${styles.savedActivityTools}`}>
                              <button type="button" onClick={() => { focusSavedResult.current = true; setInlineFocus(task.id); }}>View saved result</button>
                              <button type="button" disabled={inlineUnavailable || inlineLocked || noActionNeeded(task)}
                                ref={node => { if (node && callReturnTaskId.current === task.id && inlineActivity === "record" && !inlineOutcome) callReturnRef.current = node; }}
                                onClick={event => beginCalls(task, event.currentTarget, "record")}>Record another call</button>
                            </div> : <>
                              <div className={styles.quickOutcomes} role="group" aria-label={`What happened with ${task.name}?`}>
                                <h4>What happened?</h4>
                                {callOutcomes.map(([outcome, label]) => <button key={outcome} type="button"
                                  data-task={task.id}
                                  ref={node => {
                                    if (node && callReturnTaskId.current === task.id && inlineOutcome === outcome) callReturnRef.current = node;
                                    if (node && previewOpener.current?.dataset.task === String(task.id) && inlineOutcome === outcome) previewOpener.current = node;
                                  }}
                                  disabled={inlineUnavailable || inlineLocked}
                                  onClick={event => {
                                    if (previewUserId) { previewOpener.current = event.currentTarget; setInlineActivity("record"); setInlineOutcome(outcome); setPreviewTaskId(task.id); }
                                    else beginCalls(task, event.currentTarget, "record", outcome);
                                  }}>{label}</button>)}
                              </div>
                              <div className={styles.tools}>
                              {[["record", "Other outcome"], ["existing", "Already recorded in NXT"], ["no_action", "No action needed"]].map(([key, label]) =>
                                <button key={key} type="button"
                                  ref={node => {
                                    if (node && callReturnTaskId.current === task.id && inlineActivity === key && !inlineOutcome) callReturnRef.current = node;
                                    if (node && previewOpener.current?.dataset.task === String(task.id) && inlineActivity === key && !inlineOutcome) previewOpener.current = node;
                                  }} data-task={task.id}
                                  disabled={inlineUnavailable || inlineLocked ||
                                    (key !== "record" && (task.stage === "complete" || task.events.some(event => event.state !== "confirmed")))}
                                  onClick={event => {
                                    if (previewUserId) { previewOpener.current = event.currentTarget; setInlineActivity(key); setInlineOutcome(""); setPreviewTaskId(task.id); }
                                    else beginCalls(task, event.currentTarget, key);
                                  }}>{label}</button>)}
                            </div></>}
                            {previewUserId && <small>Read-only preview</small>}
                            {practice && <small>No live calls or NXT writes</small>}
                          </OutreachActivityBar>}
                        <div className={callerMode ? styles.cardBriefing : undefined} data-outreach-briefing={callerMode || undefined}>
                        {callerMode && task
                          ? <OutreachCardBriefing reportKey={task.source?.key || report.key} task={task} person={person} saved={cardSaved} practice={practice}
                              active={ownTask && !task.removed && !loading && !refreshing && !error} />
                          : <OutreachBriefing context={person.briefing} pledgeContext={person.pledgeContext} updatedAt={saved.snapshotAt} today={saved.today} compact />}
                        {overlap && !task?.alsoAssigned && (
                          <p className={styles.help}>
                            Also has open outreach in {overlap.count} other
                            project(s) you can access. Coordinate before
                            calling.
                          </p>
                        )}
                        {task && !callerMode && (
                          <p>
                            {task.assigneeName}{" "}
                            <span aria-hidden="true">/</span> Due {task.dueDate}
                            {task.dueDate < saved.today &&
                            task.stage !== "complete"
                              ? " / Overdue"
                              : ""}
                          </p>
                        )}
                        {task?.holdReason && <p className={styles.warning}>{task.holdReason}</p>}
                        {task && !task.holdReason && !task.removed && !task.inCurrentQuery && (
                          <p className={styles.warning}>
                            {callerMode ? "This person is no longer available for this call list. Please contact Advancement Services. Your previous work is kept."
                              : "No longer in the latest saved query, or identity mapping needs review. New outcomes are paused; existing history is kept."}
                          </p>
                        )}
                        {task && !task.holdReason && !task.assigneeAvailable && (
                          <p className={styles.warning}>
                            Caller is inactive or no longer has project access.
                            A manager should review this assignment.
                          </p>
                        )}
                        <div className={styles.tools}>
                          {canManage && task && <RemoveOutreachPerson key={`${task.id}:${task.version}:${saved.settingsVersion}`}
                            task={task} saved={saved} busy={blocked || !!editing} onSave={body => run(body)} />}
                          {canManage && task && <button type="button" disabled={blocked || !!editing || !task.inCurrentQuery || !!identity.error}
                            onClick={event => editGuidance("person",task,event.currentTarget)}>
                            {hasOutreachGuidance(task.guidance) ? "Edit outreach details" : "Add outreach details"}
                          </button>}
                          {!practice && person.constituentId && <a
                            href={buildBlackbaudConstituentProfileUrl(
                              person.constituentId,
                            )}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open NXT record
                          </a>}
                          {!callerMode && previewUserId && task && <button type="button" disabled={blocked}
                            onClick={event => {
                              previewOpener.current = event.currentTarget;
                              setPreviewTaskId(task.id);
                            }}>
                            Preview call details
                          </button>}
                          {!callerMode && task?.assigneeId === saved.viewerId &&
                            saved.canRecord && !noActionNeeded(task) && (
                              <button
                                ref={node => { if (node && callReturnTaskId.current === task.id) callReturnRef.current = node; }}
                                disabled={
                                  blocked ||
                                  !task.inCurrentQuery ||
                                  !!settingsError ||
                                  !!editing
                                }
                                onClick={(event) => {
                                  outcomeOpener.current = event.currentTarget;
                                  if (callerMode) beginCalls(task, event.currentTarget);
                                  else setEditing(task.id);
                                }}
                              >
                                {callerMode ? "Open call details" : "Record outcome"}
                              </button>
                            )}
                        </div>
                        </div>
                        <div className={callerMode ? styles.cardWork : undefined} data-outreach-work={callerMode || undefined}>
                        {callerMode && task && <>
                          <h4 className={styles.workHeading}>{status === "nxt" ? "Review saved work" : "Record your call"}</h4>
                          {!inlineRecovery && !handledCalls.includes(task.id) && <OutreachSaveStatus task={task} practice={!!practice} />}
                        </>}
                        {noActionNeeded(task) && <section className={styles.brief} aria-label="App-only assignment status">
                          <p className={styles.notes}>{task.noActionNeeded.reason}</p>
                          <p className={styles.help}>Saved by {task.noActionNeeded.actorName || "staff"}. {savedDispositionTime(task.noActionNeeded.closedAt)}. No NXT action required for this decision.</p>
                          {!previewUserId && saved.canRecord && task.assigneeId === saved.viewerId && <button type="button"
                            disabled={blocked || !!editing || !task.inCurrentQuery || !task.assigneeAvailable || !!identity.error ||
                              task.events.some(event => event.state !== "confirmed")}
                            onClick={() => {
                              if (window.confirm(`Reopen ${task.name}'s assignment? The due date stays ${task.dueDate}. Its previous reason is kept in the audit history; nothing is sent to NXT.`))
                                changeDisposition(task, "", true);
                            }}>Reopen assignment</button>}
                        </section>}
                        {callerMode && task && <div data-outreach-editor tabIndex={-1} className={styles.inlineEditor}>
                          {inlineOpen && callUnavailable && <p className={styles.warning}>
                            This assignment or its saved status changed. New outcomes are paused; your draft and saved history are kept.
                          </p>}
                          {inlineRecovery && <section className={styles.callRecovery} aria-label="Saved outcome verification">
                            <h4>{saving ? "Saving your work..." : canContinueCall ? "Your work is saved" : "Check this save before continuing"}</h4>
                            <OutreachSaveStatus task={task} event={callEvent} attempted busy={saving} send={callAttempt.send} practice={!!practice} />
                            {callEvent ? <>
                              <p>{callEvent.result.actionDate}: {OUTREACH_OUTCOMES[callEvent.result.outcome]}</p>
                              <p className={styles.notes}>{callEvent.result.notes}</p>
                              <EventActions event={callEvent} own={saved.canRecord && callEvent.actorId === saved.viewerId} busy={blocked} run={run} practice={!!practice} />
                            </> : <p>Please check the saved work before trying again. Do not enter this action again.</p>}
                            {!callEvent && <button disabled={busy} onClick={reload}>Check saved work</button>}
                            <button disabled={blocked || !canContinueCall} onClick={() => advanceCall(saved, task.id)}>Continue</button>
                          </section>}
                          {(inlineOpen || inlinePreview) ? <div hidden={inlineRecovery}>
                            <OutcomeForm key={`${task.id}:${previewUserId || "caller"}`} task={task} saved={cardSaved}
                              initialActivity={inlineActivity} initialOutcome={inlineOutcome} simple readOnly={!!previewUserId} busy={blocked} practice={!!practice}
                              unavailable={inlineUnavailable || (!previewUserId && callUnavailable)}
                              onSave={record} onCloseWithoutAction={changeDisposition}
                              onRecentActions={recentActions} onCheckExisting={checkExisting} onLinkExisting={linkExisting} onContinueExisting={continueExisting}
                              onCancel={stopCalls} />
                            {inlinePreview && <button type="button" onClick={closePreview}>Close activity preview</button>}
                          </div> : null}
                          {!previewUserId && task.events.some(event => event.state !== "confirmed") && <p className={styles.help}>Review the saved NXT updates below before linking an action or choosing no action needed.</p>}
                          {handledCalls.includes(task.id) && !inlineOpen && <section className={styles.savedCard} aria-label="Saved assignment confirmation" tabIndex={-1}
                            ref={node => { if (node) savedConfirmations.current.set(task.id, node); else savedConfirmations.current.delete(task.id); }}>
                            <OutreachSaveStatus task={task} practice={!!practice} />
                            {callQueue.length > 0 && <button type="button" disabled={blocked || inlineLocked} onClick={() => focusCard(callQueue[0])}>Go to next person</button>}
                          </section>}
                        </div>}
                        {callerMode && task && <OutreachRecentHistory task={task} today={saved.today} practice={!!practice} showHistory={historyEvents.length > 0} />}
                        {assigned && task.poolId && <PoolQualification task={task} readOnly={!!previewUserId || !saved.canRecord || !ownTask}
                          blocked={blocked || inlineLocked || !task.assigneeAvailable} onSaved={reload} />}
                        {historyEvents.length > 0 && (
                          <details data-outreach-history className={styles.fullOutreachHistory} open={callerMode && status === "nxt" ? true : undefined}>
                            <summary>
                              {callerMode && <>Previous activity <span aria-hidden="true"> / </span></>}
                              <span>{historyEvents.length} recorded outcome(s)</span>
                            </summary>
                            {historyEvents.map((event) => (
                              <div key={event.id} className={styles.event}>
                                <strong>
                                  {event.result.actionDate}:{" "}
                                  {OUTREACH_OUTCOMES[event.result.outcome]}
                                </strong>
                                <p>{event.actorName}</p>
                                {event.result.interactionType && <p>Action type: {event.result.interactionType}</p>}
                                <p className={styles.notes}>
                                  {event.result.notes}
                                </p>
                                {event.result.nextDate && (
                                  <p>Follow-up date: {event.result.nextDate}</p>
                                )}
                                <EventActions
                                  practice={!!practice}
                                  event={event}
                                  own={
                                    saved.canRecord &&
                                    event.actorId === saved.viewerId
                                  }
                                  busy={blocked || inlineLocked}
                                  run={run}
                                />
                              </div>
                            ))}
                          </details>
                        )}
                        </div>
                        </div>
                      </article>
                    );
                  })}
              </div>
              {!visible.length && (
                <p>
                    {callerMode ? search ? "No people match your search in this view. Try All my people."
                      : status === "ready" ? "No calls are ready right now. Check Scheduled follow-ups or Saved activity."
                        : status === "scheduled" ? "No follow-ups are scheduled for a later day."
                          : status === "activity" ? "No saved activity in this view yet."
                            : status === "nxt" ? "No saved work needs checking."
                              : "No assignments are available. Ask a project manager if you need a call list."
                      : "No people match this queue. Try All people, or ask a project manager to assign outreach to you."}
                </p>
              )}
              {pages > 1 && (
                <nav className={styles.tools} aria-label="Outreach pages">
                  <button
                    disabled={inlineLocked || currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous
                  </button>
                  <span>
                    Page {currentPage + 1} of {pages}
                  </span>
                  <button
                    disabled={inlineLocked || currentPage + 1 === pages}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next
                  </button>
                </nav>
              )}
            </div>
          )}
        </>
      )}
      {callerMode && saved && !previewUserId && !callMode && !editing && <p className={styles.help}>
        Need help? Contact Advancement Services. If a save is not confirmed, please do not enter the action again.
      </p>}
      </div>
    </section>
  );
}
