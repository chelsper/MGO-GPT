import { useEffect, useRef, useState } from "react";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { BUDGET_PLEDGE_QUERY_ID, BUDGET_PLEDGE_QUERY_NAME, PLEDGE_COLUMNS, installmentDateLabel, suggestPledgeColumns } from "@/utils/fyBudgetPledges";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import styles from "./revenue.module.css";
import RevenueChangePreview from "./RevenueChangePreview";
import PledgePlanEditor from "./PledgePlanEditor";
import { PLEDGE_SCENARIOS, PLEDGE_SCENARIO_LABELS } from "@/utils/pledgePlanning";

const API = "/api/reports/fy-revenue-goals/budget-pledges";
const newSource = () => ({ queryId: BUDGET_PLEDGE_QUERY_ID, queryName: BUDGET_PLEDGE_QUERY_NAME, columns: suggestPledgeColumns([]), confirmed: false });
const settings = source => JSON.stringify(source && { queryName: source.queryName, columns: source.columns });
async function request(url = API, options = {}) {
  const response = await fetch(url, { cache: "no-store", ...options }), data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || "Pledge installments could not be loaded."), { status: response.status });
  return data;
}
export default function BudgetPledgePanel({ goalConfig, managementMode = true, sourceMode = true, onDataChange, refreshResult, onRefreshBlockedChange, onSourceEditingChange, onEntryEditingChange } = {}) {
  const [data, setData] = useState(null), [draft, setDraft] = useState(newSource), [fields, setFields] = useState(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [setup, setSetup] = useState(false), [automatic, setAutomatic] = useState(false);
  const [search, setSearch] = useState(""), [appliedSearch, setAppliedSearch] = useState("");
  const [adjustment, setAdjustment] = useState(null), [savedNotice, setSavedNotice] = useState("");
  const [allocation, setAllocation] = useState(null);
  const [planning, setPlanning] = useState(null);
  const active = useRef(null), working = useRef(false);
  useEffect(() => { onDataChange?.(data); }, [data, onDataChange]);
  useEffect(() => {
    if (!refreshResult) return;
    setData(refreshResult); setDraft(refreshResult.job?.source || refreshResult.source || newSource());
    setError(""); setSavedNotice(""); setAutomatic(false); setSearch(""); setAppliedSearch("");
  }, [refreshResult]);
  useEffect(() => {
    const controller = new AbortController(); active.current = controller;
    request(API, { signal: controller.signal }).then(result => { setData(result); setDraft(result.job?.source || result.source || newSource()); })
      .catch(e => { if (e.name !== "AbortError") setError(e.message); });
    return () => active.current?.abort();
  }, []);
  async function command(operation, { input, page = 1, term = appliedSearch, revision = data?.revision } = {}) {
    if (working.current) return;
    working.current = true; setBusy(true); setError(""); setSavedNotice("");
    if (operation === "refresh") setAutomatic(true);
    const controller = new AbortController(); active.current = controller;
    try {
      const result = operation === "reload"
        ? await request(`${API}?${new URLSearchParams({ page: String(page), search: term })}`, { signal: controller.signal })
        : await request(API, { method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ operation, ...(operation === "fields" ? {} : { revision, ...(input ? { input } : {}) }) }) });
      if (operation === "fields") {
        setFields(result.fields);
        setDraft(previous => ({ ...previous, queryName: result.queryName, confirmed: false,
          columns: Object.fromEntries(Object.keys(PLEDGE_COLUMNS).map(key => [key, result.fields.includes(previous.columns[key]) ? previous.columns[key] : result.suggested[key]])) }));
      } else {
        setData(result);
        if (operation === "reload") { setAppliedSearch(term); if (!data) setDraft(result.job?.source || result.source || newSource()); }
        else { setDraft(result.job?.source || result.source || newSource()); setSetup(false); setSearch(""); setAppliedSearch(""); }
        if (operation !== "reload" && !(result.job && (result.job.status === "running" || (result.job.status === "paused" && result.job.resumeAfter)))) setAutomatic(false);
        if (["adjust", "reset-adjustment"].includes(operation)) { setAdjustment(null); setSavedNotice("Saved. Pledged totals now use this eligible amount. Received cash and NXT are unchanged. Review any existing goal split if the eligible amount changed."); }
        if (["allocate", "reset-allocation"].includes(operation)) { setAllocation(null); setSavedNotice("Saved. Both goals and projections now use this pledge allocation. Received cash and NXT are unchanged."); }
        if (["plan", "reset-plan"].includes(operation)) { setPlanning(null); setSavedNotice("Saved. Both goals now use your pledge amounts and splits for Conservative, Expected, and High-end. Received cash and NXT are unchanged."); }
      }
    } catch (e) {
      if (e.name !== "AbortError") {
        setError(e.message); setAutomatic(false);
        if ([401, 403].includes(e.status)) { setData(null); setDraft(newSource()); setFields(null); setSearch(""); setAppliedSearch(""); setAdjustment(null); setAllocation(null); setPlanning(null); }
      }
    } finally { working.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  useEffect(() => {
    if (!automatic || busy || !data?.job || !data.canManage) return;
    const delay = data.job.resumeAfter ? Math.max(1000, Date.parse(data.job.resumeAfter) - Date.now()) : 400;
    const timer = setTimeout(() => command("continue"), Math.min(delay, 2147483647));
    return () => clearTimeout(timer);
  }, [automatic, busy, data]);
  const snapshot = data?.snapshot, job = data?.job, source = job?.source || data?.source;
  const unsaved = Boolean(source && settings(draft) !== settings(source));
  const editingEntry = Boolean(adjustment || allocation || planning);
  const refreshBlocked = busy || automatic || setup || unsaved || editingEntry || (!data && !error);
  useEffect(() => { onRefreshBlockedChange?.(refreshBlocked); }, [refreshBlocked, onRefreshBlockedChange]);
  useEffect(() => { onSourceEditingChange?.(setup || unsaved); }, [setup, unsaved, onSourceEditingChange]);
  useEffect(() => { onEntryEditingChange?.(editingEntry); }, [editingEntry, onEntryEditingChange]);
  const period = getStandingsPeriods().fiscalYear;
  const staleYear = snapshot && (snapshot.period.startsOn !== period.startsOn || snapshot.period.endsOn !== period.endsOn);
  const salaryDraftCents = allocation && /^[0-9]+([.][0-9]{1,2})?$/.test(allocation.amount) ? Math.round(Number(allocation.amount) * 100) : null;
  const validSplit = Number.isSafeInteger(salaryDraftCents) && salaryDraftCents >= 0 && salaryDraftCents <= allocation?.eligible;
  return <section className={styles.cashPanel} aria-labelledby="budget-pledge-heading">
    <header className={styles.cashHeader}><div><p className={styles.eyebrow}>PLEDGED · NOT YET RECEIVED</p><h2 id="budget-pledge-heading">Pledge installments due</h2>
      <p className={styles.help}>Query 31076 · Unpaid balances, not cash received</p></div>
      {data?.canManage && <div hidden={!sourceMode} className={styles.cashActions}>
        {source && <button disabled={busy || automatic || unsaved || editingEntry} onClick={() => command("refresh", { input: source })}>{job ? "Start a new pledge refresh" : "Refresh pledge installments"}</button>}
        <button disabled={busy || automatic || editingEntry} aria-expanded={setup} aria-controls="budget-pledge-source" onClick={() => { setSetup(!setup); if (!setup && !fields) command("fields"); }}>{source ? "Manage pledge source" : "Connect pledge query"}</button>
      </div>}</header>
    {error && <div role="alert" className={styles.error}>{error} <button disabled={busy} onClick={() => command("reload")}>Reload saved pledge status</button></div>}
    {savedNotice && <p role="status">{savedNotice}</p>}
    {unsaved && <p role="status" className={styles.goalNotice}>You have unsaved pledge-source changes. Save and refresh to apply them. Displayed totals still use the last completed refresh.</p>}
    {!data ? <p role="status">{error ? "Pledge panel unavailable. Cash totals are unchanged." : "Loading saved pledge installments..."}</p> : <>
      {job && <div className={styles.pledgeProgress} role="status"><strong>{job.completed} of {job.total} pledges checked</strong>
        <p>{job.error || "Checking remaining installment balances in small batches. The previous complete results stay visible."}</p>
        {job.resumeAfter && <p>NXT pause until {new Date(job.resumeAfter).toLocaleString()}.</p>}
        {automatic ? <button onClick={() => setAutomatic(false)}>Pause balance checks</button>
          : job.status !== "blocked" && <button disabled={busy} onClick={() => setAutomatic(true)}>Resume balance checks</button>}
        {job.status === "blocked" && <p>Correct the issue, then use Start a new pledge refresh. No partial total has been published.</p>}
        <p className={styles.help}>You can leave and resume here. Nothing is written to NXT or sent to donors.</p>
      </div>}
      <div className={styles.cashTotal}><strong className={styles.amount}>{revenueMoney(snapshot?.outstandingCents)}</strong>
        <p>{snapshot ? `${snapshot.installmentCount.toLocaleString()} unpaid installments across ${snapshot.pledgeCount.toLocaleString()} pledges · ${snapshot.period.label} · Last refreshed ${new Date(snapshot.refreshedAt).toLocaleString()}`
          : "Connect the query to include verified unpaid installments in Pledged this FY."}</p></div>
      {snapshot && <p><strong>{revenueMoney(snapshot.countableCents ?? snapshot.outstandingCents)} {goalConfig?.salaryGoal ? "eligible across both goals before campaign funding allocation" : "counted toward goal"}</strong> · {snapshot.adjustedCount || 0} adjusted installments. The original unpaid balance stays visible above.</p>}
      {goalConfig?.salaryGoal && <p className={styles.help}>Count toward goal sets the eligible unpaid amount; exclude any portion for other campaign expenses there. Use Split between goals to choose the campaign funding portion and send the remainder to unrestricted revenue. Without a saved split, Impact Fund installments follow the automatic campaign-funding-first rule. Fund names and NXT records stay unchanged.</p>}
      <p className={styles.help}>Use Plan pledge payment to set Conservative, Expected, and High-end amounts with a separate campaign-support split for each. Expected is used in the main tallies. Until you save a plan, the installment keeps its existing treatment.</p>
      {snapshot?.plansNeedingReview > 0 && <p className={styles.goalNotice} role="status">{snapshot.plansNeedingReview} pledge plans need review because the fund, due date, or scheduled amount changed. They count as $0 in all scenarios until reviewed.</p>}
      {snapshot?.adjustmentsNeedingReview > 0 && <p className={styles.goalNotice} role="status">{snapshot.adjustmentsNeedingReview} adjusted installments changed fund, due date, or scheduled amount. They count as $0 until you review their adjustments below.</p>}
      {snapshot?.allocationsNeedingReview > 0 && <p className={styles.goalNotice} role="status">{snapshot.allocationsNeedingReview} goal splits need review because their source or approved amount changed. These installments count as $0 until you review the split or restore automatic allocation.</p>}
      {staleYear && <p role="status" className={styles.goalNotice}>These saved installments belong to {snapshot.period.label}, not {period.label}. They are not included in the current-year projection. Update the query for this fiscal year and refresh.</p>}
      <p className={styles.help}>The total uses each installment's remaining NXT balance. Paid or written-off balances are not added again. Only due dates from {installmentDateLabel(snapshot?.period.startsOn || period.startsOn)} through {installmentDateLabel(snapshot?.period.endsOn || period.endsOn)} are included.</p>
      {snapshot && <details id="revenue-pledge-adjustments" className={styles.details}><summary>View names, amounts, funds, and due dates</summary>
        <form className={styles.pledgeSearch} onSubmit={e => { e.preventDefault(); command("reload", { term: search }); }}>
          <label>Find a donor, fund, or pledge ID<input type="search" maxLength={150} value={search} onChange={e => setSearch(e.target.value)} /></label>
          <button disabled={busy || automatic || editingEntry}>Search installments</button>
          {appliedSearch && <button disabled={busy || automatic || editingEntry} type="button" onClick={() => { setSearch(""); command("reload", { term: "" }); }}>Clear search</button>}
        </form>
        <p>{data.matchedCount.toLocaleString()} installments{appliedSearch ? " match your search" : " in this total"}. Searching does not change the dashboard totals.</p>
        <div className={styles.cashTableScroll} role="region" aria-label="Installment details" tabIndex={0}><table className={`${styles.cashTable} ${styles.editableTable}`}>
          <caption>Unpaid budget-relieving installments due in {snapshot.period.label}</caption><thead><tr><th scope="col">Donor</th><th scope="col">Fund description</th><th scope="col">Due date</th><th scope="col">Amount still due</th><th scope="col">Count toward goal</th></tr></thead>
          <tbody>{data.rows.map(row => <tr key={row.key}><th scope="row">{row.name || "Name not returned"}<small>Pledge {row.giftId}</small></th><td>{row.fundName}</td>
            <td>{installmentDateLabel(row.dueDate)}</td><td>{revenueMoney(row.outstandingCents)}{row.scheduledCents !== row.outstandingCents && <small>Scheduled: {revenueMoney(row.scheduledCents)}</small>}</td>
            <td><strong>{revenueMoney(row.countableCents ?? row.outstandingCents)}</strong>
              {row.plan && <details><summary>Scenario amounts and splits</summary>{PLEDGE_SCENARIOS.map(key => <small key={key}><strong>{PLEDGE_SCENARIO_LABELS[key]}: {revenueMoney(row.planningScenarios?.[key]?.countableCents)}</strong><br />Campaign support: {revenueMoney(row.planningScenarios?.[key]?.salaryAllocationCents)} / Overall revenue: {revenueMoney(row.planningScenarios?.[key]?.revenueAllocationCents)}</small>)}
                <small>{row.plan.reason}<br />{row.plan.updatedBy} · {new Date(row.plan.updatedAt).toLocaleDateString()}</small></details>}
              {row.plan?.needsReview && <small className={styles.editNotice}>Review this pledge plan. Source details changed.</small>}
              {!row.plan && row.adjustment && <small>{row.adjustment.reason}<br />{row.adjustment.updatedBy} · {new Date(row.adjustment.updatedAt).toLocaleDateString()}
                {row.adjustment.needsReview && <span className={styles.editNotice}>Source details changed. Review this adjustment.</span>}</small>}
              {!row.plan && row.allocation && <small>{row.allocation.needsReview ? "Goal split needs review" : `Campaign funding: ${revenueMoney(row.salaryAllocationCents)} / Revenue: ${revenueMoney(row.revenueAllocationCents)}`}<br />{row.allocation.reason}<br />{row.allocation.updatedBy} · {new Date(row.allocation.updatedAt).toLocaleDateString()}</small>}
              {!row.plan && !row.allocation && goalConfig?.salaryGoal && <small>Automatic goal allocation</small>}
              {data.canManage && managementMode && <button aria-label={`Plan pledge payment: ${row.name || `pledge ${row.giftId}`}`} disabled={busy || automatic || Boolean(job) || editingEntry || setup || staleYear}
                onClick={() => { setError(""); setPlanning({ row, revision: data.revision }); }}>Plan pledge payment</button>}
              {!row.plan && data.canManage && managementMode && <button aria-label={`Adjust ${row.name || `pledge ${row.giftId}`}`} disabled={busy || automatic || Boolean(job) || editingEntry || setup || staleYear}
                onClick={() => { setError(""); setAdjustment({ revision: data.revision, operation: "adjust", key: row.key, name: row.name, maximum: row.outstandingCents, amount: ((row.eligibleBeforeAllocationCents ?? row.countableCents ?? row.outstandingCents) / 100).toFixed(2), reason: "", hasAdjustment: Boolean(row.adjustment) }); }}>Adjust</button>}
              {!row.plan && data.canManage && managementMode && goalConfig?.salaryGoal && <button aria-label={`Split between goals: ${row.name || `pledge ${row.giftId}`}`} disabled={busy || automatic || Boolean(job) || editingEntry || setup || staleYear}
                onClick={() => { setError(""); setAllocation({ revision: data.revision, operation: "allocate", key: row.key, name: row.name, eligible: row.eligibleBeforeAllocationCents ?? row.countableCents ?? row.outstandingCents,
                  amount: row.allocation && !row.allocation.needsReview ? (row.salaryAllocationCents / 100).toFixed(2) : "", reason: "", hasAllocation: Boolean(row.allocation) }); }}>Split between goals</button>}
            </td></tr>)}</tbody>
        </table></div>
        {planning && data.canManage && <div hidden={!managementMode}><PledgePlanEditor key={`${planning.row.key}:${planning.revision}`} {...planning} currentRevision={data.revision} busy={busy}
          unavailable={error ? "Reload saved pledge status, then reopen this plan before relying on the preview." : null} onSave={command} onCancel={() => setPlanning(null)} /></div>}
        {allocation && data.canManage && <form hidden={!managementMode} className={`${styles.setup} ${styles.adjustmentForm}`} aria-label="Pledge goal allocation"
          onSubmit={e => { e.preventDefault(); if (allocation.revision === data.revision && (validSplit || allocation.operation === "reset-allocation")) command(allocation.operation, { revision: allocation.revision,
            input: { key: allocation.key, ...(allocation.operation === "allocate" ? { salaryAmount: allocation.amount } : {}), reason: allocation.reason } }); }}>
          <fieldset disabled={busy}><legend>Split between goals: {allocation.name}</legend>
            <p>Eligible unpaid amount: <strong>{revenueMoney(allocation.eligible)}</strong>. This is pledged funding, not received cash.</p>
            {allocation.operation === "allocate" && <div className={styles.formGrid}><label>Amount for campaign funding goal<input autoFocus required inputMode="decimal" maxLength={16} pattern="[0-9]+([.][0-9]{1,2})?" value={allocation.amount} onChange={e => setAllocation({ ...allocation, amount: e.target.value })} /></label>
              <div>Amount for unrestricted revenue goal<output aria-label="Amount for unrestricted revenue goal">{revenueMoney(validSplit ? allocation.eligible - salaryDraftCents : null)}</output></div>
            </div>}
            {allocation.operation === "reset-allocation" && <p>Previewing automatic allocation. The eligible amount is unchanged; Impact Fund installments fill the remaining campaign funding need first.</p>}
            <label>Reason for this split<input required maxLength={500} value={allocation.reason} onChange={e => setAllocation({ ...allocation, reason: e.target.value })} /></label>
            <p className={styles.help}>Enter $0 for campaign funding to send the entire eligible amount to revenue. The same percentage split is kept as the unpaid balance falls, rounded to cents. Your split takes priority over automatic campaign funding allocation, even if it puts campaign funding above goal. It does not change funds or payments in NXT; received cash continues to follow its recorded fund breakdown.</p>
            <RevenueChangePreview change={{ kind: "pledge", ...allocation }} unavailable={error ? "Reload saved pledge status, then reopen this edit before relying on the preview." : null} />
            {allocation.revision !== data.revision && <p role="status">Saved installments changed. Cancel and reopen this split to review the current amounts.</p>}
            <div className={styles.cashActions}><button className={styles.primary} disabled={allocation.revision !== data.revision || !allocation.reason.trim() || (allocation.operation === "allocate" && (!validSplit || allocation.eligible <= 0))}>{allocation.operation === "allocate" ? "Save goal split" : "Save automatic allocation"}</button>
              {allocation.hasAllocation && <button type="button" onClick={() => setAllocation({ ...allocation, operation: allocation.operation === "allocate" ? "reset-allocation" : "allocate" })}>{allocation.operation === "allocate" ? "Preview automatic allocation" : "Keep custom split"}</button>}
              <button type="button" onClick={() => setAllocation(null)}>Cancel split</button></div>
          </fieldset></form>}
        {adjustment && data.canManage && <form hidden={!managementMode} className={`${styles.setup} ${styles.adjustmentForm}`} aria-label="Installment adjustment" onSubmit={e => { e.preventDefault(); if (adjustment.revision === data.revision) command(adjustment.operation, { revision: adjustment.revision,
          input: { key: adjustment.key, ...(adjustment.operation === "adjust" ? { amount: adjustment.amount } : {}), reason: adjustment.reason } }); }}>
          <fieldset disabled={busy}><legend>Count toward goal: {adjustment.name}</legend><p>Unpaid installment balance: {revenueMoney(adjustment.maximum)}. This changes pledged funding only, not received cash.</p>
            <div className={styles.formGrid}>{adjustment.operation === "adjust" ? <label>Amount counted toward goal<input autoFocus required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={adjustment.amount} onChange={e => setAdjustment({ ...adjustment, amount: e.target.value })} /></label>
              : <p>Previewing the full unpaid balance: {revenueMoney(adjustment.maximum)}.</p>}
              <label>Reason for this adjustment<input required maxLength={500} value={adjustment.reason} onChange={e => setAdjustment({ ...adjustment, reason: e.target.value })} /></label></div>
            <p className={styles.help}>Use $0 to exclude this installment. The excluded dollars stay excluded after balance refreshes; payments reduce the counted amount, never below $0. The counted amount will not increase above this approval. A changed fund, due date, or scheduled amount requires another look.</p>
            <RevenueChangePreview change={{ kind: "pledge", ...adjustment }} unavailable={error ? "Reload saved pledge status, then reopen this edit before relying on the preview." : null} />
            {adjustment.revision !== data.revision && <p role="status">Saved installments changed. Cancel and reopen this adjustment to review the current amounts.</p>}
            <div className={styles.cashActions}><button className={styles.primary} disabled={adjustment.revision !== data.revision || !adjustment.reason.trim()}>{adjustment.operation === "adjust" ? "Save counted amount" : "Save full unpaid balance"}</button>
              {adjustment.hasAdjustment && <button type="button" onClick={() => setAdjustment({ ...adjustment, operation: adjustment.operation === "adjust" ? "reset-adjustment" : "adjust" })}>{adjustment.operation === "adjust" ? "Preview full unpaid balance" : "Keep adjusted amount"}</button>}
              <button type="button" onClick={() => setAdjustment(null)}>Cancel adjustment</button></div>
          </fieldset></form>}
        {!data.rows.length && <p>No unpaid installments{appliedSearch ? " match this search" : " were returned for this fiscal year"}.</p>}
        <div className={styles.pledgePagination}><button disabled={busy || automatic || editingEntry || data.page <= 1} onClick={() => command("reload", { page: data.page - 1 })}>Previous installments</button>
          <span>Page {data.page} of {data.pages}</span><button disabled={busy || automatic || editingEntry || data.page >= data.pages} onClick={() => command("reload", { page: data.page + 1 })}>Next installments</button></div>
        <p>{snapshot.checkedPledges} pledges verified against NXT schedules; {snapshot.settledCount} settled installments excluded. {snapshot.duplicateRows} repeated query rows counted once; {snapshot.outsidePeriodRows} rows outside this fiscal year excluded.</p>
      </details>}
      {data.canManage && setup && <div hidden={!sourceMode} className={styles.setup} id="budget-pledge-source"><h3>Pledge installment source</h3>
        <p>{draft.queryName} (31076)</p><button disabled={busy} onClick={() => command("fields")}>Reload pledge query fields</button>
        <form onSubmit={e => { e.preventDefault(); command("refresh", { input: draft }); }}><fieldset disabled={busy}><legend>Check the suggested fields</legend>
          <div className={styles.formGrid}>{Object.entries(PLEDGE_COLUMNS).map(([key, label]) => <label key={key}>{label}<select required disabled={!fields} value={draft.columns[key] || ""}
            onChange={e => setDraft({ ...draft, confirmed: false, columns: { ...draft.columns, [key]: e.target.value } })}>
            <option value="">Choose a query field</option>{!fields && draft.columns[key] && <option value={draft.columns[key]}>{draft.columns[key]}</option>}
            {(fields || []).map(field => <option key={field} value={field}>{field}</option>)}</select></label>)}</div>
          <p className={styles.help}>Map Installment Amount Due to the scheduled amount. The app reads each pledge's NXT schedule to find the actual unpaid balance and unique installment IDs. It will not guess balances or divide a multi-fund pledge.</p>
          <label className={styles.check}><input type="checkbox" checked={draft.confirmed} onChange={e => setDraft({ ...draft, confirmed: e.target.checked })} />
            This query identifies budget-relieving pledge installments for {period.label}, with the primary donor and one fund per pledge. These pledged amounts are separate from cash already received.</label>
          <button className={styles.primary} disabled={!fields || !draft.confirmed || Object.keys(PLEDGE_COLUMNS).some(key => !draft.columns[key])}>Save and refresh pledge installments</button>
        </fieldset></form></div>}
      {busy && <p role="status">Working with the shared reporting account. Saved cash and campaign totals are unchanged.</p>}
    </>}
  </section>;
}
