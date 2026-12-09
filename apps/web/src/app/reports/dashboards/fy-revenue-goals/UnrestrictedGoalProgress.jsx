import { revenueMoney } from "@/utils/fyRevenueGoals";
import { unrestrictedGoalProgress, UNRESTRICTED_PROGRESS_LABELS as labels } from "@/utils/unrestrictedGoalProgress";
import styles from "./revenue.module.css";

const percent = value => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value)}%`;

export default function UnrestrictedGoalProgress({ config, goal, coverage, expectedSavingsCents = 0 }) {
  const breakdown = unrestrictedGoalProgress(config.cents, goal, coverage, expectedSavingsCents);
  if (!breakdown) return <p className={styles.help}>The progress breakdown is unavailable. Review the saved totals below.</p>;
  const visible = breakdown.amounts.filter(item => item.cents !== 0);
  const description = visible.map(item => `${labels[item.key]}: ${revenueMoney(item.cents)}`).join("; ");
  const basis = expectedSavingsCents > 0 ? "including pledged funding and expected savings" : coverage ? "counted + pledged" : "counted toward goal";
  const total = (coverage?.totalCents ?? goal.totalCents) + expectedSavingsCents;
  return <div className={styles.segmentedProgress}>
    <div className={styles.segmentedTrack} role="progressbar" aria-label="Unrestricted revenue goal progress"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={breakdown.progress}
      aria-valuetext={`${percent(breakdown.percent)} of goal; ${revenueMoney(total)} ${!coverage && expectedSavingsCents === 0 ? "counted" : basis} toward ${revenueMoney(config.cents)}. ${description}. Prior-year funds are not new gifts received this year. Operating savings are costs avoided, not cash.${coverage ? " Pledged amounts are unpaid installments due this fiscal year." : ""}`}>
      {breakdown.segments.filter(item => item.width > 0).map(item => <span key={item.key} data-status={item.key} aria-hidden="true" style={{ width: `${item.width}%` }} />)}
    </div>
    <p className={styles.progressCaption}><strong>{percent(breakdown.percent)} {basis}</strong><span>Goal: {revenueMoney(config.cents)}</span></p>
    <dl className={styles.progressLegend} aria-label="Goal progress sources">
      {visible.map(item => <div key={item.key} data-status={item.key}>
        <dt><span className={styles.progressSwatch} data-status={item.key} aria-hidden="true" />{item.key === "remaining" && expectedSavingsCents > 0 ? "Remaining after expected savings" : labels[item.key]}</dt>
        <dd><span>{revenueMoney(item.cents)}</span>
          <small>{percent(item.cents / config.cents * 100)} of goal</small>
        </dd>
      </div>)}
    </dl>
    <p className={styles.help}>Prior-year funds are unused funding from earlier years. Other Current-Year Revenue is manually entered funding for this year, not new NXT gifts. Operating savings are costs avoided, not cash.</p>
    {expectedSavingsCents > 0 && <p className={styles.help}>The bar adds expected savings to counted and pledged funding. Expected savings are not yet realized and are not part of the Counted + pledged headline. They are included once in the year-end projection.</p>}
    {coverage && <p className={styles.help}>Pledged amounts are unpaid installments due this fiscal year, after adjustments and campaign funding allocation. They are not received cash.</p>}
    {breakdown.netOnly && <p className={styles.help}>This-year cash includes a negative adjustment. The bar shows net progress instead of colored source segments; the exact amounts are listed above.</p>}
    {goal.aboveGoalCents > 0 && <p className={styles.help}>The bar stops at the annual goal, with this-year cash counted first. The amounts above include the full surplus.</p>}
  </div>;
}
