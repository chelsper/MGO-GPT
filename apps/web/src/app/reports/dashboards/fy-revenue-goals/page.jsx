"use client";
import { useEffect, useRef, useState } from "react";
import SharedReportHeader from "@/app/reports/SharedReportHeader";
import { DEFAULT_PROJECTION, FY_REVENUE_KEY, FY_REVENUE_TITLE, FY_REVENUE_QUERY_ID, FY_REVENUE_QUERY_NAME, PROJECTION_LABEL, REVENUE_LABEL, revenueMoney } from "@/utils/fyRevenueGoals";
import styles from "./revenue.module.css";
import BudgetCashPanel from "./BudgetCashPanel";
import UnrestrictedGoalSummary from "./UnrestrictedGoalSummary";
import BudgetPledgePanel from "./BudgetPledgePanel";
import ManualCashPanel from "./ManualCashPanel";
import ManualSavingsPanel from "./ManualSavingsPanel";
import ContingencyFundingPanel from "./ContingencyFundingPanel";
import OpportunityInstallmentsPanel from "./OpportunityInstallmentsPanel";
import { refreshRevenueSources } from "@/utils/refreshRevenueSources";
import useRevenueView, { REVENUE_VIEWS } from "./useRevenueView";
import SamePeriodPanel, { SamePeriodTotals } from "./SamePeriodPanel";
import { samePeriodEstimates, easternRevenueDay } from "@/utils/fySamePeriod";
import RevenuePdfExport from "./RevenuePdfExport";
import RevenueAttention from "./RevenueAttention";
import RevenuePlanningInsights from "./RevenuePlanningInsights";
import GoalSettings from "./GoalSettings";
import RevenueExcelExport from "./RevenueExcelExport";
import useSavedRevenueSync from "./useSavedRevenueSync";
import { RevenuePreviewContext } from "./RevenueChangePreview";
import ForecastOverlapPanel from "./ForecastOverlapPanel";
import { applyForecastOverlaps } from "@/utils/revenueForecastOverlaps";
import ComparisonPercentageSettings from "./ComparisonPercentageSettings";

const API = "/api/reports/fy-revenue-goals";
const initial = { queryId: FY_REVENUE_QUERY_ID, queryName: FY_REVENUE_QUERY_NAME, columns: { giftId: "", amount: "" }, projection: DEFAULT_PROJECTION, confirmed: false };
async function request(options) {
  const response = await fetch(API, { cache: "no-store", ...options });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || "The dashboard could not be loaded. Please try again."), { status: response.status });
  return data;
}

export default function FYRevenueGoalsPage() {
  const [data, setData] = useState(null), [error, setError] = useState("");
  const [draft, setDraft] = useState(initial), [fields, setFields] = useState(null);
  const [busy, setBusy] = useState(false), [setup, setSetup] = useState(null);
  const [cashData, setCashData] = useState(null);
  const [impactEditing, setImpactEditing] = useState(false);
  const [samePeriodData, setSamePeriodData] = useState(undefined), [comparisonBlocked, setComparisonBlocked] = useState({});
  const [today, setToday] = useState(() => new Date());
  const [pledgeData, setPledgeData] = useState(null);
  const [allBusy, setAllBusy] = useState(false), [allProgress, setAllProgress] = useState(""), [allResults, setAllResults] = useState(null);
  const [cashRefreshResult, setCashRefreshResult] = useState(null), [pledgeRefreshResult, setPledgeRefreshResult] = useState(null);
  const [cashBlocked, setCashBlocked] = useState(true), [pledgeBlocked, setPledgeBlocked] = useState(true), [manualBlocked, setManualBlocked] = useState(false);
  const [savingsBlocked, setSavingsBlocked] = useState(false);
  const [contingencyBlocked, setContingencyBlocked] = useState(false);
  const [goalsBlocked, setGoalsBlocked] = useState(false);
  const [overlapBlocked, setOverlapBlocked] = useState(false);
  const [percentagesBlocked, setPercentagesBlocked] = useState(false);
  const [opportunityForecast, setOpportunityForecast] = useState(null), [opportunityBlocked, setOpportunityBlocked] = useState(true);
  const [opportunityRefreshResult, setOpportunityRefreshResult] = useState(null);
  const [cashEditing, setCashEditing] = useState(false), [pledgeEditing, setPledgeEditing] = useState(false);
  const [pledgeAdjusting, setPledgeAdjusting] = useState(false), [opportunityEditing, setOpportunityEditing] = useState(false);
  const { view, navigate, followSection } = useRevenueView(data?.canManage, Boolean(data));
  const managing = view === "manage" && Boolean(data?.canManage);
  const allActive = useRef(null), allWorking = useRef(false);
  const active = useRef(null);
  useEffect(() => {
    const controller = new AbortController(); active.current = controller;
    request({ signal: controller.signal }).then(result => {
      setData(result); setDraft(result.source || initial); setSamePeriodData(result.samePeriod);
    }).catch(e => { if (e.name !== "AbortError") setError(e.message); });
    return () => { active.current?.abort(); allActive.current?.abort(); };
  }, []);
  useEffect(() => {
    const checkDay = () => setToday(previous => easternRevenueDay(previous) === easternRevenueDay() ? previous : new Date());
    const timer = setInterval(checkDay, 60000);
    document.addEventListener("visibilitychange", checkDay);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", checkDay); };
  }, []);
  function comparisonChanged(kind, result) { setSamePeriodData(previous => ({ ...previous, [kind]: result })); }
  function comparisonBlocking(kind, blocked) { setComparisonBlocked(previous => previous[kind] === blocked ? previous : { ...previous, [kind]: blocked }); }
  const comparison = samePeriodEstimates(samePeriodData, today, cashData?.source?.fundNames?.impact || data?.goal?.salaryGoal?.fundName);
  const overlap = applyForecastOverlaps(data?.goal, comparison, opportunityForecast);
  async function command(operation, source) {
    if (busy || allWorking.current || savedSync.busy) return;
    setBusy(true); setError("");
    const controller = new AbortController(); active.current = controller;
    const savingsAtStart = data?.savings;
    const contingencyAtStart = data?.contingency;
    const goalAtStart = data?.goal;
    // A source response must not replace a savings edit completed during its request.
    const acceptData = result => setData(previous => ({ ...result,
      ...(previous && previous.savings !== savingsAtStart ? { savings: previous.savings, savingsError: previous.savingsError } : {}),
      ...(previous && previous.contingency !== contingencyAtStart ? { contingency: previous.contingency, contingencyError: previous.contingencyError } : {}),
      ...(previous && previous.goal !== goalAtStart ? { goal: previous.goal } : {}) }));
    try {
      if (operation === "reload") {
        const result = await request({ signal: controller.signal });
        acceptData(result); // Keep any unsaved mapping draft so recovery does not discard edits.
        if (!data) setSamePeriodData(result.samePeriod);
        return;
      }
      const result = await request({ method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, ...(operation === "refresh" ? { revision: data.revision, input: source } : {}) }) });
      if (operation === "fields") {
        setFields(result.fields);
        setDraft(previous => ({ ...previous, queryName: result.queryName, confirmed: false,
          columns: Object.fromEntries(["giftId", "amount"].map(key => [key, result.fields.includes(previous.columns[key]) ? previous.columns[key] : result.suggested[key]])) }));
      } else {
        acceptData(result); setDraft(result.source); setSetup(false);
      }
    } catch (e) {
      if (e.name !== "AbortError") {
        setError(e.message);
        if ([401, 403].includes(e.status)) { setData(null); setCashData(null); setPledgeData(null); setFields(null); setDraft(initial); }
      }
    }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  const snapshot = data?.snapshot;
  const editing = Boolean(data?.canManage && (setup ?? !data?.source));
  const unsaved = Boolean(data?.source && JSON.stringify(draft) !== JSON.stringify(data.source));
  const comparisonWorking = Object.values(comparisonBlocked).some(Boolean);
  const refreshBlocked = busy || editing || unsaved || cashBlocked || pledgeBlocked || manualBlocked || savingsBlocked || contingencyBlocked || goalsBlocked || overlapBlocked || percentagesBlocked || opportunityBlocked || comparisonWorking;
  const savedSync = useSavedRevenueSync({ enabled: Boolean(data), blocked: refreshBlocked || allBusy,
    onData: ([revenue, cash, pledges, opportunities]) => {
      setError(""); setData(revenue); setDraft(revenue.source || initial); setSamePeriodData(revenue.samePeriod);
      setCashData(cash); setCashRefreshResult(cash); setPledgeData(pledges); setPledgeRefreshResult(pledges);
      setOpportunityForecast(opportunities.forecast); setOpportunityRefreshResult(opportunities);
    },
    onAccessLost: () => {
      setError("Please sign in again or ask your administrator to check report access.");
      setData(null); setCashData(null); setPledgeData(null); setSamePeriodData(undefined); setOpportunityForecast(null);
      setComparisonBlocked({});
      setCashBlocked(true); setPledgeBlocked(true); setOpportunityBlocked(true);
      setCashRefreshResult(null); setPledgeRefreshResult(null); setOpportunityRefreshResult(null);
    },
  });
  async function refreshAll() {
    if (allWorking.current || refreshBlocked || savedSync.busy || !data?.canManage) return;
    allWorking.current = true; setAllBusy(true); setAllResults(null); setError("");
    const controller = new AbortController(); allActive.current = controller;
    try {
      const results = await refreshRevenueSources({ signal: controller.signal,
        onProgress: progress => setAllProgress(progress.message),
        onData: (key, result) => {
          if (key === "reinvestment") { setData(result); setDraft(result.source || initial); }
          if (key === "cash") { setCashData(result); setCashRefreshResult(result); }
          if (key === "pledges") { setPledgeData(result); setPledgeRefreshResult(result); }
          if (key === "comparisonTax") comparisonChanged("tax", result);
          if (key === "comparisonCash") comparisonChanged("cash", result);
        },
      });
      setAllResults(results);
    } catch (e) {
      if (e.name !== "AbortError") {
        setError(e.message);
        if ([401, 403].includes(e.status)) {
          setData(null); setCashData(null); setPledgeData(null); setDraft(initial); setFields(null);
          setCashRefreshResult(null); setPledgeRefreshResult(null);
        }
      }
    } finally {
      allWorking.current = false;
      if (!controller.signal.aborted) { setAllBusy(false); setAllProgress(""); }
    }
  }
  const mode = data?.source?.projection || DEFAULT_PROJECTION;
  const formula = mode === "remaining" ? "Eligible gifts received minus 10% (90% remaining)" : "Eligible gifts received multiplied by 10% (amount set aside)";
  return <main className={styles.page} onClick={followSection}><div className={styles.content}>
    <SharedReportHeader compact activeReportKey={FY_REVENUE_KEY} reportSection="dashboards"
      title={FY_REVENUE_TITLE} description="See what is counted, pledged, and projected toward the P&L and campaign goals."
      dashboardSwitchDisabled={busy || allBusy || savedSync.busy} action={data?.canManage && <button disabled={busy || allBusy || savedSync.busy} aria-expanded={editing && view === "funding"} aria-controls="revenue-source" onClick={() => { setSetup(view === "funding" ? !editing : true); navigate("revenue-source"); }}>Manage source</button>} />
    {error && <div role="alert" className={styles.error}>{error} <button disabled={busy} onClick={() => command("reload")}>Reload saved totals</button></div>}
    {!data ? <p role="status">{error ? "Dashboard unavailable." : "Loading saved totals..."}</p> : <>
      <nav className={styles.viewNav} aria-label="FY Revenue Goals views">
        {REVENUE_VIEWS.filter(item => item.key !== "manage" || data.canManage).map(item => <a key={item.key}
          href={`#revenue-${item.key}`} aria-current={view === item.key ? "page" : undefined}>{item.label}</a>)}
      </nav>
      <RevenuePdfExport sources={{ data, cashData, pledgeData, opportunityForecast, samePeriodData }} disabled={allBusy || refreshBlocked || savedSync.busy} />
      <RevenueExcelExport disabled={allBusy || refreshBlocked || savedSync.busy} />
      <div className={styles.savedSync}>
        {!error && <button disabled={allBusy || refreshBlocked || savedSync.busy} onClick={savedSync.reload}>{savedSync.busy ? "Checking saved changes..." : "Reload saved totals"}</button>}
        <p className={styles.help} role="status">{savedSync.pending && refreshBlocked ? "Saved changes will reload after you finish or cancel your edit." : savedSync.message || "Saved goals and entries reload when you return to this tab. To pull new NXT gifts and payments, use Refresh all dashboard sources."}</p>
      </div>
      <div hidden={view !== "overview"}>
      <h2 id="revenue-overview" className={styles.viewHeading}>Overview</h2>
      <p className={styles.help}>Your two goals at a glance. <a href="#revenue-funding">Review funding details</a> for the amounts, names, and source dates behind these totals.</p>
      <UnrestrictedGoalSummary config={data.goal} savings={data.savings ?? null} contingency={data.contingency} reinvestmentSnapshot={snapshot} cashSnapshot={cashData?.snapshot} cashFundNames={cashData?.source?.fundNames} pledgeSnapshot={pledgeData?.snapshot} opportunityForecast={opportunityForecast} comparison={comparison} now={today} />
      <RevenueAttention sources={{ data, cashData, pledgeData, opportunityForecast, comparison }} now={today} canManage={data.canManage}
        checking={allBusy || busy || (!cashData && cashBlocked) || (!pledgeData && pledgeBlocked) || (!opportunityForecast && opportunityBlocked)} />
      <RevenuePlanningInsights sources={{ data, cashData, pledgeData, opportunityForecast, samePeriodData }} now={today}
        checking={allBusy || busy || (!pledgeData && pledgeBlocked) || (!opportunityForecast && opportunityBlocked)} />
      {comparison && <section aria-label="FY26-based estimates"><h2>Projected Giving for the Rest of FY27</h2><SamePeriodTotals comparison={overlap.comparison} config={data.goal} /><a href="#same-period-heading">Review comparison sources</a></section>}
      </div>
      {data.canManage && <div className={styles.openWork} aria-live="polite">
        {impactEditing && <p>An Impact Fund payment is open. <a href="#budget-cash-heading">Return to cash received</a> to save or cancel the split.</p>}
        {(manualBlocked || savingsBlocked || contingencyBlocked || goalsBlocked || overlapBlocked || percentagesBlocked || pledgeAdjusting || opportunityEditing) && <p>An entry is open or being saved. Your work is kept when switching views. <a href="#revenue-manage">Return to Manage Entries</a> to finish or cancel it.</p>}
        {(editing || unsaved || cashEditing || pledgeEditing || comparisonWorking) && <p>Source settings are open or have unsaved changes. <a href="#revenue-funding">Return to Funding Details</a> to finish them before refreshing all sources.</p>}
      </div>}
      {data.canManage && <section className={styles.refreshAll} aria-label="Refresh dashboard sources">
        <div className={styles.cashHeader}><div><h2>Keep dashboard totals current</h2>
          <p>Refresh re-investment, budget-relieving cash, pledge installments, and both FY26 comparison sources together. Manual cash entries stay unchanged. Nothing is written to NXT.</p></div>
          <button className={styles.primary} disabled={allBusy || refreshBlocked || savedSync.busy} onClick={refreshAll}>
            {allBusy ? "Refreshing dashboard sources..." : "Refresh all dashboard sources"}</button></div>
        {refreshBlocked && !allBusy && <p className={styles.help}>Finish current work and close source settings or edit forms before refreshing all sources.</p>}
        {allBusy && <p role="status">{allProgress} Keep this page open until the checks finish. Saved totals stay visible.</p>}
        {allResults && <div role="status"><strong>{allResults.every(result => result.status === "updated")
          ? "All dashboard sources updated." : `${allResults.filter(result => result.status === "updated").length} of ${allResults.length} sources updated. Review the details below.`}</strong>
          <ul>{allResults.map(result => <li key={result.key}><strong>{result.label}</strong> (query {result.queryId}): {result.message}</li>)}</ul>
          {allResults.some(result => ["error", "attention"].includes(result.status)) && <p>Sources may have different refresh dates. Check those dates before using the combined goal projection.</p>}
        </div>}
      </section>}
      {/* Keep every data panel mounted: navigation must not reset drafts or refetch sources. */}
      <div hidden={view === "overview"}>
      <h2 id={managing ? "revenue-manage" : "revenue-funding"} className={styles.viewHeading}>{managing ? "Manage Entries" : "Funding Details"}</h2>
      <p className={styles.help}>{managing
        ? "Add or update Finance-approved funding, savings, and contingency funding; adjust pledges and review opportunity forecasts and change history."
        : "See what makes up each goal, including received funding and projected amounts."}
        {!managing && data.canManage && <> To make changes, open <a href="#revenue-manage">Manage Entries</a>.</>}</p>
      <fieldset className={styles.refreshLock} disabled={allBusy || savedSync.busy}>
      <RevenuePreviewContext.Provider value={{ config: data.goal, savings: data.savings ?? null, reinvestmentSnapshot: snapshot,
        cashSnapshot: cashData?.snapshot, cashFundNames: cashData?.source?.fundNames, pledgeData, opportunityForecast, comparison, now: today }}>
      <div hidden={managing}>
      <div className={styles.status}><p>{snapshot ? `Re-investment last refreshed ${new Date(snapshot.refreshedAt).toLocaleString()}` : "Ready to connect your first revenue source."}</p>
        {data.canManage && data.source && <button disabled={busy || unsaved} onClick={() => command("refresh", data.source)}>{busy ? "Working..." : "Refresh re-investment totals"}</button>}</div>
      <section id="reinvestment-totals" aria-label="Gift re-investment totals" className={styles.metrics} aria-busy={busy}>
        <article className={styles.metric}><p className={styles.eyebrow}>ELIGIBLE REVENUE</p><h2>{REVENUE_LABEL}</h2>
          <strong className={styles.amount}>{revenueMoney(snapshot?.receivedCents)}</strong>
          <p>{snapshot ? `${snapshot.giftCount.toLocaleString()} distinct gifts` : "Connect and refresh query 31074 to show this total."}</p></article>
        <article className={`${styles.metric} ${styles.projection}`}><p className={styles.eyebrow}>PROJECTED RE-INVESTMENT</p><h2>{PROJECTION_LABEL}</h2>
          <strong className={styles.amount}>{revenueMoney(snapshot?.projectedCents)}</strong><p>{formula}.</p></article>
      </section>
      <p className={styles.basis}>Gift eligibility and the fiscal period follow query 31074. This is a reporting calculation only; no gift amounts or other NXT records are changed.
        {data.goal?.salaryGoal?.includeReinvestment && " The 10% set-aside counts toward the campaign goal, not the P&L goal. Choosing the 90% display below does not change that allocation."}</p>
      {snapshot && <details className={styles.details}><summary>How these totals are calculated</summary>
        <p>Source: {data.source.queryName} (31074). Each gift system record ID is counted once, using its mapped whole-gift amount.</p>
        <p>{snapshot.rawRows.toLocaleString()} query rows checked; {snapshot.duplicateRows.toLocaleString()} repeated gift rows counted only once. Conflicting gift amounts stop the refresh rather than publishing an unreliable total.</p>
        <p>{formula}. The 10% amount is rounded to cents after totaling all gifts.</p>
      </details>}
      {data.canManage && editing && <section className={styles.setup} id="revenue-source" aria-labelledby="source-heading">
        <h2 id="source-heading">Gift re-investment source</h2><p><strong>{FY_REVENUE_QUERY_NAME}</strong><br />Saved Gift query 31074</p>
        <button disabled={busy} onClick={() => command("fields")}>{busy ? "Working..." : "Load query fields"}</button>
        <p className={styles.help}>Reads the output field names only. Choose the gift's internal system record ID and the full amount received for each gift, not a fund split or pledge balance.</p>
        <form onSubmit={e => { e.preventDefault(); command("refresh", draft); }}>
          <fieldset disabled={busy}><legend>Source fields and calculation</legend><div className={styles.formGrid}>
            {[["giftId", "Gift system record ID"], ["amount", "Whole-gift received amount"]].map(([key, label]) => <label key={key}>{label}
              <select required disabled={!fields} value={draft.columns[key]} onChange={e => setDraft({ ...draft, confirmed: false, columns: { ...draft.columns, [key]: e.target.value } })}>
                <option value="">Choose a query field</option>{!fields && draft.columns[key] && <option value={draft.columns[key]}>{draft.columns[key]}</option>}
                {(fields || []).map(name => <option key={name} value={name}>{name}</option>)}</select></label>)}
          </div><label>Projected re-investment calculation<select value={draft.projection} onChange={e => setDraft({ ...draft, projection: e.target.value, confirmed: false })}>
            <option value="set_aside">The 10% set aside for re-investment</option><option value="remaining">Amount remaining after taking out 10% (90%)</option>
          </select></label>
          <label className={styles.check}><input type="checkbox" checked={draft.confirmed} onChange={e => setDraft({ ...draft, confirmed: e.target.checked })} />
            This query contains received gifts for the intended fiscal period, not unpaid pledges or other commitments. The mapped amount is the whole-gift amount.</label>
          <button className={styles.primary} disabled={!draft.confirmed || !draft.columns.giftId || !draft.columns.amount || !fields} type="submit">Save source and refresh totals</button>
          </fieldset>
        </form><p className={styles.help}>The previous successful totals stay visible while refreshing. Source settings and new totals are saved together only after all rows pass validation. Manage viewers in <a href="/report-configurations">Report configurations</a>.</p>
      </section>}
      {busy && <p role="status">Working with the shared reporting account. Previous totals stay visible; no NXT gifts are changed.</p>}
      <BudgetCashPanel goalConfig={data.goal} savings={data.savings ?? null} reinvestmentSnapshot={snapshot} onDataChange={setCashData} refreshResult={cashRefreshResult} onRefreshBlockedChange={setCashBlocked} onEditingChange={setCashEditing} onImpactEditingChange={setImpactEditing} />
      <SamePeriodPanel states={samePeriodData} comparison={overlap.comparison} config={data.goal} canManage={data.canManage} disabled={busy || allBusy} now={today} onData={comparisonChanged} onBlocked={comparisonBlocking}
        onAccessLost={message => { setError(message); setData(null); setCashData(null); setPledgeData(null); setSamePeriodData(undefined); }} />
      </div>
      <ManualCashPanel config={data.goal} canManage={data.canManage} managementMode={managing} onRefreshBlockedChange={setManualBlocked} onChange={goal => setData(previous => previous ? { ...previous, goal } : previous)} />
      <ForecastOverlapPanel config={data.goal} comparison={comparison} opportunityForecast={opportunityForecast} canEdit={data.canEditGoals} managementMode={managing}
        onBlocked={setOverlapBlocked} onChange={goal => setData(previous => previous ? { ...previous, goal } : previous)} />
      <ComparisonPercentageSettings config={data.goal} canEdit={data.canEditGoals} managementMode={managing} onBlocked={setPercentagesBlocked}
        onChange={goal => setData(previous => previous ? { ...previous, goal } : previous)} />
      <div hidden={!managing}><GoalSettings config={data.goal} canEdit={data.canEditGoals} onBlocked={setGoalsBlocked}
        onChange={goal => setData(previous => previous ? { ...previous, goal } : previous)} /></div>
      <ManualSavingsPanel savings={data.savings} loadError={data.savingsError} canManage={data.canManage} managementMode={managing} onRefreshBlockedChange={setSavingsBlocked}
        onChange={savings => setData(previous => previous ? { ...previous, savings, savingsError: "" } : previous)} />
      <ContingencyFundingPanel contingency={data.contingency} loadError={data.contingencyError} canManage={data.canManage} managementMode={managing} onRefreshBlockedChange={setContingencyBlocked}
        onChange={contingency => setData(previous => previous ? { ...previous, contingency, contingencyError: "" } : previous)} />
      <BudgetPledgePanel goalConfig={data.goal} managementMode={managing} sourceMode={!managing} onDataChange={setPledgeData} refreshResult={pledgeRefreshResult} onRefreshBlockedChange={setPledgeBlocked} onSourceEditingChange={setPledgeEditing} onEntryEditingChange={setPledgeAdjusting} />
      </RevenuePreviewContext.Provider>
      <OpportunityInstallmentsPanel managementMode={managing} pledgeRevision={pledgeData?.revision} refreshResult={opportunityRefreshResult} onChange={setOpportunityForecast} onRefreshBlockedChange={setOpportunityBlocked} onEditingChange={setOpportunityEditing} />
      </fieldset>
      </div>
    </>}
  </div></main>;
}
