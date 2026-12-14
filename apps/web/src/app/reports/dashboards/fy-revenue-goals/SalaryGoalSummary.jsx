import { REVENUE_GOAL_LABELS, revenueMoney } from "@/utils/fyRevenueGoals";
import { SalaryProjectionReview } from "./ProjectionReview";
import { salaryGoalDisplay, salaryObligationRows, revenuePledgedCoverage, coverageWithExpectedSavings } from "@/utils/revenueGoalDisplay";
import styles from "./revenue.module.css";
import GoalFundingSources from "./GoalFundingSources";
import GoalProjectionMetric from "./GoalProjectionMetric";
import { revenueFundingStatement } from "@/utils/revenueFundingStatement";

export default function SalaryGoalSummary({ config, goal, expected, comparison, statement, withContingency = false }) {
  const salary = goal.salary;
  if (!salary) return null;
  const fundingStatement = statement || revenueFundingStatement(config, goal, expected).find(group => group.key === "salary");
  const { counted, ready, projected } = salaryGoalDisplay(goal, expected);
  const coverage = revenuePledgedCoverage(config, goal, expected).salary;
  const savings = expected.salarySavingsExpectedCents;
  const bar = coverageWithExpectedSavings(salary.targetCents, coverage, savings);
  const hasSavings = salary.savingsCents > 0 || salary.expectedSavingsCents > 0;
  const progress = bar ? bar.totalCents / salary.targetCents * 100 : 0;
  const countedWidth = Math.min(100, Math.max(0, counted / salary.targetCents * 100));
  const pledgedWidth = coverage ? Math.min(100 - countedWidth, Math.max(0, coverage.pledgedCents / salary.targetCents * 100)) : 0;
  const savingsWidth = bar ? Math.min(100 - countedWidth - pledgedWidth, savings / salary.targetCents * 100) : 0;
  const percent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(progress);
  return <section className={`${styles.goalSummary} ${styles.salarySummary}`} aria-labelledby="salary-goal-heading">
    <header className={styles.goalHeader}><div><p className={styles.eyebrow}>{config.label} · ADDITIONAL GOAL</p>
      <h2 id="salary-goal-heading">{REVENUE_GOAL_LABELS.salary}</h2>
      <p>Impact Fund cash{config.salaryGoal.includeReinvestment && ", the 10% gift re-investment"}{hasSavings && ", and realized salary savings"} support this goal first.</p>
    </div></header>
    <dl className={styles.goalTarget}><div><dt>Annual goal</dt><dd>{revenueMoney(salary.targetCents)}</dd></div></dl>
    <dl className={styles.goalMetrics}>
      <div><dt>Counted + pledged</dt><dd className={styles.goalTotal}>{coverage ? revenueMoney(coverage.totalCents) : <span className={styles.goalPending}>Awaiting pledge allocation</span>}</dd></div>
      <div><dt>Remaining after pledges</dt><dd>{coverage ? revenueMoney(coverage.remainingCents) : <span className={styles.goalPending}>Awaiting allocation</span>}</dd></div>
      <GoalProjectionMetric statement={fundingStatement} withContingency={withContingency} />
    </dl>
    <GoalFundingSources config={config} goal={goal} expected={expected} goalKey="salary" statement={fundingStatement} withContingency={withContingency} />
    <section className={`${styles.projectionGroup} ${styles.obligationCoverage}`} aria-label="Campaign funding obligation coverage">
      <h3>Remaining campaign obligation</h3>
      <p className={styles.help}>Any uncovered campaign funding obligation must come from the operating budget, outside this report.</p>
      <dl>{salaryObligationRows(config, goal, expected).filter(row => row.emphasis).map(row => <div key={row.label}>
        <dt>{{ "Impact Fund cash allocated to campaign funding": "Impact Fund cash applied", "Gift re-investment allocated to campaign funding": "Gift re-investment applied", "Realized salary savings": "Realized salary savings applied" }[row.label] || row.label}{row.note && <small>{row.note}</small>}</dt><dd>{row.emphasis ? <strong>{revenueMoney(row.cents)}</strong> : revenueMoney(row.cents)}</dd>
      </div>)}</dl>
      <p className={styles.help}>Savings reduce the funding need but are not cash repayments. This report does not track transfers to Finance.</p>
    </section>
    <dl className={styles.coverageBasis}><div><dt>Counted toward goal</dt><dd>{revenueMoney(ready ? counted : null)}</dd></div>
      <div><dt>Pledged toward this goal</dt><dd>{revenueMoney(coverage?.pledgedCents)}</dd></div></dl>
    {bar && <div className={styles.segmentedProgress}>
      <div className={styles.segmentedTrack} role="progressbar" aria-label="Campaign goal progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, progress))}
        aria-valuetext={`${percent}% of campaign goal; ${revenueMoney(counted)} counted, ${revenueMoney(coverage.pledgedCents)} pledged, and ${revenueMoney(savings)} expected salary savings toward ${revenueMoney(salary.targetCents)}. Pledged amounts are not received cash; expected savings are not yet realized.`}>
        {counted < 0 ? <span data-status="net" aria-hidden="true" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} /> : <>
          <span data-status="cash" aria-hidden="true" style={{ width: `${countedWidth}%` }} />
          <span data-status="pledged" aria-hidden="true" style={{ width: `${pledgedWidth}%` }} />
          <span data-status="expectedSavings" aria-hidden="true" style={{ width: `${savingsWidth}%` }} /></>}
      </div>
      <p><strong>{percent}% {savings > 0 ? "including pledged funding and expected savings" : "counted + pledged"}</strong></p>
      <dl className={styles.progressLegend} aria-label="Campaign goal progress sources">{[
        ["cash", "Counted", counted], ["pledged", "Pledged", coverage.pledgedCents],
        ["expectedSavings", "Expected Salary Savings", savings], ["remaining", "Remaining after expected savings", bar.remainingCents],
      ].filter(([, , cents]) => cents !== 0).map(([key, label, cents]) => <div key={key}><dt><span className={styles.progressSwatch} data-status={key} aria-hidden="true" />{label}</dt><dd>{revenueMoney(cents)}</dd></div>)}</dl>
      {savings > 0 && <p className={styles.help}>The bar includes expected salary savings allocated to this goal. These costs have not yet been avoided; they are outside the Counted + pledged headline and included once in the year-end projection.</p>}
    </div>}
    {coverage?.aboveGoalCents > 0 && <p className={styles.goalSurplus}>{revenueMoney(coverage.aboveGoalCents)} above the campaign goal including pledges.</p>}
    <p className={styles.help}>Pledged amounts are unpaid installments allocated to campaign funding. The projection adds the campaign share of opportunities, expected salary savings and FY26-based estimates. Saved gift splits take priority over automatic allocation.</p>
    <details className={styles.goalDetails}><summary>View campaign breakdown</summary>
    {withContingency && <p className={styles.help}>The breakdown below shows the main plan without contingency. Optional contingency is added in the source table above.</p>}
    <SalaryProjectionReview config={config} goal={goal} expected={expected} comparison={comparison} ready={ready} counted={counted} projected={projected} />
    <h3>Impact Fund cash allocation</h3>
    {ready && <p>After saved gift splits, automatic Impact Fund cash covers the remaining {revenueMoney(salary.remainingCents)} before going to P&amp;L. Pledges do not release cash before payment.</p>}
    <p className={styles.help}>For reference only; these source amounts are not added again to the projection.</p>
    {(!ready || salary.receivedCents !== 0) && <div className={styles.goalBreakdown}><dl>
      <div><dt>Impact Fund cash received<small>Included in query 31075's fund breakdown</small></dt><dd>{revenueMoney(ready ? salary.receivedCents : null)}</dd></div>
      {ready && salary.impactExcludedCents > 0 && <div><dt>Impact Fund cash excluded from both goals</dt><dd>{revenueMoney(salary.impactExcludedCents)}</dd></div>}
      {(!ready || salary.excessCents !== 0) && <div><dt>Impact Fund cash toward the P&amp;L goal</dt><dd>{revenueMoney(ready ? salary.excessCents : null)}</dd></div>}
    </dl></div>}
    <p className={styles.help}>{config.salaryGoal.includeReinvestment && "The full 10% set-aside stays allocated to campaign funding."}{hasSavings && " Salary savings stay with this goal; they are not automatically reclassified as operating savings."}</p>
    <p className={styles.help}>This tracks {hasSavings ? "campaign funding and savings" : "cash allocated for campaign funding"}, not payroll payments. The source gifts stay unchanged; the same cash is not allocated to both goals.</p>
    </details>
    {!ready && <p className={styles.help}>{!goal.activeFiscalYear ? "Update the fiscal-year configuration before calculating this allocation." : "Load the saved cash fund breakdown and re-investment totals to calculate this allocation."}</p>}
  </section>;
}
