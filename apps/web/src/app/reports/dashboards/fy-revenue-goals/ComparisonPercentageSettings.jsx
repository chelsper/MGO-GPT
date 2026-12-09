import { useEffect, useRef, useState } from "react";
import { COMPARISON_PERCENTAGE_FIELDS, comparisonPercentageDraft, comparisonPercentageExplanation, parseComparisonPercentages, percentageLabel } from "@/utils/comparisonPercentages";
import RevenueChangePreview from "./RevenueChangePreview";
import styles from "./revenue.module.css";

export default function ComparisonPercentageSettings({ config, canEdit, managementMode, onChange, onBlocked }) {
  const [draft, setDraft] = useState(null), [revision, setRevision] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const active = useRef(null), working = useRef(false);
  useEffect(() => { onBlocked?.(busy || Boolean(draft)); }, [busy, draft, onBlocked]);
  useEffect(() => () => active.current?.abort(), []);
  if (!config) return null;
  const allowed = canEdit && managementMode, stale = draft && revision !== config.manual?.revision;
  let invalid = "";
  if (draft) try { parseComparisonPercentages(draft); } catch (caught) { invalid = caught.message; }
  const update = values => setDraft(previous => ({ ...previous, ...values, confirmed: false }));
  async function save(event) {
    event.preventDefault();
    if (working.current || !allowed || stale || error || invalid || !draft?.confirmed || !draft.reason.trim()) return;
    const controller = new AbortController(); active.current = controller; working.current = true; setBusy(true);
    try {
      const response = await fetch("/api/reports/fy-revenue-goals/comparison-percentages", { method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "save", revision, input: draft }) });
      const result = await response.json();
      if (!response.ok || !result.goal?.manual || !result.goal?.comparisonPercentages?.rates)
        throw new Error(result.error || "The save could not be confirmed.");
      onChange(result.goal); setDraft(null); setNotice("Projection percentages saved. Both goal scenarios and exports now use these settings. NXT is unchanged.");
    } catch (caught) {
      if (caught.name !== "AbortError") setError(`${caught.message} Cancel this edit and reload saved totals before trying again; the save may already have completed.`);
    } finally { working.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  return <section id="comparison-percentages-heading" className={styles.cashPanel} aria-label="Projection percentages">
    <h2>Projection percentages</h2>
    <p>Choose a cautious and a high-end estimate for future giving based on last year. Expected stays at 100%.</p>
    <p className={styles.help}><strong>Saved percentages: </strong>{comparisonPercentageExplanation(config)}</p>
    <p className={styles.help}>These settings do not change received cash, prior-year funds, unpaid pledge balances, savings entries, or amounts entered for opportunities. Each scenario still follows the campaign funding allocation rules.</p>
    {!managementMode && canEdit && <p><a href="#revenue-manage">Manage Entries</a> to change these percentages.</p>}
    {notice && <p role="status">{notice}</p>}
    {allowed && !draft && <button onClick={() => { setError(""); setNotice(""); setRevision(config.manual?.revision ?? null);
      setDraft({ ...comparisonPercentageDraft(config), reason: "", confirmed: false }); }}>Edit projection percentages</button>}
    {draft && allowed && <form onSubmit={save}>
      <fieldset disabled={busy || Boolean(error) || Boolean(stale)}><legend>Edit historical projection percentages</legend>
        <p>Example: 80% of a $100,000 Expected estimate is $80,000; 120% is $120,000.</p>
        <div className={styles.formGrid}>{COMPARISON_PERCENTAGE_FIELDS.map(([field, , key, label]) => <label key={field}>{label}
          <input name={field} required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" aria-describedby="percentage-ranges" value={draft[field]}
            onChange={event => update({ [field]: event.target.value })} />
          <small>{key === "conservativeBps" ? "0-100% of Expected" : "100-1,000% of Expected"}</small>
        </label>)}</div>
        <p id="percentage-ranges" className={styles.help}>Use up to two decimal places. Defaults are 80% Conservative and 100% High-end. Refund or credit estimates keep their sign; a larger percentage makes a negative estimate more negative.</p>
        <button type="button" onClick={() => update(comparisonPercentageDraft())}>Use default percentages</button>
        <label>Reason for percentage change<textarea required maxLength={500} value={draft.reason} onChange={event => update({ reason: event.target.value })} /></label>
        <RevenueChangePreview change={{ kind: "percentages", revision, draft }} unavailable={error || (stale ? "Saved details changed. Cancel and reload before reviewing the preview." : "")} />
        <label className={styles.check}><input type="checkbox" checked={draft.confirmed} onChange={event => setDraft({ ...draft, confirmed: event.target.checked })} />I reviewed the effects on both goals and confirm these percentages.</label>
        {invalid && <p role="status">{invalid}</p>}
        <button className={styles.primary} disabled={!draft.confirmed || !draft.reason.trim() || Boolean(invalid)}>{busy ? "Saving..." : "Save projection percentages"}</button>
      </fieldset>
      {(error || stale) && <p role="alert">{error || "Saved goals or entries changed. Cancel and reload saved totals before editing again."}</p>}
      <button type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
    </form>}
    {!!config.comparisonPercentages?.history?.length && <details><summary>Percentage change history</summary><ul>
      {config.comparisonPercentages.history.map((event, index) => <li key={index}>
        {event.by} / {new Date(event.at).toLocaleString()} / {event.reason}
        <ul>{["tax", "cash"].map(kind => <li key={kind}>{kind === "tax" ? "Gift tax" : "Budget-relieving cash"}: Conservative {percentageLabel(event.before.rates[kind].conservativeBps)} to {percentageLabel(event.after.rates[kind].conservativeBps)}; High-end {percentageLabel(event.before.rates[kind].highEndBps)} to {percentageLabel(event.after.rates[kind].highEndBps)}.</li>)}</ul>
      </li>)}
    </ul></details>}
  </section>;
}
