import { useEffect, useRef, useState } from "react";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { defaultBudgetFundNames } from "@/utils/fyBudgetCash";
import { installmentDateLabel } from "@/utils/fyBudgetPledges";
import { SAME_PERIOD_SOURCES, samePeriodWindow, suggestSamePeriodColumns } from "@/utils/fySamePeriod";
import styles from "./revenue.module.css";
import { comparisonPercentages, scaleComparisonCents, percentageLabel } from "@/utils/comparisonPercentages";

const initial = kind => ({ queryId: SAME_PERIOD_SOURCES[kind].queryId, queryName: SAME_PERIOD_SOURCES[kind].queryName, columns: { giftId: "", amount: "", giftDate: "", giftType: "", ...(kind === "cash" ? { fundId: "", fundName: "" } : {}) },
  ...(kind === "cash" ? { mode: "gift", fundNames: defaultBudgetFundNames() } : { projection: "set_aside" }), confirmed: false });
const url = kind => `/api/reports/fy-revenue-goals/same-period/${kind}`;

export function SamePeriodTotals({ comparison, config }) {
  if (!comparison) return null;
  const rates = comparisonPercentages(config);
  const window = comparison.tax.window;
  return <div>
    <p className={styles.help}>{window.active ? window.empty ? "FY27 ends today; there are no future days left to project."
      : `Based on FY26 receipts from ${installmentDateLabel(window.startsOn)} through ${installmentDateLabel(window.endsOn)}, inclusive. The starting date advances daily at midnight Eastern.`
      : "These comparison queries apply to FY27 only; they are not reused for another fiscal year."}</p>
    <div className={styles.metrics}>{Object.entries(SAME_PERIOD_SOURCES).map(([kind, definition]) => {
      const estimate = comparison[kind];
      if (estimate.cents === 0) return null;
      return <article key={kind} className={styles.metric}><p className={styles.eyebrow}>FY26-BASED ESTIMATE</p><h3>{definition.label}</h3>
        <p className={styles.help}>Expected (100%)</p><strong className={styles.amount}>{revenueMoney(estimate.cents)}</strong>
        {kind === "cash" && estimate.overlapDeductionCents > 0 && <p className={styles.help}>Net of {revenueMoney(estimate.overlapDeductionCents)} in reviewed overlaps from {revenueMoney(estimate.grossCents)} before adjustments. <a href="#forecast-overlap-heading">Review adjustments</a>.</p>}
        <p><strong>Conservative: {revenueMoney(scaleComparisonCents(estimate.cents, rates[kind].conservativeBps))}</strong> <span className={styles.help}>{percentageLabel(rates[kind].conservativeBps)} of Expected</span></p>
        <p><strong>High-end: {revenueMoney(scaleComparisonCents(estimate.cents, rates[kind].highEndBps))}</strong> <span className={styles.help}>{percentageLabel(rates[kind].highEndBps)} of Expected</span></p>
        <p>{kind === "tax" ? estimate.ready ? `10% of ${revenueMoney(estimate.receivedCents)} in eligible prior-year receipts.` : "Calculated as 10% of eligible prior-year receipts." : "Prior-year budget-relieving receipts for the remaining comparison dates."}</p>
        {!estimate.ready && <p role="status">{estimate.reason}</p>}
        {estimate.refreshedAt && <p className={styles.help}>Query {definition.queryId} · Source saved {new Date(estimate.refreshedAt).toLocaleString()}</p>}
      </article>;
    })}</div>
    <p className={styles.basis}>Included in year-end projections, not cash received or counted toward goal. Pledge payments are excluded from these estimates. These are estimates, not promised gifts; review any overlap with separately entered opportunities or manual expected contributions.</p>
  </div>;
}

function Source({ kind, state, canManage, disabled, now, onData, onBlocked, onAccessLost }) {
  const [draft, setDraft] = useState(state?.source || initial(kind)), [fields, setFields] = useState(null);
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const active = useRef(null);
  useEffect(() => { if (!editing) setDraft(state?.source || initial(kind)); }, [state?.source, editing, kind]);
  useEffect(() => { onBlocked(kind, busy || editing); }, [kind, busy, editing, onBlocked]);
  useEffect(() => () => active.current?.abort(), []);
  const definition = SAME_PERIOD_SOURCES[kind], window = samePeriodWindow(now);
  async function command(operation) {
    if (busy || disabled) return;
    const controller = new AbortController(); active.current = controller; setBusy(true); setError("");
    try {
      const body = operation === "reload" ? null : { operation, ...(operation === "refresh" ? { input: editing ? draft : state.source, revision: state?.revision ?? null } : {}) };
      const response = await fetch(url(kind), { cache: "no-store", signal: controller.signal, ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
      const result = await response.json();
      if (!response.ok) {
        if ([401, 403].includes(response.status)) { onData(kind, { revision: null, source: null, snapshot: null }); onAccessLost?.(result.error || "Please sign in again."); }
        throw new Error(result.error || "The comparison could not be refreshed. Previous estimates are unchanged.");
      }
      if (operation === "fields") {
        setFields(result.fields);
        setDraft(previous => ({ ...previous, queryName: result.queryName, confirmed: false,
          columns: suggestSamePeriodColumns(kind, result.fields, previous.mode) }));
      } else { onData(kind, result); if (operation === "refresh") setEditing(false); }
    } catch (caught) { if (caught.name !== "AbortError") setError(caught.message); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  if (!canManage) return null;
  const keys = { giftId: "Gift system record ID", amount: draft.mode === "split" ? "Fund-split amount" : "Gift Amount", giftDate: "Gift Date", giftType: "Gift Type",
    ...(kind === "cash" ? { fundId: "Fund system record ID", fundName: "Fund Description", ...(draft.mode === "split" ? { splitId: "Gift split system record ID" } : {}) } : {}) };
  const change = update => setDraft(previous => ({ ...previous, ...update, confirmed: false }));
  return <section className={styles.setup} aria-label={`${kind === "tax" ? "Gift tax" : "Budget cash"} comparison source`}>
    <h3>{definition.queryName}</h3><p>Query {definition.queryId}. Save the FY26 history once; the app narrows the dates daily. Refresh again if historical gifts or query criteria change.</p>
    {state?.snapshot?.excludedPaymentRows > 0 && <p className={styles.help}>{state.snapshot.excludedPaymentRows.toLocaleString()} pledge-payment or commitment rows were left out of this comparison.</p>}
    {error && <p role="alert">{error} <button disabled={busy || disabled} onClick={() => command("reload")}>Reload saved comparison</button></p>}
    <div className={styles.cashActions}>
      <button disabled={busy || disabled} aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? "Cancel source changes" : state?.source ? "Edit comparison source" : "Connect comparison source"}</button>
      {!editing && state?.source && <button disabled={busy || disabled || !window.active || window.empty} onClick={() => command("refresh")}>{busy ? "Refreshing..." : "Refresh comparison"}</button>}
    </div>
    {editing && <form onSubmit={event => { event.preventDefault(); command("refresh"); }}>
      <fieldset disabled={busy || disabled}><legend>Comparison source fields</legend>
        <button type="button" onClick={() => command("fields")}>Load comparison query fields</button>
        {kind === "cash" && <label>Amount basis<select value={draft.mode} onChange={event => change({ mode: event.target.value, columns: suggestSamePeriodColumns(kind, fields || [], event.target.value) })}>
          <option value="gift">Whole gift, one fund per gift</option><option value="split">Fund splits</option></select></label>}
        <div className={styles.formGrid}>{Object.entries(keys).map(([key, label]) => <label key={key}>{label}<select required value={draft.columns[key] || ""}
          onChange={event => change({ columns: { ...draft.columns, [key]: event.target.value } })}>
          <option value="">Choose a query field</option>{!fields && draft.columns[key] && <option value={draft.columns[key]}>{draft.columns[key]}</option>}
          {(fields || []).map(field => <option key={field} value={field}>{field}</option>)}
        </select></label>)}</div>
        <label className={styles.check}><input type="checkbox" checked={draft.confirmed} onChange={event => setDraft({ ...draft, confirmed: event.target.checked })} />
          This query includes all eligible cash receipts for the comparison dates through June 30, 2026, excludes pledge payments and unpaid commitments, and uses the correct whole-gift or fund-split amount.</label>
        <button className={styles.primary} disabled={!draft.confirmed || !window.active || window.empty}>{busy ? "Refreshing..." : "Save source and refresh comparison"}</button>
      </fieldset>
    </form>}
  </section>;
}

export default function SamePeriodPanel({ states, comparison, config, canManage, disabled, now, onData, onBlocked, onAccessLost }) {
  if (states === undefined) return null;
  return <section id="same-period-heading" aria-label="Prior-year-based projections">
    <h2>Remaining FY27: Based on Last Year</h2>
    <SamePeriodTotals comparison={comparison} config={config} />
    <p className={styles.help}><a href="#comparison-percentages-heading">Review projection percentages</a>.</p>
    {Object.keys(SAME_PERIOD_SOURCES).map(kind => <Source key={kind} {...{ kind, canManage, disabled, now, onData, onBlocked, onAccessLost }} state={states?.[kind]} />)}
  </section>;
}
