import { revenueMoney } from "@/utils/fyRevenueGoals";
import { unrestrictedGoalProgress } from "@/utils/unrestrictedGoalProgress";
import styles from "./revenue.module.css";

const percent = value => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value)}%`;
const labels = { received: "Received", savings: "Realized operating savings", expected: "Expected", unclassified: "Needs review", remaining: "To go" };

export default function UnrestrictedGoalProgress({ config, goal }) {
  const breakdown = unrestrictedGoalProgress(config.cents, goal);
  if (!breakdown) return <p className={styles.help}>The progress breakdown is unavailable. Review the saved totals below.</p>;
  const visible = breakdown.amounts.filter(item => item.key !== "unclassified" || goal.manual.unclassifiedCount > 0);
  const description = visible.map(item => `${labels[item.key]}: ${revenueMoney(item.cents)}`).join("; ");
  return <div className={styles.segmentedProgress}>
    <div className={styles.segmentedTrack} role="progressbar" aria-label="Unrestricted revenue goal progress"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={breakdown.progress}
      aria-valuetext={`${percent(breakdown.percent)} of goal; ${revenueMoney(goal.totalCents)} counted toward ${revenueMoney(config.cents)}. ${description}. Expected includes manual contributions only.`}>
      {breakdown.segments.filter(item => item.width > 0).map(item => <span key={item.key} data-status={item.key} aria-hidden="true" style={{ width: `${item.width}%` }} />)}
    </div>
    <p className={styles.progressCaption}><strong>{percent(breakdown.percent)} counted toward goal</strong><span>Goal: {revenueMoney(config.cents)}</span></p>
    <dl className={styles.progressLegend} aria-label={goal.operatingSavingsCents > 0 ? "Funding and savings counted toward goal" : "Receipt status of cash counted toward goal"}>
      {visible.map(item => <div key={item.key} data-status={item.key}>
        <dt><span className={styles.progressSwatch} data-status={item.key} aria-hidden="true" />{labels[item.key]}</dt>
        <dd><span>{revenueMoney(item.cents)}</span>
          <small>{percent(item.cents / config.cents * 100)} of goal{item.key === "expected" ? " / manual contributions" : ""}</small>
        </dd>
      </div>)}
    </dl>
    <p className={styles.help}>This bar matches the headline total{goal.operatingSavingsCents > 0 && ", with realized savings shown separately from received cash"}. Expected includes manual contributions only; pledge installments and expected savings stay in the separate projection below.</p>
    {breakdown.netOnly && <p className={styles.help}>Received includes a negative adjustment. The bar shows net progress instead of colored receipt segments; the exact amounts are listed above.</p>}
    {goal.aboveGoalCents > 0 && <p className={styles.help}>The bar stops at the annual goal, with received cash counted first. The amounts above include the full surplus.</p>}
    {goal.manual.unclassifiedCount > 0 && <p className={styles.help}>Needs review is still counted toward the goal, but is not labeled received or expected. <a href="#manual-cash-heading">Choose Received or Expected for each item.</a></p>}
  </div>;
}
