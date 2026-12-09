import { useEffect, useId, useRef, useState } from "react";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { installmentDateLabel } from "@/utils/fyBudgetPledges";
import { applyForecastOverlaps, editForecastOverlap, overlapBucketKey, overlapOpportunityBasis } from "@/utils/revenueForecastOverlaps";
import RevenueChangePreview from "./RevenueChangePreview";
import styles from "./revenue.module.css";

export default function ForecastOverlapPanel({ config, comparison, opportunityForecast, canEdit, managementMode, onChange, onBlocked }) {
  const [draft, setDraft] = useState(null), [operation, setOperation] = useState("save"), [revision, setRevision] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const active = useRef(null), working = useRef(false);
  const reasonHelpId = useId(), saveHelpId = useId();
  useEffect(() => { onBlocked?.(busy || Boolean(draft)); }, [busy, draft, onBlocked]);
  useEffect(() => () => active.current?.abort(), []);
  if (!config) return null;
  const overlap = applyForecastOverlaps(config, comparison, opportunityForecast);
  const entries = config.overlaps?.entries || [];
  const opportunities = (opportunityForecast?.entries || []).filter(row => row.include !== false && !row.issue && row.countedCents > 0);
  const buckets = (comparison?.cash?.buckets || []).filter(row => row.cents > 0);
  const stale = draft && revision !== config.manual?.revision;
  const editingAllowed = canEdit && managementMode;
  let draftError = "";
  if (draft) try {
    const after = editForecastOverlap(entries, operation, draft, comparison, opportunityForecast);
    const next = draft.key ? entries.map(row => row.key === draft.key ? after : row) : [...entries, after];
    const checked = applyForecastOverlaps({ ...config, overlaps: { entries: next } }, comparison, opportunityForecast);
    if (operation === "save" && !checked.ready) draftError = checked.error;
  } catch (caught) { draftError = caught.revenueSafe ? caught.message : "Review this overlap before saving."; }
  const saveHint = !draft ? "" : busy ? "Saving your reviewed overlap..." : error ? "The save is not confirmed. Follow the recovery instructions below."
    : stale ? "Saved details changed. Cancel and reload before saving." : draftError || (!draft.reason.trim()
      ? "Add a reason for this change to enable saving."
      : !draft.confirmed ? "Check the confirmation box after your final edit to enable saving." : "Ready to save. This changes the app forecast only, not NXT.");
  function begin(row, action = "save") {
    setError(""); setNotice(""); setOperation(action); setRevision(config.manual?.revision ?? null);
    setDraft(row ? { key: row.key, nxtOpportunityId: row.nxtOpportunityId, date: row.date, fundName: row.fundName,
      bucketCents: row.bucketCents, opportunityBasis: row.opportunityBasis, amount: (row.cents / 100).toFixed(2), reason: "", confirmed: false }
      : { nxtOpportunityId: "", date: "", fundName: "", bucketCents: null, opportunityBasis: "", amount: "", reason: "", confirmed: false });
  }
  const update = values => setDraft(previous => ({ ...previous, ...values, confirmed: false }));
  async function save(event) {
    event.preventDefault();
    if (working.current || !editingAllowed || stale || error || draftError || !draft?.confirmed || !draft.reason.trim()) return;
    const controller = new AbortController(); active.current = controller; working.current = true; setBusy(true);
    try {
      const response = await fetch("/api/reports/fy-revenue-goals/forecast-overlaps", { method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation, revision, input: draft }) });
      const result = await response.json();
      if (!response.ok || !result.goal?.manual || !Array.isArray(result.goal?.overlaps?.entries))
        throw new Error(result.error || "The save could not be confirmed.");
      onChange(result.goal); setDraft(null); setNotice(operation === "archive" ? "Overlap removed. Its history is kept." : "Reviewed overlap saved. Both goal forecasts use the net estimate.");
    } catch (caught) {
      if (caught.name !== "AbortError") setError(`${caught.message} Cancel this edit and reload saved totals before trying again; the save may already have completed.`);
    } finally { working.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  return <section id="forecast-overlap-heading" className={styles.setup} aria-label="Forecast overlaps">
    <h2>Avoid counting the same expected gift twice</h2>
    <p>When an opportunity replaces giving represented in last year's estimate, subtract that portion from the historical estimate. The opportunity stays included. Nothing changes in NXT.</p>
    <div className={styles.projectionGroup}><dl>
      <div><dt>Historical cash estimate before adjustments</dt><dd>{revenueMoney(overlap.grossCents)}</dd></div>
      <div><dt>Less reviewed overlap</dt><dd>{revenueMoney(overlap.deductionCents)}</dd></div>
      <div><dt>Net historical cash estimate</dt><dd><strong>{revenueMoney(overlap.netCents)}</strong></dd></div>
    </dl></div>
    {!overlap.ready && <p role="status">{overlap.error}</p>}
    <p className={styles.help}>Review the underlying gift before choosing its date and fund; the app does not infer a match from donor names. The adjustment expires when that historical date leaves the remaining-year window. It applies before campaign funding allocation and replaces that historical portion in all scenarios, including when an opportunity's Conservative amount is zero. Gift-tax estimates and manual contributions are not adjusted here.</p>
    {notice && <p role="status">{notice}</p>}
    {overlap.rows.filter(row => !row.archived).map(row => <article className={styles.projectionGroup} key={row.key}>
      <h3>{row.label}</h3><p>{installmentDateLabel(row.date)} / {row.fundName}</p>
      <p>Reviewed overlap: {revenueMoney(row.cents)}. <strong>{row.status}</strong>{row.appliedCents === 0 && "; no deduction in the current estimate"}.</p>
      <p className={styles.help}>{row.reason}</p>
      {editingAllowed && <div className={styles.cashActions}><button disabled={busy || Boolean(draft)} onClick={() => begin(row)}>Edit overlap</button>
        <button disabled={busy || Boolean(draft)} onClick={() => begin(row, "archive")}>Remove overlap</button></div>}
    </article>)}
    {!entries.some(row => !row.archived) && <p>No reviewed overlaps saved. Possible overlaps still need staff review.</p>}
    {editingAllowed && !draft && <button onClick={() => begin(null)}>Add reviewed overlap</button>}
    {!managementMode && canEdit && <p><a href="#revenue-manage">Manage Entries</a> to add or change an overlap.</p>}
    {draft && editingAllowed && <form onSubmit={save}>
      <fieldset disabled={busy || Boolean(error) || Boolean(stale)}><legend>{operation === "archive" ? "Remove reviewed overlap" : "Reviewed overlap"}</legend>
        {operation === "save" && <div className={styles.formGrid}>
          <label>Included opportunity<select required value={draft.nxtOpportunityId} onChange={event => {
            const row = opportunities.find(item => item.nxtOpportunityId === event.target.value);
            update({ nxtOpportunityId: row?.nxtOpportunityId || "", opportunityBasis: row ? overlapOpportunityBasis(row) : "" });
          }}><option value="">Choose an opportunity</option>{opportunities.map(row => <option key={row.nxtOpportunityId} value={row.nxtOpportunityId}>{row.constituentName} / {row.title} / {revenueMoney(row.countedCents)}</option>)}</select></label>
          <label>Historical date and fund<select required value={draft.date ? overlapBucketKey(draft) : ""} onChange={event => {
            const row = buckets.find(item => overlapBucketKey(item) === event.target.value);
            update({ date: row?.date || "", fundName: row?.fundName || "", bucketCents: row?.cents ?? null });
          }}><option value="">Choose a remaining-period amount</option>{buckets.map(row => <option key={overlapBucketKey(row)} value={overlapBucketKey(row)}>{installmentDateLabel(row.date)} / {row.fundName} / {revenueMoney(row.cents)}</option>)}</select></label>
          <label>Overlap amount ($)<input required inputMode="decimal" value={draft.amount} onChange={event => update({ amount: event.target.value })} /></label>
        </div>}
        {operation === "save" && draft.key && <button type="button" onClick={() => {
          const opportunity = opportunities.find(row => row.nxtOpportunityId === draft.nxtOpportunityId);
          const bucket = buckets.find(row => overlapBucketKey(row) === overlapBucketKey(draft));
          update({ opportunityBasis: opportunity ? overlapOpportunityBasis(opportunity) : "", bucketCents: bucket?.cents ?? null });
        }}>Review using current selected amounts</button>}
        <label>Reason for this change<textarea className={styles.overlapReason} required maxLength={500} aria-describedby={reasonHelpId} value={draft.reason} onChange={event => update({ reason: event.target.value })} /></label>
        <p id={reasonHelpId} className={styles.help}>Required. {operation === "archive" ? "Briefly explain why this overlap deduction should be removed." : "Briefly explain why the same funding is represented in both places."} After changing any field, check the confirmation box again.</p>
        <RevenueChangePreview change={{ kind: "overlap", operation, draft, revision }} unavailable={error || (stale ? "Saved details changed. Cancel and reload before reviewing the preview." : "")} />
        <label className={styles.check}><input type="checkbox" checked={draft.confirmed} onChange={event => setDraft({ ...draft, confirmed: event.target.checked })} />
          {operation === "archive" ? "Remove this deduction from the estimate and keep its history." : "I reviewed the source gift and confirmed this portion is also represented by the selected opportunity."}</label>
        <p id={saveHelpId} role="status" className={styles.help}>{saveHint}</p>
        <button className={styles.primary} aria-describedby={saveHelpId} disabled={!draft.confirmed || !draft.reason.trim() || Boolean(draftError)}>{busy ? "Saving..." : operation === "archive" ? "Confirm removal" : "Save reviewed overlap"}</button>
      </fieldset>
      {(error || stale) && <p role="alert">{error || "Saved goals or entries changed. Cancel and reopen this edit after reloading saved totals."}</p>}
      <button type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
    </form>}
    {!!config.overlaps?.history?.length && <details><summary>Overlap change history</summary><ul>{config.overlaps.history.map((event, index) => <li key={index}>
      {event.after.label}: {event.operation === "archive" ? "Removed" : "Saved"} {revenueMoney(event.after.cents)} / {event.by} / {new Date(event.at).toLocaleString()} / {event.reason}
    </li>)}</ul></details>}
  </section>;
}
