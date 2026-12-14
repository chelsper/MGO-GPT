"use client";
import { useEffect, useRef, useState } from "react";
import styles from "@/app/reports/opportunity-pipeline/pipeline.module.css";
import { opportunityCases, opportunityDraftPreview } from "@/utils/opportunityScenarios";
import { revenueMoney } from "@/utils/fyRevenueGoals";

const API = "/api/reports/fy-revenue-goals/opportunity-installments";
const dollars = cents => cents == null ? "" : (cents / 100).toFixed(2);
const draftFor = entry => ({
  ...Object.fromEntries(opportunityCases.flatMap(s => [
    [s.amount, dollars(entry?.[s.totalField])], [s.campaign, dollars(entry?.[s.campaignField])],
  ])),
  include: entry?.include || false, confirmed: false, reason: "",
});
async function request(id, options = {}) {
  const response = await fetch(`${API}?opportunityId=${encodeURIComponent(id)}`, { cache: "no-store", ...options });
  const value = await response.json().catch(() => null);
  if (!response.ok || !value?.forecast?.editor) throw new Error(value?.error || "The save result could not be confirmed. Reload saved details before trying again.");
  return value.forecast;
}
export default function OpportunityInstallmentEditor({ opportunityId, onClose, onSaved, visible = true }) {
  const dialog = useRef(null), working = useRef(false), active = useRef(null);
  const [data, setData] = useState(null), [busy, setBusy] = useState(true), [error, setError] = useState("");
  const [draft, setDraft] = useState(() => draftFor(null));
  const [dirty, setDirty] = useState(false), [uncertain, setUncertain] = useState(false);
  const { error: draftError, splits } = opportunityDraftPreview(draft);
  function accept(value) {
    setData(value);
    setDraft(draftFor(value.editor.entry));
    setDirty(false); setUncertain(false);
  }
  useEffect(() => {
    const previous = document.activeElement, element = dialog.current, controller = new AbortController();
    active.current = controller; element.showModal();
    request(opportunityId, { signal: controller.signal }).then(accept).catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => { active.current?.abort(); element.close(); previous?.focus?.(); };
  }, [opportunityId]);
  useEffect(() => {
    const element = dialog.current;
    if (visible && !element.open) element.showModal();
    else if (!visible && element.open) element.close();
  }, [visible]);
  const close = () => { if (!working.current && !busy && (!dirty || window.confirm("Discard unsaved installment changes?"))) onClose(); };
  async function run(save) {
    if (working.current || busy || (save && draftError)) return;
    working.current = true; setBusy(true); setError("");
    const controller = new AbortController(); active.current = controller;
    try {
      const value = await request(opportunityId, { signal: controller.signal, ...(save ? { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "save", revision: data.revision, input: { ...draft, opportunityId: data.editor.opportunityId, opportunityVersion: data.editor.version } }) } : {}) });
      accept(value);
      if (save) { await onSaved?.(value); onClose(); }
    } catch (e) { if (!controller.signal.aborted) { setError(e.message); if (save) setUncertain(true); } }
    finally { working.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  const change = values => { setDraft(previous => ({ ...previous, confirmed: false, ...values })); setDirty(true); };
  return <dialog ref={dialog} className={styles.editor} aria-labelledby="installment-editor-heading" onCancel={e => { e.preventDefault(); close(); }}>
    <form onSubmit={e => { e.preventDefault(); run(true); }}>
      <header><div><p className={styles.eyebrow}>App-only planning</p><h2 id="installment-editor-heading">Annual installment{data ? ` - ${data.period.label}` : ""}</h2></div><button type="button" onClick={close} disabled={busy}>Close</button></header>
      <div className={styles.editorBody}>
        {busy && !data && <p role="status">Loading saved installment...</p>}
        {error && <p role="alert">{error}</p>}
        {(!data || uncertain) && !busy && <button type="button" onClick={() => run(false)}>Reload saved details</button>}
        {data && <><p><strong>{data.editor.constituentName}</strong><br />{data.editor.title}</p>
          <p>Enter only the unpaid amount for this fiscal year. Enter the portion for Campaign and the rest goes to P&amp;L. Leave Campaign blank on Expected for all P&amp;L. Any amount above the Campaign goal goes to P&amp;L in the report.</p>
          {data.editor.issue && <p role="status" className={styles.notice}>{data.editor.issue}</p>}
          {data.editor.entry?.issue && <p role="status" className={styles.notice}>{data.editor.entry.issue}</p>}
          <fieldset disabled={busy || uncertain || !data.activeFiscalYear || !data.editor.version} className={styles.installmentPlan}>
            {opportunityCases.map(({ key, label, amount, campaign }) => {
              const expected = key === "expected", split = splits?.[key];
              return <div key={key} className={styles.installmentRow}>
                <strong>{label}</strong>
                <label>Installment ($)<input name={amount} inputMode="decimal" aria-label={expected ? "Annual installment amount" : `${label} amount`}
                  value={draft[amount]} onChange={e => change({ [amount]: e.target.value })}
                  placeholder={expected ? "0.00" : dollars(splits?.expected?.total) || "Use Expected"} /></label>
                <label>Campaign ($)<input name={campaign} inputMode="decimal" aria-label={`${label} campaign amount`}
                  value={draft[campaign]} onChange={e => change({ [campaign]: e.target.value })}
                  placeholder={dollars(split?.campaign) || "0.00"} /></label>
                <div>P&amp;L remainder<strong aria-live="polite">{split ? revenueMoney(split.revenue) : "Not set"}</strong></div>
              </div>;
            })}
            {draftError && <p role="status" className={styles.error}>{draftError}</p>}
            <p>Conservative and High-end are optional alternatives. Blank amounts use Expected. Blank Campaign amounts use the Expected percentage. Enter 0 for no campaign funding.</p>
            <label className={styles.confirm}><input type="checkbox" checked={draft.include} onChange={e => change({ include: e.target.checked })} />Include in {data.period.label} year-end projections</label>
            <p>{data.period.startsOn} through {data.period.endsOn}. This does not change NXT. Uncheck when received or counted elsewhere.</p>
            {draft.include && <label className={styles.confirm}><input type="checkbox" checked={draft.confirmed} onChange={e => setDraft({ ...draft, confirmed: e.target.checked })} />I confirmed these amounts are eligible for the selected goals, still unpaid, and not already counted in cash, manual entries, savings or pledges, including gifts not linked here.</label>}
            <label>Reason / planning note<textarea required maxLength={500} value={draft.reason} onChange={e => change({ reason: e.target.value })} /></label>
          </fieldset>
          {!data.activeFiscalYear && <p role="status">Update the dashboard fiscal year before editing.</p>}
        </>}
      </div><footer><button type="button" onClick={close} disabled={busy}>Cancel</button><button className={styles.primary} disabled={busy || !dirty || uncertain || Boolean(draftError) || !data?.activeFiscalYear || !data?.editor.version || (draft.include && (!draft.confirmed || Boolean(data.editor.issue)))} type="submit">{busy ? "Saving..." : "Save app-only installment"}</button></footer>
    </form>
  </dialog>;
}
