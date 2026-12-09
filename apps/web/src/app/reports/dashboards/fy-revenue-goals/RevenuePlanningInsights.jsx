import { revenueMoney } from "@/utils/fyRevenueGoals";
import { revenueExportStamp } from "@/utils/revenueGoalExport";
import { revenueMonthlyOutlook } from "@/utils/revenueMonthlyOutlook";
import styles from "./revenue.module.css";

export default function RevenuePlanningInsights({ sources, now, checking }) {
  const { data, cashData, pledgeData, samePeriodData } = sources;
  const sourceRows = [
    ["Gift re-investment (10%)", data, "reinvestment-totals"],
    ["Budget-relieving cash before campaign funding allocation", cashData, "budget-cash-heading"],
    ["Countable pledge installments", pledgeData, "budget-pledge-heading"],
    ...(samePeriodData === undefined ? [] : [["Prior-year gift tax estimate", samePeriodData?.tax, "same-period-heading"],
      ["Prior-year budget cash estimate", samePeriodData?.cash, "same-period-heading"]]),
  ];
  const outlook = revenueMonthlyOutlook(sources, now);
  return <div className={styles.insights}>
    <details aria-labelledby="revenue-changes-heading"><summary id="revenue-changes-heading">What changed</summary>
      <p>Each source's latest successful refresh compared with its previous one. Different sources may cover different times. These changes are not additional cash and must not be added together.</p>
      {checking ? <p role="status">Checking saved information...</p> : <div className={styles.insightGrid}>{sourceRows.map(([label, state, target]) => {
        const saved = state?.lastRefreshChange;
        const change = saved?.to && saved.to === state?.snapshot?.refreshedAt ? saved : null;
        return <article key={label}><h3>{label}</h3>{change ? <>
          <dl><div><dt>Previous</dt><dd>{Number.isSafeInteger(change.beforeCents) ? revenueMoney(change.beforeCents) : "Not available"}</dd></div>
            <div><dt>At latest refresh</dt><dd>{revenueMoney(change.afterCents)}</dd></div>
            <div><dt>Change</dt><dd>{Number.isSafeInteger(change.deltaCents) ? `${change.deltaCents > 0 ? "+" : ""}${revenueMoney(change.deltaCents)}` : "Not comparable"}</dd></div></dl>
          <p>{revenueExportStamp(change.from)} to {revenueExportStamp(change.to)}.</p>
          {change.reason && <p>{change.reason}</p>}
          {change.window && <p>Both estimates use {change.window.startsOn} through {change.window.endsOn}. Today's moving estimate may differ.</p>}
        </> : <p>No saved comparison yet. One will be captured with the next successful refresh; no refresh is required just to use this report.</p>}
        <a href={`#${target}`}>View source details</a></article>;
      })}</div>}
      <p className={styles.help}>Manual entries, savings, and opportunity edits have their own change history in Manage Entries. Pledge edits after a refresh and daily comparison-window shifts are not new source refreshes. NXT query criteria can also affect the results.</p>
    </details>
    <details aria-labelledby="revenue-monthly-heading"><summary id="revenue-monthly-heading">Monthly outlook</summary>
      <p>Expected receipts and estimates for both goals, grouped by date before campaign funding allocation. Expected manual cash is already in the headline. This schedule is not additional funding or a guarantee of receipt.</p>
      {checking ? <p role="status">Checking saved information...</p> : <>
        {!!outlook.pending.length && <div role="status"><strong>Partial outlook: some sources need review.</strong><ul>{outlook.pending.map(note => <li key={note}>{note}</li>)}</ul></div>}
        {outlook.available && <div className={styles.insightGrid}>{outlook.months.map(month => <article key={month.key}><h3>{month.label}</h3>
          {month.past && <p className={styles.help}>Past expected month: confirm receipt or revise the timing.</p>}
          <dl>{month.lines.map(line => <div key={line.kind}><dt><a href={`#${line.target}`}>{line.label}</a></dt><dd>{revenueMoney(line.cents)}</dd></div>)}</dl>
          {!outlook.pending.length && <dl className={styles.monthTotals}><div><dt>Expected cash and estimates</dt><dd>{revenueMoney(month.cashCents)}</dd></div>
            <div><dt>Expected savings (not cash)</dt><dd>{revenueMoney(month.savingsCents)}</dd></div></dl>}
        </article>)}</div>}
        {outlook.available && !outlook.pending.length && !outlook.months.length && <p>No expected amounts are currently listed.</p>}
      </>}
      <p className={styles.help}>Annual opportunity amounts have no payment date and appear under Date not set. Prior-year estimates use the corresponding months, not promised receipt dates. Possible overlaps have not been deducted. Held pledge adjustments and opportunity amounts are excluded.</p>
    </details>
  </div>;
}
