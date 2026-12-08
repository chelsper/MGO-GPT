"use client";
import { useEffect, useRef, useState } from "react";
import styles from "@/app/reports/opportunity-pipeline/pipeline.module.css";
import { opportunityScenarioDraftError } from "@/utils/opportunityScenarios";

const API = "/api/reports/fy-revenue-goals/opportunity-installments";
async function request(id, options = {}) {
  const response = await fetch(`${API}?opportunityId=${encodeURIComponent(id)}`, { cache: "no-store", ...options });
  const value = await response.json().catch(() => null);
  if (!response.ok || !value?.forecast?.editor) throw new Error(value?.error || "The save result could not be confirmed. Reload saved details before trying again.");
  return value.forecast;
}
export default function OpportunityInstallmentEditor({ opportunityId, onClose, onSaved, visible = true }) {
  const dialog = useRef(null), working = useRef(false), active = useRef(null);
  const [data, setData] = useState(null), [busy, setBusy] = useState(true), [error, setError] = useState("");
  const [draft, setDraft] = useState({ amount: "", conservativeAmount: "", highEndAmount: "", include: false, confirmed: false, reason: "" });
  const [dirty, setDirty] = useState(false), [uncertain, setUncertain] = useState(false);
  const draftError = opportunityScenarioDraftError(draft);
  function accept(value) {
    setData(value);
    const entry = value.editor.entry;
    setDraft({ amount: entry?.cents == null ? "" : (entry.cents / 100).toFixed(2),
      conservativeAmount: entry?.conservativeCents == null ? "" : (entry.conservativeCents / 100).toFixed(2),
      highEndAmount: entry?.highEndCents == null ? "" : (entry.highEndCents / 100).toFixed(2),
      include: entry?.include || false, confirmed: false, reason: "" });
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
          <p>Enter only the unpaid amount expected this fiscal year, not the entire opportunity. This does not change NXT, mark the opportunity funded, or record received cash.</p>
          {data.editor.issue && <p role="status" className={styles.notice}>{data.editor.issue}</p>}
          {data.editor.entry?.issue && <p role="status" className={styles.notice}>{data.editor.entry.issue}</p>}
          <fieldset disabled={busy || uncertain || !data.activeFiscalYear || !data.editor.version} className={styles.editFields}>
            <label>Annual installment amount (optional)<input inputMode="decimal" value={draft.amount} onChange={e => change({ amount: e.target.value })} placeholder="0.00" /></label>
            <p>This is the expected amount. Optional scenarios below are alternatives for the same fiscal year, not additional funding. Leave either blank to use the expected amount.</p>
            <label>Conservative amount (optional)<input inputMode="decimal" value={draft.conservativeAmount} onChange={e => change({ conservativeAmount: e.target.value })} placeholder="Use expected amount" /></label>
            <label>High-end amount (optional)<input inputMode="decimal" value={draft.highEndAmount} onChange={e => change({ highEndAmount: e.target.value })} placeholder="Use expected amount" /></label>
            <p>Conservative can be $0 up to the expected amount. High-end must be at least the expected amount.</p>
            {draftError && <p role="status">{draftError}</p>}
            <label className={styles.confirm}><input type="checkbox" checked={draft.include} onChange={e => change({ include: e.target.checked })} />Include in {data.period.label} Expected this FY and the unrestricted projection</label>
            <p>{data.period.startsOn} through {data.period.endsOn}. This choice does not carry forward to another fiscal year. Uncheck it when the amount is received or included elsewhere.</p>
            {draft.include && <label className={styles.confirm}><input type="checkbox" checked={draft.confirmed} onChange={e => setDraft({ ...draft, confirmed: e.target.checked })} />This is eligible unrestricted funding, still unpaid, and not included in cash, manual contributions, savings, or pledge installments. I checked for overlap, including gifts not linked to this opportunity.</label>}
            <label>Reason / planning note<textarea required maxLength={500} value={draft.reason} onChange={e => change({ reason: e.target.value })} /></label>
          </fieldset>
          {!data.activeFiscalYear && <p role="status">Update the dashboard fiscal year before editing.</p>}
        </>}
      </div><footer><button type="button" onClick={close} disabled={busy}>Cancel</button><button className={styles.primary} disabled={busy || !dirty || uncertain || Boolean(draftError) || !data?.activeFiscalYear || !data?.editor.version || (draft.include && (!draft.confirmed || Boolean(data.editor.issue)))} type="submit">{busy ? "Saving..." : "Save app-only installment"}</button></footer>
    </form>
  </dialog>;
}
