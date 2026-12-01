import { useRef, useState } from "react";
import { OUTREACH_OUTCOMES } from "@/utils/projectOutreach";
import { validateExistingActionRequest, verifiedExistingLink } from "@/utils/outreachExistingAction";
import styles from "./projectOutreach.module.css";

export default function OutreachExistingAction({ task, saved, busy, unavailable, guided, onCheck, onLink, onContinue, onBack, onCancel }) {
  const [actionId, setActionId] = useState("");
  const [checked, setChecked] = useState(null), [error, setError] = useState("");
  const [outcome, setOutcome] = useState(""), [stage, setStage] = useState("complete"), [nextDate, setNextDate] = useState("");
  const [confirmed, setConfirmed] = useState(false), [attempt, setAttempt] = useState(null);
  const [working, setWorking] = useState(false);
  const lock = useRef(false), eventId = useRef(crypto.randomUUID());
  const target = { taskId: task.id, version: task.version, settingsVersion: saved.settingsVersion,
    snapshotAt: saved.snapshotAt, actionId: actionId.trim() };
  const currentCheck = checked && checked.version === task.version && checked.settingsVersion === saved.settingsVersion &&
    checked.snapshotAt === saved.snapshotAt && checked.revision === saved.revision && checked.action.id === target.actionId;
  const body = { ...target, eventId: eventId.current, fingerprint: checked?.fingerprint, outcome, stage, nextDate, confirm: confirmed };
  const disabled = busy || working;
  async function check() {
    if (lock.current || disabled || unavailable) return;
    lock.current = true; setWorking(true); setError(""); setChecked(null); setConfirmed(false);
    try {
      const value = await onCheck(target);
      if (value?.action?.id !== target.actionId || value.action.constituentId !== task.constituentId ||
          !/^[a-f0-9]{64}$/.test(value.fingerprint || "")) throw new Error("The check returned incomplete action details. Nothing was linked.");
      setChecked({ ...value, ...target, revision: saved.revision });
    } catch (e) { setError(e.message); }
    finally { lock.current = false; setWorking(false); }
  }
  async function link() {
    if (lock.current || disabled || unavailable || attempt || !currentCheck || validateExistingActionRequest(body, true)) return;
    lock.current = true; setWorking(true); setError(""); setAttempt(body);
    try { await onLink(body); }
    catch (e) {
      if ([400, 403, 409, 413, 422].includes(e.status)) { setAttempt(null); setChecked(null); setConfirmed(false); }
      setError(e.message);
    } finally { lock.current = false; setWorking(false); }
  }
  if (attempt) return <section className={styles.brief} aria-label="Existing action link status">
    <h3>Check the saved link</h3>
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
    <p>Link a completed interaction credited to you for {task.name}. Check its system record ID, review the details, then confirm it belongs to this project. This never creates or edits an NXT action.</p>
    <label>NXT action system record ID
      <input autoFocus value={actionId} inputMode="numeric" maxLength={19} disabled={disabled}
        onChange={event => { setActionId(event.target.value); setChecked(null); setConfirmed(false); }} />
      <small>Use the action's ID, not the constituent's ID. Open the completed action in NXT to find it.</small>
    </label>
    <button type="button" disabled={disabled || unavailable || !!validateExistingActionRequest(target)} onClick={check}>
      {working ? "Checking..." : "Check existing action"}
    </button>
    {error && <p role="alert">{error}</p>}
    {currentCheck && <section className={styles.brief} aria-label="Verified action details">
      <h4>{checked.action.summary || "Completed NXT action"}</h4>
      <p>{checked.action.actionDate} / {checked.action.category} / {checked.action.type}</p>
      <p>Completed: {checked.action.completedDate}. Constituent and your fundraiser credit verified.</p>
      <p className={styles.notes}>{checked.action.description || "No additional NXT notes."}</p>
      <p className={styles.help}>These are the existing NXT details, not a new interaction. We check them again before saving the link.</p>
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
      <button type="button" disabled={disabled} onClick={onBack}>Back to interaction</button>
      <button type="button" disabled={disabled} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
