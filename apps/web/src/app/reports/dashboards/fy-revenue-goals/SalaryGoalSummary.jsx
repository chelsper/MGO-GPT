import { revenueMoney } from "@/utils/fyRevenueGoals";
import { SalaryProjectionReview } from "./ProjectionReview";
import { salaryGoalDisplay, revenuePledgedCoverage } from "@/utils/revenueGoalDisplay";
import styles from "./revenue.module.css";

export default function SalaryGoalSummary({ config, goal, expected, comparison }) {
  const salary = goal.salary;
  if (!salary) return null;
  const { counted, ready, projected } = salaryGoalDisplay(goal, expected);
  const coverage = revenuePledgedCoverage(config, goal, expected).salary;
  const hasSavings = salary.savingsCents > 0 || salary.expectedSavingsCents > 0;
  const progress = coverage ? coverage.totalCents / salary.targetCents * 100 : 0;
  const countedWidth = Math.min(100, Math.max(0, counted / salary.targetCents * 100));
  const pledgedWidth = coverage ? Math.min(100 - countedWidth, Math.max(0, coverage.pledgedCents / salary.targetCents * 100)) : 0;
  const percent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(progress);
  return <section className={`${styles.goalSummary} ${styles.salarySummary}`} aria-labelledby="salary-goal-heading">
    <header className={styles.goalHeader}><div><p className={styles.eyebrow}>{config.label} · ADDITIONAL GOAL</p>
      <h2 id="salary-goal-heading">Salary funding goal</h2>
      <p>Impact Fund cash{config.salaryGoal.includeReinvestment && ", the 10% gift re-investment"}{hasSavings && ", and realized salary savings"} support this goal first.</p>
    </div></header>
    <dl className={styles.goalTarget}><div><dt>Annual goal</dt><dd>{revenueMoney(salary.targetCents)}</dd></div></dl>
    <dl className={styles.goalMetrics}>
      <div><dt>Counted + pledged</dt><dd className={styles.goalTotal}>{coverage ? revenueMoney(coverage.totalCents) : <span className={styles.goalPending}>Awaiting pledge allocation</span>}</dd></div>
      <div><dt>Remaining after pledges</dt><dd>{coverage ? revenueMoney(coverage.remainingCents) : <span className={styles.goalPending}>Awaiting allocation</span>}</dd></div>
      <div><dt>Projected year-end total</dt><dd>{projected !== null ? revenueMoney(projected) : <span className={styles.goalPending}>Awaiting projection</span>}</dd></div>
    </dl>
    <dl className={styles.coverageBasis}><div><dt>Counted toward goal</dt><dd>{revenueMoney(ready ? counted : null)}</dd></div>
      <div><dt>Pledged toward this goal</dt><dd>{revenueMoney(coverage?.pledgedCents)}</dd></div></dl>
    {coverage && <div className={styles.segmentedProgress}>
      <div className={styles.segmentedTrack} role="progressbar" aria-label="Salary funding goal progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, progress))}
        aria-valuetext={`${percent}% of salary goal; ${revenueMoney(counted)} counted and ${revenueMoney(coverage.pledgedCents)} pledged toward ${revenueMoney(salary.targetCents)}. Pledged amounts are not received cash.`}>
        {counted < 0 ? <span data-status="net" aria-hidden="true" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} /> : <>
          <span data-status="cash" aria-hidden="true" style={{ width: `${countedWidth}%` }} />
          <span data-status="pledged" aria-hidden="true" style={{ width: `${pledgedWidth}%` }} /></>}
      </div>
      <p><strong>{percent}% counted + pledged</strong></p>
    </div>}
    {coverage?.aboveGoalCents > 0 && <p className={styles.goalSurplus}>{revenueMoney(coverage.aboveGoalCents)} above the salary goal including pledges.</p>}
    <p className={styles.help}>Pledged amounts are unpaid installments allocated to salaries. The projection includes them once, then adds expected salary savings and FY26-based estimates. Only excess Impact Fund cash supports the unrestricted goal.</p>
    <details className={styles.goalDetails}><summary>View salary breakdown</summary>
    <SalaryProjectionReview config={config} goal={goal} expected={expected} comparison={comparison} ready={ready} counted={counted} projected={projected} />
    <h3>Impact Fund cash allocation</h3>
    {ready && <p>{revenueMoney(salary.remainingCents)} of additional cash or realized salary savings is needed before more Impact Fund cash supports unrestricted revenue. Pledges do not release cash before payment.</p>}
    <p className={styles.help}>For reference only; these source amounts are not added again to the projection.</p>
    <div className={styles.goalBreakdown}><dl>
      <div><dt>Impact Fund cash received<small>Included in query 31075's fund breakdown</small></dt><dd>{revenueMoney(ready ? salary.receivedCents : null)}</dd></div>
      <div><dt>Excess Impact Fund cash toward unrestricted goal</dt><dd>{revenueMoney(ready ? salary.excessCents : null)}</dd></div>
    </dl></div>
    <p className={styles.help}>{config.salaryGoal.includeReinvestment && "The full 10% set-aside stays allocated to salaries."}{hasSavings && " Salary savings stay with this goal; they are not automatically reclassified as operating savings."}</p>
    <p className={styles.help}>This tracks {hasSavings ? "salary funding and savings" : "cash allocated for salaries"}, not payroll payments. The source gifts stay unchanged; the same cash is not allocated to both goals.</p>
    </details>
    {!ready && <p className={styles.help}>{!goal.activeFiscalYear ? "Update the fiscal-year configuration before calculating this allocation." : "Load the saved cash fund breakdown and re-investment totals to calculate this allocation."}</p>}
  </section>;
}
