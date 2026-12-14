import { useEffect, useState } from "react";
import { REVENUE_GOAL_LABELS, revenueMoney } from "@/utils/fyRevenueGoals";
import styles from "./revenue.module.css";
import RevenueChangePreview from "./RevenueChangePreview";

export default function GoalSettings({ config, canEdit, onChange, onBlocked }) {
  const [draft, setDraft] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  useEffect(() => { onBlocked?.(busy || Boolean(draft)); }, [busy, draft, onBlocked]);
  if (!canEdit || !config?.manual) return null;
  async function save(event) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/reports/fy-revenue-goals/targets", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "save", revision: draft.revision, input: { unrestrictedAmount: draft.unrestrictedAmount,
          salaryAmount: draft.salaryAmount, reason: draft.reason, confirmed: draft.confirmed } }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "The goals could not be saved.");
      onChange(data.goal); setDraft(null); setNotice("Goals saved. Progress and campaign funding allocations have been recalculated. NXT is unchanged.");
    } catch (caught) { setError(caught.message); } finally { setBusy(false); }
  }
  return <section className={styles.cashPanel} aria-label="Annual goal settings"><h2>Annual goals</h2>
    <p>{REVENUE_GOAL_LABELS.unrestricted}: {revenueMoney(config.cents)}. {REVENUE_GOAL_LABELS.salary}: {revenueMoney(config.salaryGoal.cents)}.</p>
    <p className={styles.help}>Changing the campaign goal also changes how Impact Fund amounts are allocated between the two goals. Received gifts and pledges are not edited.</p>
    {!draft && <button onClick={() => { setError(""); setNotice(""); setDraft({ revision: config.manual.revision,
      unrestrictedAmount: (config.cents / 100).toFixed(2), salaryAmount: (config.salaryGoal.cents / 100).toFixed(2), reason: "", confirmed: false }); }}>Edit annual goals</button>}
    {error && <p role="alert">{error} Your entered values are retained. Reload the dashboard if the saved goals changed.</p>}
    {notice && <p role="status">{notice}</p>}
    {draft && <form onSubmit={save}><fieldset disabled={busy}><legend>Edit {config.label} goals</legend>
      <div className={styles.formGrid}>{[["unrestrictedAmount", "Annual P&L goal"], ["salaryAmount", "Annual campaign goal"]].map(([key, label]) =>
        <label key={key}>{label}<input required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={draft[key]}
          onChange={event => setDraft({ ...draft, [key]: event.target.value, confirmed: false })} /></label>)}</div>
      <label>Reason for change<input required maxLength={500} value={draft.reason} onChange={event => setDraft({ ...draft, reason: event.target.value, confirmed: false })} /></label>
      <label><input type="checkbox" checked={draft.confirmed} onChange={event => setDraft({ ...draft, confirmed: event.target.checked })} />I confirm these goals and the resulting campaign funding allocation.</label>
      <RevenueChangePreview change={{ kind: "goals", revision: draft.revision, draft }}
        unavailable={error ? "Reload the dashboard before relying on this preview; the save could not be confirmed." : null} />
      <button disabled={!draft.confirmed || !draft.reason.trim()}>{busy ? "Saving..." : "Save annual goals"}</button>
      <button type="button" onClick={() => setDraft(null)}>Cancel</button>
    </fieldset></form>}
    {config.goalTargets && <p className={styles.help}>Last changed by {config.goalTargets.updatedBy}: {config.goalTargets.reason}</p>}
  </section>;
}
