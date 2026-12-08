import { useEffect, useRef, useState } from "react";
import styles from "./pipeline.module.css";

export default function NxtRefresh({ source, canRefresh, disabled, onChanged, onRunningChange }) {
  const [status, setStatus] = useState(source);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [clock, setClock] = useState(Date.now());
  const stop = useRef(false);
  const active = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stop.current = true; }; }, []);
  useEffect(() => { if (!active.current) setStatus(source); }, [source]);
  useEffect(() => {
    if (!status?.retryAt && !status?.busyUntil) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status?.retryAt, status?.busyUntil]);

  async function refresh(action) {
    if (active.current || disabled) return;
    active.current = true;
    stop.current = false;
    setRunning(true); onRunningChange?.(true); setError("");
    let shownPublication = status?.publishedAt;
    let shownNames = status?.namesUpdated || 0;
    try {
      do {
        const response = await fetch("/api/reports/opportunity-pipeline/refresh", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const next = await response.json().catch(() => null);
        if (!response.ok || !next || !["idle", "running", "paused", "complete"].includes(next.status)) {
          throw new Error(next?.error || "The refresh could not finish. Your saved report is unchanged. Reload status before resuming.");
        }
        if (!mounted.current) return;
        setStatus(next);
        if (next.accepted && next.status === "running" && next.opportunitiesPublished &&
            (next.publishedAt !== shownPublication || (next.namesUpdated || 0) - shownNames >= 40)) {
          await onChanged();
          shownPublication = next.publishedAt;
          shownNames = next.namesUpdated || 0;
        }
        if (!next.accepted || next.status !== "running") break;
        action = "continue";
        const waitMs = Math.max(1000, Math.min(5000, Date.parse(next.nextTurnAt || "") - Date.now() || 0));
        if (!stop.current) await new Promise(resolve => setTimeout(resolve, waitMs));
      } while (!stop.current && mounted.current);
      if (mounted.current) await onChanged();
    } catch (caught) {
      if (mounted.current) setError(caught.message);
    } finally {
      active.current = false;
      if (mounted.current) { setRunning(false); onRunningChange?.(false); }
    }
  }
  const waiting = Date.parse(status?.retryAt || "") > clock;
  const busy = status?.busyUntil ? Date.parse(status.busyUntil) > clock : status?.busy;
  const unfinished = ["running", "paused"].includes(status?.status);
  return <section className={styles.notice} aria-label="NXT refresh">
    <p>{status?.publishedAt ? status.publicationScope === "query"
      ? `Query prospects last refreshed ${new Date(status.publishedAt).toLocaleString("en-US")}. Other saved opportunities were not rechecked.`
      : `NXT report last refreshed ${new Date(status.publishedAt).toLocaleString("en-US")}.`
      : "Refresh from NXT to check for changed and newly created opportunities."}</p>
    {status?.publicationScope === "query" && status.globalCheckedAt && <p>Last pipeline-wide check: {new Date(status.globalCheckedAt).toLocaleString("en-US")}.</p>}
    <p>Reads NXT only, without changing portfolio assignments. The previous report stays visible until all opportunity pages are checked. Opportunity updates can then appear while donor-name checks finish.</p>
    <p>After the first full check, refreshes focus on new and changed opportunities. A full check is included when the previous full check is a week old.</p>
    <p>Saved donor names are reused for up to 30 days. Older names stay visible while they are checked again. You can pause and resume without losing progress.</p>
    {canRefresh && <div className={styles.actions}>
      {running ? <button className={styles.button} onClick={() => { stop.current = true; }}>Pause after this batch</button> : <>
        {!unfinished && <button className={styles.primary} disabled={disabled || busy} onClick={() => refresh("start")}>Refresh from NXT</button>}
        {unfinished && status.canResume && !status.restartRequired && <button className={styles.primary} disabled={disabled || busy || waiting} onClick={() => refresh("continue")}>Resume NXT refresh</button>}
        {unfinished && <button className={styles.button} disabled={disabled || busy || waiting} onClick={() => { if (window.confirm("Restart the NXT scan? The last complete report will stay available.")) refresh(status.mode === "query" ? "query" : "restart"); }}>Restart NXT refresh</button>}
      </>}
    </div>}
    {canRefresh && !running && <details>
      <summary>More refresh options</summary>
      <p>Use Pipeline Query -695249 to check each person's opportunities in NXT. People from the previous query are checked too, including anyone no longer on the list. Missing opportunities move to Needs FY / review, outside active totals. Other saved opportunities stay unchanged.</p>
      <button className={styles.button} disabled={disabled || busy || waiting} onClick={() => {
        if (!unfinished || window.confirm("Start a new query-prospect refresh instead of the unfinished scan? Your saved report stays available.")) refresh("query");
      }}>Refresh query prospects</button>
      <p>Deleted an opportunity in NXT? Use Check all opportunities to reconcile the entire pipeline. The regular new-and-changed refresh cannot detect every deletion.</p>
      <button className={styles.button} disabled={disabled || busy || waiting} onClick={() => {
        if (window.confirm("Check all opportunities in NXT? This takes longer; the saved report stays visible.")) refresh("full");
      }}>Check all opportunities</button>
    </details>}
    {disabled && canRefresh && <p>Finish or cancel your open edit before refreshing from NXT.</p>}
    {(running || unfinished || status?.status === "complete") && <p role="status">
      {status?.status === "complete" ? status.mode === "query"
        ? `Refresh complete: ${status.fetched} opportunities checked for ${status.queryConstituentCount} query prospects${status.queryRecheckedCount ? ` and ${status.queryRecheckedCount} ${status.queryRecheckedCount === 1 ? "person" : "people"} from the previous query` : ""}. Other saved opportunities are unchanged.`
        : status.mode === "incremental"
        ? status.fetched === 0 ? "Refresh complete: no new or changed opportunities found. Your saved report is unchanged."
          : `Refresh complete: ${status.fetched} new or changed opportunities checked. Other saved opportunities are unchanged.`
        : `Refresh complete: ${status.fetched} NXT opportunities checked.`
        : status?.phase === "query"
          ? `Preparing your query's prospect list. ${running ? "Your saved report stays available." : "Refresh paused; resume when ready."}`
        : status?.opportunitiesPublished
          ? `Opportunity updates are ready. ${status.namesRemaining} donor names ${running ? "left to check." : "left to check; resume when ready."}`
          : `${status?.fetched || 0} ${status?.mode === "incremental" ? "new or changed " : ""}opportunities read${status?.phase === "names" ? `; ${status.namesRemaining} constituent names remaining` : ""}. ${running ? "Refreshing..." : "Refresh paused; progress is saved."}`}
      {status?.missingNames > 0 ? ` Names are unavailable for ${status.missingNames} constituents.` : ""}
      {status?.missingOpportunities > 0 ? ` ${status.missingOpportunities} saved opportunities were not returned by NXT and are held in Needs FY / review, outside active totals.` : ""}
    </p>}
    {status?.message && <p role="status">{status.message}</p>}
    {waiting && <p>Try again after {new Date(status.retryAt).toLocaleTimeString("en-US")}.</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
