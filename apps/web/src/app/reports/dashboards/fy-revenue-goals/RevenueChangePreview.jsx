import { createContext, useContext, useId } from "react";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { revenueChangePreview } from "@/utils/revenueChangePreview";
import styles from "./revenue.module.css";

export const RevenuePreviewContext = createContext(null);
const amount = value => Number.isSafeInteger(value) ? revenueMoney(value) : "Awaiting source";
function difference(before, after) {
  if (![before, after].every(Number.isSafeInteger)) return "Comparison unavailable";
  const delta = BigInt(after) - BigInt(before);
  if (delta === 0n) return "No change";
  const value = Number(delta < 0n ? -delta : delta);
  return Number.isSafeInteger(value) ? `${delta > 0n ? "Increase" : "Decrease"} of ${revenueMoney(value)}` : "Comparison unavailable";
}
const rows = [
  ["targetCents", "Annual goal"], ["coveredCents", "Counted + pledged"],
  ["remainingCents", "Remaining after pledges"], ["aboveGoalCents", "Above goal after pledges"],
  ["barCents", "Bar total, including expected savings"], ["projectedCents", "Expected year-end total"],
];

export default function RevenueChangePreview({ change, unavailable }) {
  const sources = useContext(RevenuePreviewContext), id = useId();
  if (!sources) return null;
  const result = unavailable ? { error: unavailable } : revenueChangePreview(sources, change);
  return <section className={styles.changePreview} aria-labelledby={id} data-revenue-preview={change.kind}>
    <h3 id={id}>Before you save</h3>
    <p className={styles.help}>Preview only. Compares this edit with the latest saved report; other unsaved edits are not included. Nothing changes until you save.</p>
    {result.error ? <p role="status">{result.error}</p> : <>
      {result.warning && <p className={styles.goalNotice} role="status">{result.warning}</p>}
      <div className={styles.previewGoals} aria-live="polite" aria-atomic="true">
        {[["unrestricted", "Unrestricted revenue goal"], ["salary", "Campaign funding goal"]].map(([key, title]) => {
          const before = result.current[key], after = result.proposed[key];
          const table = values => <dl>{values.filter(([field]) => field !== "aboveGoalCents" || before[field] > 0 || after[field] > 0).map(([field, label]) =>
            <div key={field} data-preview-metric={field} className={styles.previewMetric}><dt>{label}</dt><dd>
              <span><small>Saved</small>{amount(before[field])}</span><span><small>After saving</small><strong>{amount(after[field])}</strong></span>
              <small className={styles.previewDelta}>{difference(before[field], after[field])}</small>
            </dd></div>)}</dl>;
          return <article key={key} aria-label={`${title} preview`}><h4>{title}</h4>{(change.kind === "percentages" || ["plan", "reset-plan"].includes(change.operation))
            ? table([["conservativeCents", "Conservative year-end"], ["projectedCents", "Expected year-end"], ["highEndCents", "High-end year-end"]]) : <>
              {table(rows)}
              {key === "salary" && table([["operatingSupportCents", "May need operating-budget support"]])}
              <details><summary>Conservative and high-end totals</summary>{table([["conservativeCents", "Conservative year-end"], ["highEndCents", "High-end year-end"]])}</details>
            </>}
          </article>;
        })}
      </div>
      <p className={styles.help}>{change.kind === "percentages" ? "The annual goals, Counted + pledged headline, and Expected totals stay unchanged. Scenario allocations between goals may shift; source amounts are not edited. Missing sources are not treated as zero." : "Counted + pledged includes unpaid pledge installments, not just received cash. Expected savings appear in the bar and year-end forecast. Automatic Impact Fund allocations may shift between goals. Missing sources are not treated as zero."}</p>
    </>}
  </section>;
}
