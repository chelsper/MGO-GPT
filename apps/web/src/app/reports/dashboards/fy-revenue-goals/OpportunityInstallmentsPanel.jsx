"use client";
import { useEffect, useRef, useState } from "react";
import OpportunityInstallmentEditor from "@/components/OpportunityInstallmentEditor";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { opportunityGoalAmounts } from "@/utils/opportunityScenarios";
import { REVENUE_SCENARIOS, SCENARIO_LABELS } from "@/utils/revenueScenarioBreakdown";
import styles from "./revenue.module.css";
import { revenueReviewTarget } from "@/utils/revenueAttention";

export default function OpportunityInstallmentsPanel({ pledgeRevision, refreshResult, managementMode = true, onChange, onRefreshBlockedChange, onEditingChange }) {
  const [data, setData] = useState(null), [error, setError] = useState("");
  const [busy, setBusy] = useState(true), [editor, setEditor] = useState(null), [reload, setReload] = useState(0);
  const [removal, setRemoval] = useState(null), removing = useRef(false);
  const notify = useRef(onChange), block = useRef(onRefreshBlockedChange);
  const appliedRefresh = useRef(null);
  notify.current = onChange; block.current = onRefreshBlockedChange;
  useEffect(() => {
    if (removing.current) return;
    if (refreshResult && appliedRefresh.current !== refreshResult) {
      appliedRefresh.current = refreshResult;
      setData(refreshResult); notify.current(refreshResult.forecast); setError(""); setBusy(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true); setError(""); notify.current(null);
    fetch("/api/reports/fy-revenue-goals/opportunity-installments", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const value = await response.json();
        if (!response.ok || !Array.isArray(value?.forecast?.entries)) throw new Error(value.error || "Expected opportunity totals could not be loaded.");
        if (!controller.signal.aborted) { setData(value); notify.current(value.forecast); }
      }).catch(e => { if (!controller.signal.aborted) { setError(e.message); setData(null); } })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [pledgeRevision, reload, refreshResult]);
  useEffect(() => { block.current?.(Boolean(editor) || Boolean(removal) || busy); return () => block.current?.(false); }, [editor, removal, busy]);
  useEffect(() => { onEditingChange?.(Boolean(editor) || Boolean(removal)); }, [editor, removal, onEditingChange]);
  async function remove(event) {
    event.preventDefault();
    if (removing.current || busy || removal?.uncertain) return;
    removing.current = true; setBusy(true); setError(""); notify.current(null);
    try {
      const response = await fetch("/api/reports/fy-revenue-goals/opportunity-installments", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "exclude", revision: data.forecast.revision,
          input: { nxtOpportunityId: removal.entry.nxtOpportunityId, reason: removal.reason } }) });
      const value = await response.json();
      if (!response.ok || !Array.isArray(value?.forecast?.entries)) throw new Error(value.error || "Removal could not be confirmed.");
      setData(value); notify.current(value.forecast); setRemoval(null);
    } catch (e) { setError(`${e.message} Reload saved details before trying again.`); setRemoval(previous => ({ ...previous, uncertain: true })); }
    finally { removing.current = false; setBusy(false); setReload(value => value + 1); }
  }
  const forecast = data?.forecast;
  const canEdit = data?.canManage && managementMode;
  return <section className={styles.cashPanel} aria-labelledby="opportunity-installments-heading" aria-busy={busy}>
    <div className={styles.cashHeader}><div><p className={styles.eyebrow}>YEAR-END PROJECTION ONLY</p><h2 id="opportunity-installments-heading">Opportunity forecasts</h2>
      <p>The splits below show planned amounts. Any excess above the Campaign goal goes to P&amp;L in the year-end projection. These amounts are not received cash or pledges.</p></div>
      <button disabled={busy || Boolean(editor) || Boolean(removal)} onClick={() => setReload(value => value + 1)}>{busy ? "Checking saved installments..." : "Reload opportunity installments"}</button></div>
    {error && <p role="alert" className={styles.error}>{error} The combined projection waits until these totals can be checked.</p>}
    {forecast && <>
      {forecast.entries.length > 0 && <div className={styles.cashTableScroll}><table className={styles.cashTable}>
        <caption>{forecast.period.label} opportunity projections by goal</caption>
        <thead><tr><th>Scenario</th><th>Campaign</th><th>P&amp;L</th><th>Combined</th></tr></thead>
        <tbody>{REVENUE_SCENARIOS.map(key => {
          const parts = opportunityGoalAmounts(forecast, key);
          return <tr key={key}><th scope="row">{SCENARIO_LABELS[key]}</th><td>{revenueMoney(parts?.campaign)}</td>
            <td>{revenueMoney(parts?.revenue)}</td><td>{revenueMoney(parts ? parts.campaign + parts.revenue : null)}</td></tr>;
        })}</tbody></table><p className={styles.help}>The dashboard uses Expected. The other rows are alternatives, not additional funding.</p></div>}
      {forecast.entries.length ? <div className={styles.cashTableScroll}><table className={styles.cashTable}><thead><tr><th>Constituent / opportunity</th><th>Fundraiser</th><th>Annual installment</th><th>Expected split</th><th>Status</th>{canEdit && <th>Review</th>}</tr></thead>
        <tbody>{forecast.entries.map(entry => <tr key={entry.nxtOpportunityId} id={revenueReviewTarget("opportunity", entry.nxtOpportunityId)}><td>{entry.constituentName}<br />{entry.title}</td>
          <td>{entry.fundraisers.map(user => user.name).join(", ") || "Unassigned"}</td><td>{revenueMoney(entry.cents)}
            <br /><small>Conservative: {entry.conservativeCents == null ? "Use expected" : revenueMoney(entry.conservativeCents)}</small>
            <br /><small>High-end: {entry.highEndCents == null ? "Use expected" : revenueMoney(entry.highEndCents)}</small></td>
          <td>Campaign: {revenueMoney(entry.countedCampaignCents ?? 0)}<br />P&amp;L: {revenueMoney(entry.countedCents - (entry.countedCampaignCents ?? 0))}</td>
          <td>{entry.issue || "Included"}</td>{canEdit && <td><button onClick={() => setEditor(entry.opportunityId)} disabled={busy || Boolean(removal)}>Review installment</button><button onClick={() => setRemoval({ entry, reason: "", uncertain: false })} disabled={busy || Boolean(removal)}>Remove from projection</button></td>}</tr>)}</tbody></table></div>
        : <p>No opportunity installments selected yet. In Opportunity Pipeline, open an opportunity's Details and choose Annual installment / FY goal.</p>}
      <p className={styles.help}>Shared opportunities count once. Linked pledges already in this year's installment list are held out. Unlinked gifts cannot be checked automatically; confirm that planned amounts are not already in cash or other goal entries. Uncheck an installment when it is received or counted elsewhere.</p>
      <a href="/reports/opportunity-pipeline">Open Opportunity Pipeline</a>
      {data.canManage && forecast.history.length > 0 && <details hidden={!managementMode}><summary>Recent installment changes</summary><ul>{forecast.history.map((item, index) => <li key={index}>{item.by}: {item.reason}</li>)}</ul></details>}
    </>}
    {removal && <form hidden={!managementMode} className={styles.setup} onSubmit={remove}>
      <h3>Remove {removal.entry.title} from the projection?</h3><p>The saved installment and change history will be retained. NXT is unchanged.</p>
      <label>Reason for removal<textarea required maxLength={500} disabled={busy || removal.uncertain} value={removal.reason} onChange={e => setRemoval({ ...removal, reason: e.target.value })} /></label>
      {removal.uncertain ? <button type="button" disabled={busy} onClick={() => { setRemoval(null); setReload(value => value + 1); }}>Reload saved details</button>
        : <><button type="button" disabled={busy} onClick={() => setRemoval(null)}>Cancel removal</button><button type="submit" disabled={busy}>Confirm removal</button></>}
    </form>}
    <div hidden={!managementMode}>{editor && <OpportunityInstallmentEditor visible={managementMode} opportunityId={editor} onClose={() => setEditor(null)} onSaved={() => { notify.current(null); setReload(value => value + 1); }} />}</div>
  </section>;
}
