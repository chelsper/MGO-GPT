import { useEffect, useId, useState } from "react";
import { GUIDANCE_FIELDS, guidanceText, hasOutreachGuidance, validateOutreachGuidance, INSTRUCTIONS_OUTLINE, callerInstructionsText } from "@/utils/outreachGuidance";
import styles from "./projectOutreach.module.css";

export function CallerInstructions({ instructions }) {
  return <section className={styles.brief} aria-label="Project instructions">
    <strong>Caller instructions</strong>
    <p>{callerInstructionsText(instructions) || "Read the donor briefing and any notes for this person, make your call, then record what happened."}</p>
    <details>
      <summary>How to complete this assignment</summary>
      <ol className={styles.instructionSteps}>
        <li>Read the <strong>Donor briefing</strong> and the notes for this person.</li>
        <li>After the call, choose what happened: <strong>Spoke with them</strong>, <strong>No answer</strong>, or <strong>Left voicemail</strong>. Use <strong>Other outcome</strong> for another result. Add the result, your notes, and any follow-up date.</li>
        <li>Already entered it in NXT? Choose <strong>Already recorded in NXT</strong> to link it. No call needed? Choose <strong>No action needed</strong> and give a reason. This stays in the app.</li>
        <li>Choose <strong>Save to NXT</strong>, then look for <strong>Saved to NXT</strong> on this person's card. <strong>Save draft (not sent to NXT)</strong> keeps your notes here only. If the save is not confirmed, please do not enter it again.</li>
      </ol>
    </details>
  </section>;
}

export function PersonGuidance({ guidance, compact = false, title = "Outreach details for this person" }) {
  if (!hasOutreachGuidance(guidance)) return null;
  const timestamp = new Date(guidance.updatedAt);
  const content = <>
    <p className={styles.help}>Notes from your project manager to help with this call.</p>
    {GUIDANCE_FIELDS.filter(({key}) => guidance[key]?.trim()).map(({key,label}) => <div key={key}>
      <strong>{label}</strong><p className={styles.notes}>{guidance[key]}</p>
    </div>)}
    {guidance.actorName && <small>Updated by {guidance.actorName}{Number.isFinite(timestamp.getTime()) &&
      ` / ${timestamp.toLocaleString("en-US", {month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York",timeZoneName:"short"})}`}</small>}
  </>;
  return compact
    ? <details className={styles.personGuidance}><summary>Outreach details for this person{guidance.objective && `: ${guidance.objective}`}</summary>{content}</details>
    : <section className={styles.personGuidance} aria-label="Outreach details for this person"><h4>{title}</h4>{content}</section>;
}

export default function OutreachGuidanceEditor({ edit, busy, stale, onSave, onCancel, onSkip }) {
  const fieldPrefix = useId();
  const isProject = edit.kind === "project";
  const initial = isProject ? edit.instructions : guidanceText(edit.task.guidance);
  const [draft, setDraft] = useState(initial);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const error = isProject ? (draft.length > 2000 ? "Instructions must be 2,000 characters or fewer." : null) : validateOutreachGuidance(draft);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function cancel() {
    if (!dirty || window.confirm("Discard these unsaved outreach instructions? Saved guidance and outcomes will stay unchanged.")) onCancel();
  }
  return <form className={styles.form} aria-label={isProject ? "Edit project instructions" : `Outreach details for ${edit.task.name}`}
    onSubmit={event => {
      event.preventDefault();
      if (busy || stale || error || !dirty) return;
      const cleared = isProject ? !draft.trim() : !hasOutreachGuidance(draft);
      const hadContent = isProject ? !!initial.trim() : hasOutreachGuidance(initial);
      if (cleared && hadContent && !window.confirm("Clear this saved guidance? Its previous text remains in the audit history. Outcomes and NXT records will not change.")) return;
      onSave(draft);
    }}>
    <h3>{isProject ? "Project instructions for all callers" : `Outreach details: ${edit.task.name}`}</h3>
    {edit.queueIds && <p className={styles.help}>Optional preparation / {edit.queueIds.length} {edit.queueIds.length === 1 ? "person" : "people"} left in this selection. Skipping saves nothing and does not close the assignment.</p>}
    <p>{isProject ? "Explain the purpose, talking points, and follow-through for everyone on this project. Contact mapping and deadlines are not changed here."
      : `Help ${edit.task.assigneeName} prepare for this person. These details stay with this assignment if the caller changes.`}</p>
    <p className={styles.help}>Visible to staff with access to this project. Saving stays in the app only: it does not record outreach, change an assignment's status, send a notification, or copy anything to NXT.</p>
    {stale && <p role="alert" className={styles.warning}>Saved instructions or assignment details changed while this editor was open. Your draft is kept. Cancel and reopen the editor to review the latest version before saving.</p>}
    {isProject ? <>
      <label>Instructions for callers<textarea autoFocus value={draft} maxLength={2000} disabled={busy}
        onChange={event => setDraft(event.target.value)} /></label>
      <div className={styles.tools}><button type="button" disabled={busy || stale} onClick={() => {
        if (!draft.trim() || window.confirm("Replace this draft with the suggested outline? Nothing is saved until you choose Save project instructions.")) setDraft(INSTRUCTIONS_OUTLINE);
      }}>Use suggested outline</button><small>{draft.length.toLocaleString()} / 2,000 characters</small></div>
    </> : GUIDANCE_FIELDS.map((field,index) => <div key={field.key}>
      <label htmlFor={`${fieldPrefix}-${field.key}`}>{field.label}</label>
      <textarea id={`${fieldPrefix}-${field.key}`} aria-describedby={`${fieldPrefix}-${field.key}-count`}
        autoFocus={index === 0} value={draft[field.key]} maxLength={field.maxLength} disabled={busy}
        placeholder={field.placeholder} onChange={event => setDraft({...draft,[field.key]:event.target.value})} />
      <small id={`${fieldPrefix}-${field.key}-count`}>{draft[field.key].length.toLocaleString()} / {field.maxLength.toLocaleString()} characters</small>
    </div>)}
    {error && <p role="alert">{error}</p>}
    <div className={styles.tools}>
      <button className={styles.primary} disabled={busy || stale || !!error || !dirty}>{isProject ? "Save project instructions" : edit.queueIds ? "Save details & next" : "Save outreach details"}</button>
      {edit.queueIds && <button type="button" disabled={busy || stale} onClick={() => {
        if (!dirty || window.confirm("Skip this person without saving these edits? Their saved instructions and assignment will stay unchanged.")) onSkip();
      }}>Skip for now</button>}
      <button type="button" disabled={busy} onClick={cancel}>{edit.queueIds ? "Return to list" : "Cancel"}</button>
    </div>
  </form>;
}
