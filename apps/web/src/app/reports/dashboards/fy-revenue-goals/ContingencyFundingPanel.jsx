import { useEffect, useRef, useState } from "react";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { CONTINGENCY_GOALS, CONTINGENCY_NOTE, contingencyDraftValues, contingencyFundingTotals } from "@/utils/contingencyFunding";
import { REVENUE_SCENARIOS, SCENARIO_LABELS } from "@/utils/revenueScenarioBreakdown";
import styles from "./revenue.module.css";

const API = "/api/reports/fy-revenue-goals/contingency";
const blank = () => ({ key: null, label: "", goal: "", amount: "", conservativeAmount: "", highEndAmount: "", conditions: "", reason: "", confirmed: false });
const editable = item => ({ ...blank(), key: item.key, label: item.label, goal: item.goal, conditions: item.conditions,
  amount: (item.cents / 100).toFixed(2), conservativeAmount: item.conservativeCents == null ? "" : (item.conservativeCents / 100).toFixed(2),
  highEndAmount: item.highEndCents == null ? "" : (item.highEndCents / 100).toFixed(2) });

export default function ContingencyFundingPanel({ contingency, loadError, canManage, managementMode = true, onChange, onRefreshBlockedChange }) {
  const [draft, setDraft] = useState(null), [operation, setOperation] = useState("save"), [revision, setRevision] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [needsReload, setNeedsReload] = useState(false), [accessLost, setAccessLost] = useState(false), [writeAllowed, setWriteAllowed] = useState(true);
  const pending = useRef(false), active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => { onRefreshBlockedChange?.(busy || Boolean(draft)); }, [busy, draft, onRefreshBlockedChange]);
  const available = contingency && !accessLost;
  const entries = available ? contingency.entries : [];
  const activeEntries = entries.filter(item => !item.archived), archived = entries.filter(item => item.archived);
  const canEdit = canManage && writeAllowed && managementMode && available && contingency.activeFiscalYear;
  function begin(item, mode = "save") {
    setDraft(item ? editable(item) : blank()); setOperation(mode); setRevision(contingency.revision); setError(""); setNotice("");
  }
  const update = (key, value) => setDraft(previous => ({ ...previous, [key]: value, ...(key !== "confirmed" ? { confirmed: false } : {}) }));
  let preview = null, validation = "";
  if (draft && available) {
    try {
      if (needsReload || contingency.revision !== revision) throw new Error("Reload saved entries and review your draft before saving.");
      const before = entries.find(item => item.key === draft.key);
      if (draft.key && !before) throw new Error("This entry is no longer available. Reload saved entries.");
      const after = operation === "save" ? { ...contingencyDraftValues(draft), key: draft.key || "draft", archived: false }
        : { ...before, archived: operation === "archive" };
      preview = contingencyFundingTotals([...entries.filter(item => item.key !== draft.key), after]);
    } catch (caught) { validation = caught.message; }
  }
  async function submit(reload = false) {
    if (pending.current || (!reload && (!canEdit || needsReload || !preview || !draft?.reason.trim() || (operation !== "archive" && !draft.confirmed)))) return;
    pending.current = true; setBusy(true); setError(""); setNotice("");
    const controller = new AbortController(); active.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 30000);
    try {
      const response = await fetch(API, { cache: "no-store", signal: controller.signal,
        ...(!reload ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation, revision, input: draft }) } : {}) });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw Object.assign(new Error(result.error || "Contingency funding could not be saved."), { status: response.status });
      if (!result.contingency?.period || !Array.isArray(result.contingency.entries) || !result.contingency.totals || typeof result.canManage !== "boolean")
        throw new Error("The save could not be confirmed. Reload saved entries before trying again.");
      contingencyFundingTotals(result.contingency.entries);
      onChange(result.contingency); setNeedsReload(false); setAccessLost(false); setWriteAllowed(result.canManage);
      if (reload && result.canManage) {
        setRevision(result.contingency.revision); setDraft(previous => previous && { ...previous, confirmed: false });
        setNotice("Saved entries reloaded. Your draft is kept; check whether your change is already saved before continuing.");
      } else { setDraft(null); setNotice(reload ? "Saved entries reloaded." : "Contingency funding saved. Main totals and NXT are unchanged."); }
    } catch (caught) {
      if (!controller.signal.aborted || timedOut) {
        setError(timedOut ? "Confirmation is taking too long. Reload saved entries to check whether your change was saved." : caught.message); setNeedsReload(true);
        if ([401, 403].includes(caught.status)) { setAccessLost(true); setDraft(null); onChange(null); }
      }
    } finally { clearTimeout(timeout); pending.current = false; if (!controller.signal.aborted || timedOut) setBusy(false); }
  }
  const table = (items, label) => <div className={styles.cashTableScroll} role="region" aria-label={label} tabIndex={0}>
    <table className={`${styles.cashTable} ${styles.editableTable}`}><thead><tr>
      <th scope="col">Funding source</th><th scope="col">Goal</th>{REVENUE_SCENARIOS.map(key => <th scope="col" key={key}>{SCENARIO_LABELS[key]}</th>)}
      <th scope="col">When it could be used</th>{canEdit && <th scope="col">Actions</th>}
    </tr></thead><tbody>{items.map(item => <tr key={item.key}><th scope="row">{item.label}</th><td>{CONTINGENCY_GOALS[item.goal]}</td>
      <td>{revenueMoney(item.conservativeCents ?? item.cents)}</td><td>{revenueMoney(item.cents)}</td><td>{revenueMoney(item.highEndCents ?? item.cents)}</td>
      <td>{item.conditions}</td>{canEdit && <td><div className={styles.cashActions}>
        {!item.archived && <button disabled={busy || Boolean(draft) || needsReload} aria-label={`Edit contingency: ${item.label}`} onClick={() => begin(item)}>Edit</button>}
        <button disabled={busy || Boolean(draft) || needsReload} aria-label={`${item.archived ? "Restore" : "Archive"} contingency: ${item.label}`} onClick={() => begin(item, item.archived ? "restore" : "archive")}>{item.archived ? "Restore" : "Archive"}</button>
      </div></td>}</tr>)}</tbody></table></div>;
  return <section className={styles.cashPanel} id="contingency-funding" aria-labelledby="contingency-heading">
    <header className={styles.cashHeader}><div><p className={styles.eyebrow}>FALLBACK FUNDING{available && ` / ${contingency.period.label}`}</p>
      <h2 id="contingency-heading">Contingency Funding</h2><p className={styles.help}>{CONTINGENCY_NOTE}</p>
    </div>{canEdit && <button className={styles.primary} disabled={busy || Boolean(draft) || needsReload} onClick={() => begin(null)}>Add contingency funding</button>}</header>
    <p className={styles.help}>Use the optional With contingency funding view in the Overview to compare both goals. Each entry supports only its selected goal; campaign contingency does not automatically release Impact Fund cash to revenue.</p>
    {(error || loadError || !available || (draft && contingency.revision !== revision)) && <div className={styles.error} role="alert">{error || loadError || (available ? "Saved contingency funding changed while your form was open. Reload and review your draft." : "Contingency funding is unavailable, not zero. The main totals are unaffected.")}
      <button disabled={busy} onClick={() => submit(true)}>Reload saved contingency</button></div>}
    {notice && <p role="status">{notice}</p>}
    {available && <>
      {!contingency.activeFiscalYear && <p>These are saved {contingency.period.label} entries. Update the fiscal-year configuration before making changes.</p>}
      {canEdit && draft && <form className={`${styles.setup} ${styles.contingencyForm}`} aria-label="Contingency funding entry" onSubmit={event => { event.preventDefault(); submit(); }}><fieldset disabled={busy}>
        <legend>{operation === "save" ? draft.key ? `Edit ${draft.label}` : "Add contingency funding" : `${operation === "archive" ? "Archive" : "Restore"} ${draft.label}`}</legend>
        {operation === "save" ? <>
          <div className={styles.formGrid}><label>Funding description<input required maxLength={150} value={draft.label} onChange={event => update("label", event.target.value)} /></label>
            <label>Goal to support<select required value={draft.goal} onChange={event => update("goal", event.target.value)}><option value="" disabled>Choose a goal</option>{Object.entries(CONTINGENCY_GOALS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></div>
          <div className={styles.formGrid}>{[["amount", "Expected amount ($)"], ["conservativeAmount", "Conservative amount ($, optional)"], ["highEndAmount", "High-end amount ($, optional)"]].map(([key, label]) => <label key={key}>{label}<input required={key === "amount"} inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={draft[key]} onChange={event => update(key, event.target.value)} /></label>)}</div>
          <p className={styles.help}>Blank optional amounts use Expected. These are alternatives, not three separate sources of funding.</p>
          <label>When could these funds be used?<textarea required maxLength={500} value={draft.conditions} onChange={event => update("conditions", event.target.value)} /></label>
        </> : <p>The entry will be {operation === "archive" ? "removed from" : "returned to"} the contingency comparison only. Main totals are unchanged. Its history is kept.</p>}
        <label>Reason for this change (required)<input required maxLength={500} value={draft.reason} onChange={event => update("reason", event.target.value)} /></label>
        {preview ? <div className={styles.contingencyPreview} role="region" aria-label="Contingency before-save comparison">
          <p>Fallback funding before and after this change. Main totals stay unchanged.</p>
          {Object.entries(CONTINGENCY_GOALS).map(([goal, label]) => <article key={goal}><h4>{label}</h4><dl>
            {REVENUE_SCENARIOS.map(scenario => <div key={scenario}><dt>{SCENARIO_LABELS[scenario]}</dt><dd>
              <span><small>Saved</small>{revenueMoney(contingency.totals[goal][scenario])}</span><strong><small>After saving</small>{revenueMoney(preview[goal][scenario])}</strong>
            </dd></div>)}
          </dl></article>)}
        </div> : <p role="status">{validation}</p>}
        {operation !== "archive" && <label className={styles.check}><input type="checkbox" checked={draft.confirmed} onChange={event => update("confirmed", event.target.checked)} />I have reviewed eligibility for this goal. These fallback funds are not already included in prior-year funds, gifts, pledges, opportunities, savings, or another contingency entry.</label>}
        <div className={styles.cashActions}><button className={styles.primary} disabled={!preview || needsReload || !draft.reason.trim() || (operation !== "archive" && !draft.confirmed)}>{operation === "save" ? "Save contingency funding" : operation === "archive" ? "Archive contingency funding" : "Restore contingency funding"}</button>
          <button type="button" onClick={() => setDraft(null)}>Cancel</button></div>
      </fieldset></form>}
      {activeEntries.length ? table(activeEntries, "Active contingency funding") : <p>No contingency funding entered yet.</p>}
      {archived.length > 0 && <details className={styles.details}><summary>Archived contingency funding ({archived.length})</summary>{table(archived, "Archived contingency funding")}</details>}
      <details className={styles.details}><summary>Contingency change history ({contingency.historyCount})</summary>
        {contingency.history.length ? <><p>Most recent 25 changes. The full history is retained.</p><ol>{contingency.history.map((event, index) => <li key={`${event.at}:${index}`}>
          <strong>{event.after.label}</strong>: {event.operation} / {event.by} / {new Date(event.at).toLocaleString()}<br />
          {event.before ? `${CONTINGENCY_GOALS[event.before.goal]} / ${revenueMoney(event.before.cents)}` : "New entry"} to {event.after.archived ? "Archived" : `${CONTINGENCY_GOALS[event.after.goal]} / ${revenueMoney(event.after.cents)}`}. {event.reason}
        </li>)}</ol></> : <p>No changes yet.</p>}
      </details>
    </>}
  </section>;
}
