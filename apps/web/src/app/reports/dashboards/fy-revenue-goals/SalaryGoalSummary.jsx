import { revenueMoney } from "@/utils/fyRevenueGoals";
import styles from "./revenue.module.css";

export default function SalaryGoalSummary({ config, goal, expected }) {
  const salary = goal.salary;
  if (!salary) return null;
  const counted = salary.countedCents ?? salary.allocatedCents;
  const ready = goal.activeFiscalYear && !salary.overflow && counted !== null;
  const hasSavings = salary.savingsCents > 0 || salary.expectedSavingsCents > 0;
  const progress = ready ? counted / salary.targetCents * 100 : 0;
  const percent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(progress);
  const projectedValue = ready && expected.salaryExpectedCents !== null ? BigInt(counted) + BigInt(expected.salaryExpectedCents) + BigInt(expected.salarySavingsExpectedCents || 0) + BigInt(expected.salarySamePeriodCents || 0) : null;
  const projected = projectedValue !== null && Number.isSafeInteger(Number(projectedValue)) ? Number(projectedValue) : null;
  return <section className={`${styles.goalSummary} ${styles.salarySummary}`} aria-labelledby="salary-goal-heading">
    <header className={styles.goalHeader}><div><p className={styles.eyebrow}>{config.label} · ADDITIONAL GOAL</p>
      <h2 id="salary-goal-heading">Salary funding goal</h2>
      <p>Impact Fund cash{config.salaryGoal.includeReinvestment && ", the 10% gift re-investment"}{hasSavings && ", and realized salary savings"} support this goal first.</p>
    </div></header>
    <dl className={styles.goalTarget}><div><dt>Annual goal</dt><dd>{revenueMoney(salary.targetCents)}</dd></div></dl>
    <dl className={styles.goalMetrics}>
      <div><dt>Counted toward goal</dt><dd className={styles.goalTotal}>{ready ? revenueMoney(counted) : <span className={styles.goalPending}>Awaiting allocation</span>}</dd></div>
      <div><dt>Remaining to goal</dt><dd>{ready ? revenueMoney(salary.remainingCents) : <span className={styles.goalPending}>Awaiting allocation</span>}</dd></div>
      <div><dt>Projected year-end total</dt><dd>{projected !== null ? revenueMoney(projected) : <span className={styles.goalPending}>Awaiting projection</span>}</dd></div>
    </dl>
    {ready && <div className={styles.goalProgress}>
      <div role="progressbar" aria-label="Salary funding goal progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, progress))}
        aria-valuetext={`${percent}% of salary goal; ${revenueMoney(counted)} ${hasSavings ? "counted" : "allocated"} toward ${revenueMoney(salary.targetCents)}`}><span style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} /></div>
      <p><strong>{percent}% {hasSavings ? "covered" : "funded"}</strong><span>{salary.remainingCents === 0 ? `Salary goal ${hasSavings ? "covered" : "funded"}; additional Impact Fund cash supports the unrestricted goal` : `${revenueMoney(salary.remainingCents)} before additional Impact Fund cash supports the unrestricted goal`}</span></p>
    </div>}
    {ready && salary.aboveGoalCents > 0 && <p className={styles.goalSurplus}>{revenueMoney(salary.aboveGoalCents)} above the salary goal.</p>}
    <p className={styles.help}>The projection adds pledge installments, expected salary savings, and FY26-based estimates allocated to this goal. Only excess Impact Fund cash supports the unrestricted goal.</p>
    <details className={styles.goalDetails}><summary>View salary breakdown</summary>
    <div className={styles.goalBreakdown}><dl>
      <div><dt>Impact Fund cash received<small>Included in query 31075's fund breakdown</small></dt><dd>{revenueMoney(ready ? salary.receivedCents : null)}</dd></div>
      <div><dt>Impact Fund cash allocated to salaries</dt><dd>{revenueMoney(ready ? salary.impactAllocatedCents : null)}</dd></div>
      {config.salaryGoal.includeReinvestment && <div><dt>Gift re-investment allocated to salaries<small>Full 10% set-aside from query 31074; not counted toward the unrestricted goal</small></dt><dd>{revenueMoney(ready ? salary.reinvestmentCents : null)}</dd></div>}
      {hasSavings && <div><dt><a href="#manual-savings">Realized salary savings</a><small>Costs avoided, not gift cash</small></dt><dd>{revenueMoney(ready ? salary.savingsCents : null)}</dd></div>}
      <div><dt>Excess Impact Fund cash toward unrestricted goal</dt><dd>{revenueMoney(ready ? salary.excessCents : null)}</dd></div>
      <div><dt>Pledge installments due<small>Allocated to salaries; not received cash; fills only the remaining salary need</small></dt><dd>{revenueMoney(ready ? expected.salaryExpectedCents : null)}</dd></div>
      {expected.samePeriodIncluded !== undefined && <div><dt><a href="#same-period-heading">FY26-based estimates allocated to salaries</a><small>Projected gift tax and any needed Impact Fund estimate; not received cash</small></dt><dd>{revenueMoney(ready ? expected.salarySamePeriodCents : null)}</dd></div>}
      {hasSavings && <div><dt>Expected salary savings counted in projection<small>Limited to the remaining salary need; excess is not transferred to the unrestricted goal</small></dt><dd>{revenueMoney(ready && expected.salaryExpectedCents !== null ? expected.salarySavingsExpectedCents : null)}</dd></div>}
    </dl></div>
    <p className={styles.help}>{config.salaryGoal.includeReinvestment && "The full 10% set-aside stays allocated to salaries."}{hasSavings && " Salary savings stay with this goal; they are not automatically reclassified as operating savings."}</p>
    <p className={styles.help}>This tracks {hasSavings ? "salary funding and savings" : "cash allocated for salaries"}, not payroll payments. The source gifts stay unchanged; the same cash is not allocated to both goals.</p>
    </details>
    {!ready && <p className={styles.help}>{!goal.activeFiscalYear ? "Update the fiscal-year configuration before calculating this allocation." : "Load the saved cash fund breakdown and re-investment totals to calculate this allocation."}</p>}
  </section>;
}
