import { useEffect, useRef, useState } from "react";
import { OUTREACH_OUTCOMES } from "@/utils/projectOutreach";
import { validateExistingActionRequest, verifiedExistingLink } from "@/utils/outreachExistingAction";
import { OUTREACH_EVENT_STATUSES } from "@/utils/outreachStatus";
import styles from "./projectOutreach.module.css";

export default function OutreachExistingAction({ task, saved, busy, unavailable, guided, readOnly = false, active = true, onRecent, onCheck, onLink, onContinue, onDirtyChange, onBack, onCancel }) {
  const [actionId, setActionId] = useState("");
  const [checked, setChecked] = useState(null), [error, setError] = useState("");
  const [outcome, setOutcome] = useState(""), [stage, setStage] = useState("complete"), [nextDate, setNextDate] = useState("");
  const [confirmed, setConfirmed] = useState(false), [attempt, setAttempt] = useState(null);
  const [working, setWorking] = useState(""), [recent, setRecent] = useState(null);
  const lock = useRef(false), eventId = useRef(crypto.randomUUID()), detailsHeading = useRef(null);
  const recentButton = useRef(null);
  const scope = { taskId: task.id, version: task.version, settingsVersion: saved.settingsVersion, snapshotAt: saved.snapshotAt };
  const contextKey = JSON.stringify([scope, task.constituentId, saved.revision, saved.viewerId]);
  const target = { ...scope, actionId: actionId.trim() };
  const currentCheck = checked?.contextKey === contextKey && checked.action.id === target.actionId;
  const currentRecent = recent?.contextKey === contextKey ? recent : null;
  const body = { ...target, eventId: eventId.current, fingerprint: checked?.fingerprint, outcome, stage, nextDate, confirm: confirmed };
  const disabled = busy || !!working || readOnly || !active;
  const dirty = !readOnly && !!(actionId || outcome || nextDate || confirmed || attempt || stage !== "complete");
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!active || readOnly || attempt) return;
    if (currentCheck) detailsHeading.current?.focus();
    else recentButton.current?.focus();
  }, [checked, currentCheck, active, readOnly, attempt]);
  async function loadRecent() {
    if (lock.current || disabled || unavailable) return;
    lock.current = true; setWorking("recent"); setError(""); setRecent(null); setChecked(null); setConfirmed(false);
    try {
      const value = await onRecent(scope);
      if (value?.constituentId !== task.constituentId || value.limit !== 20 || typeof value.limited !== "boolean" ||
          !Array.isArray(value.actions) || value.actions.length > 20 ||
          value.actions.some(a => !a || typeof a.id !== "string" || validateExistingActionRequest({ ...scope, actionId: a.id }) ||
            ["actionDate", "completedDate", "summary", "category", "type", "creditedFundraiser"].some(k => typeof a[k] !== "string")) ||
          new Set(value.actions.map(a => a.id)).size !== value.actions.length)
        throw new Error("The recent-action list was incomplete. Try again or use an action system record ID. Nothing was linked.");
      setRecent({ ...value, contextKey });
    } catch (e) { setError(e.message); }
    finally { lock.current = false; setWorking(""); }
  }
  async function check(id = target.actionId) {
    if (lock.current || disabled || unavailable) return;
    lock.current = true; setWorking("check"); setActionId(id); setError(""); setChecked(null); setConfirmed(false);
    const selected = { ...scope, actionId: id };
    try {
      const value = await onCheck(selected);
      if (value?.action?.id !== id || value.action.constituentId !== task.constituentId ||
          !/^[a-f0-9]{64}$/.test(value.fingerprint || "")) throw new Error("The check returned incomplete action details. Nothing was linked.");
      setChecked({ ...value, contextKey });
    } catch (e) { setError(e.message); if (e.status === 409 || e.status === 403) setRecent(null); }
    finally { lock.current = false; setWorking(""); }
  }
  async function link() {
    if (lock.current || disabled || unavailable || attempt || !currentCheck || validateExistingActionRequest(body, true)) return;
    lock.current = true; setWorking("link"); setError(""); setAttempt(body);
    try { await onLink(body); }
    catch (e) {
      if ([400, 403, 409, 413, 422].includes(e.status)) { setAttempt(null); setChecked(null); setRecent(null); setConfirmed(false); }
      setError(e.message);
    } finally { lock.current = false; setWorking(""); }
  }
  if (attempt) return <section className={styles.brief} aria-label="Existing action link status">
    <h3>{verifiedExistingLink(saved, attempt) ? OUTREACH_EVENT_STATUSES.linked.label : "Link not yet confirmed"}</h3>
    <p>{verifiedExistingLink(saved, attempt)
      ? `NXT action ${attempt.actionId} is linked to this assignment. No new action was created.`
      : "The link may still be saving. Reload saved outreach above before continuing. Do not enter a replacement outcome or submit another NXT action."}</p>
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={disabled || !verifiedExistingLink(saved, attempt)} onClick={() => onContinue(attempt)}>
      {guided ? "Continue to next person" : "Return to assignments"}
    </button>{" "}
    <button type="button" disabled={disabled} onClick={onCancel}>Back to assignments</button>
  </section>;
  return <form className={styles.form} aria-label={`Link existing NXT action for ${task.name}`} onSubmit={event => event.preventDefault()}>
    <h3>Already recorded in NXT</h3>
    {readOnly && <p>Preview only. NXT lookups and linking are disabled; the assigned caller uses their own NXT connection.</p>}
    <p>Choose a completed interaction credited to you for {task.name}, review its details, then confirm it belongs to this project. This never creates or edits an NXT action.</p>
    {!currentCheck && <section aria-label="Find an existing action">
      <button ref={recentButton} type="button" className={styles.primary} disabled={disabled || unavailable} onClick={loadRecent}>
        {working === "recent" ? "Loading recent actions..." : currentRecent ? "Reload my recent NXT actions" : "Show my recent NXT actions"}
      </button>
      <p className={styles.help}>Shows up to 20 completed actions credited to you, newest first. Already-linked actions are left out. Nothing is linked until you confirm below.</p>
      {currentRecent && <>
        <p role="status">{currentRecent.actions.length ? `${currentRecent.actions.length} matching action${currentRecent.actions.length === 1 ? "" : "s"} available to review.`
          : "No matching completed actions were found in these results. If you recently recorded one, try again later or use its system record ID below."}</p>
        {currentRecent.limited && <p className={styles.help}>This is a limited set of results, not the full history. Use the action ID below if yours is not shown.</p>}
        <ul className={styles.contactList} aria-label="Recent completed actions">
          {currentRecent.actions.map(action => <li key={action.id} className={styles.contactRow}>
            <div className={styles.contactValue}>
              <strong>{action.summary}</strong>
              <span>{action.actionDate} / {action.category} / {action.type}</span>
              <small>Credited to: {action.creditedFundraiser}. Completed {action.completedDate}. Action {action.id}.</small>
            </div>
            <button type="button" disabled={disabled || unavailable} onClick={() => check(action.id)} aria-label={`Review action ${action.id}: ${action.summary}`}>Review this action</button>
          </li>)}
        </ul>
      </>}
    </section>}
    <details>
      <summary>Use an action system record ID instead</summary>
      <label>NXT action system record ID
        <input value={actionId} inputMode="numeric" maxLength={19} disabled={disabled}
          onChange={event => { setActionId(event.target.value); setChecked(null); setConfirmed(false); }} />
        <small>Use the action's ID, not the constituent's ID. Open the completed action in NXT to find it.</small>
      </label>
      <button type="button" disabled={disabled || unavailable || !!validateExistingActionRequest(target)} onClick={() => check()}>Check existing action</button>
    </details>
    {working && <p role="status">{working === "recent" ? "Reading NXT actions for this constituent only. No changes are being made." : "Checking the selected action in NXT. Nothing has been linked yet."}</p>}
    {error && <p role="alert">{error}</p>}
    {currentCheck && <section className={styles.brief} aria-label="Verified action details">
      <h4 ref={detailsHeading} tabIndex={-1}>{checked.action.summary || "Completed NXT action"}</h4>
      <p>{checked.action.actionDate} / {checked.action.category} / {checked.action.type}</p>
      <p>Completed: {checked.action.completedDate}. Constituent and your fundraiser credit verified.</p>
      <p className={styles.notes}>{checked.action.description || "No additional NXT notes."}</p>
      <p className={styles.help}>These are the existing NXT details, not a new interaction. We check them again before saving the link.</p>
      <button type="button" disabled={disabled} onClick={() => { setChecked(null); setConfirmed(false); }}>Choose a different action</button>
      <label>Recorded interaction outcome
        <select value={outcome} disabled={disabled} onChange={event => setOutcome(event.target.value)}>
          <option value="">Choose what happened</option>
          {Object.entries(OUTREACH_OUTCOMES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label>Assignment next step
        <select value={stage} disabled={disabled} onChange={event => { setStage(event.target.value); setNextDate(""); }}>
          <option value="complete">Outreach complete</option><option value="follow_up">Follow-up needed</option>
        </select>
      </label>
      {stage === "follow_up" && <label>Follow-up date (app only)
        <input type="date" min={checked.action.actionDate} value={nextDate} disabled={disabled} onChange={event => setNextDate(event.target.value)} />
      </label>}
      <label className={styles.check}><input type="checkbox" checked={confirmed} disabled={disabled} onChange={event => setConfirmed(event.target.checked)} />
        I reviewed the action, date and notes. This is my interaction for this project, not unrelated outreach.
      </label>
      <button type="button" className={styles.primary} disabled={disabled || unavailable || !!validateExistingActionRequest(body, true) ||
        (stage === "follow_up" && nextDate < checked.action.actionDate)} onClick={link}>
        {guided ? "Link existing action & next" : "Link existing action"}
      </button>
    </section>}
    <div className={styles.tools}>
      <button type="button" disabled={busy || !!working || !active} onClick={onBack}>Change activity</button>
      {!readOnly && <button type="button" disabled={disabled} onClick={onCancel}>Cancel</button>}
    </div>
  </form>;
}
