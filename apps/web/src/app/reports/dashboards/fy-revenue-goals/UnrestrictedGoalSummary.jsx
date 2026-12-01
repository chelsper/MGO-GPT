import { revenueMoney } from "@/utils/fyRevenueGoals";
import { unrestrictedRevenueGoal } from "@/utils/unrestrictedRevenueGoal";
import { unrestrictedExpectedGoal } from "@/utils/fyBudgetPledges";
import { contributionReceiptStatus, RECEIPT_STATUS_LABELS } from "@/utils/manualRevenueContributions";
import SalaryGoalSummary from "./SalaryGoalSummary";
import styles from "./revenue.module.css";

const refreshed = snapshot => snapshot?.refreshedAt && Number.isFinite(Date.parse(snapshot.refreshedAt))
  ? `Saved ${new Date(snapshot.refreshedAt).toLocaleString()}` : "No saved query total";

const dateLabel = day => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
export default function UnrestrictedGoalSummary({ config, reinvestmentSnapshot, cashSnapshot, cashFundNames, pledgeSnapshot, now }) {
  if (!config) return null;
  const goal = unrestrictedRevenueGoal(config, reinvestmentSnapshot, cashSnapshot, now, cashFundNames);
  const expected = unrestrictedExpectedGoal(config, goal, pledgeSnapshot);
  const complete = goal.totalCents !== null;
  const progress = complete ? Math.min(100, Math.max(0, goal.percent)) : 0;
  const percentLabel = complete ? `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(goal.percent)}%` : "";
  const pending = !goal.activeFiscalYear ? `${config.label} configuration needs updating` : goal.overflow ? "Total needs review" : "Awaiting source totals";
  return <><SalaryGoalSummary config={config} goal={goal} expected={expected} /><section className={styles.goalSummary} aria-labelledby="unrestricted-goal-heading">
    <header className={styles.goalHeader}><div><p className={styles.eyebrow}>{config.label} · {dateLabel(config.startsOn)} - {dateLabel(config.endsOn)}</p>
      <h2 id="unrestricted-goal-heading">Unrestricted revenue goal</h2><p>Cash counted toward this fiscal year's goal{goal.salary ? ", after the salary allocation" : ""}. Includes received cash and manual contributions, including expected amounts.</p></div>
      <span className={styles.goalBadge}>GOAL TRACKING</span></header>
    <dl className={styles.goalMetrics}>
      <div><dt>Cash counted toward goal</dt><dd className={styles.goalTotal}>{complete ? revenueMoney(goal.totalCents) : <span className={styles.goalPending}>{pending}</span>}</dd></div>
      <div><dt>Annual goal</dt><dd>{revenueMoney(config.cents)}</dd></div>
      <div><dt>Remaining to goal</dt><dd>{complete ? revenueMoney(goal.remainingCents) : <span className={styles.goalPending}>{pending}</span>}</dd>
        {goal.aboveGoalCents > 0 && <p className={styles.goalSurplus}>{revenueMoney(goal.aboveGoalCents)} above goal</p>}</div>
    </dl>
    {complete ? <div className={styles.goalProgress}>
      <div role="progressbar" aria-label="Unrestricted revenue goal progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
        aria-valuetext={`${percentLabel} of goal; ${revenueMoney(goal.totalCents)} counted toward ${revenueMoney(config.cents)}`}><span style={{ width: `${progress}%` }} /></div>
      <p><strong>{percentLabel} of goal</strong><span>{goal.remainingCents === 0 ? "Goal reached" : `${revenueMoney(goal.remainingCents)} to go`}</span></p>
    </div> : <p role="status" className={styles.goalNotice}>{!goal.activeFiscalYear
      ? `These fixed entries and the ${revenueMoney(config.cents)} target apply to ${config.label} only. Update the fiscal-year configuration before combining them with another year's query totals.`
      : goal.overflow ? "A source amount exceeds the supported reporting range. The combined total has not been calculated."
      : `Waiting for saved ${goal.missing.join(" and ")} totals. The full goal total and remaining amount will appear once both sources are available.`}</p>}
    {complete && <div>
      <dl className={styles.receiptTotals} aria-label="Receipt status of cash counted toward goal">
        <div><dt>Received counted toward goal</dt><dd>{revenueMoney(goal.receivedCents)}</dd></div>
        <div><dt>Expected manual contributions</dt><dd>{revenueMoney(goal.manual.expectedCents)}</dd></div>
        {goal.manual.unclassifiedCount > 0 && <div><dt>Manual status needs review</dt><dd>{revenueMoney(goal.manual.unclassifiedCents)}</dd></div>}
      </dl>
      {goal.manual.unclassifiedCount > 0 && <p className={styles.help}>Existing manual amounts remain counted, but their receipt status has not been reviewed. <a href="#manual-cash-heading">Choose Received or Expected for each item.</a></p>}
    </div>}
    <section className={styles.expectedSummary} aria-labelledby="expected-revenue-heading"><h3 id="expected-revenue-heading">Received + expected this FY</h3>
      <p>Cash counted above, including expected manual contributions, plus budget-relieving pledge installments due this fiscal year. Each manual contribution is included only once.{goal.salary && " Impact Fund installments fill the remaining salary need first; only the excess is included here."}</p>
      <dl className={styles.goalMetrics}>
        <div><dt>Received + expected</dt><dd>{revenueMoney(expected.totalCents)}</dd></div>
        <div><dt><a href="#budget-pledge-heading">Pledge installments counted toward goal</a></dt><dd>{revenueMoney(expected.expectedCents)}</dd>
          {expected.salaryExpectedCents > 0 && <p className={styles.help}>{revenueMoney(expected.salaryExpectedCents)} allocated separately to salaries.</p>}</div>
        <div><dt>Remaining after expected receipts</dt><dd>{revenueMoney(expected.remainingCents)}</dd>
          {expected.aboveGoalCents > 0 && <p className={styles.goalSurplus}>{revenueMoney(expected.aboveGoalCents)} projected above goal</p>}</div>
      </dl>
      <p className={styles.help}>{expected.totalCents === null ? "The projection appears once cash totals and verified installments for this fiscal year are available. " : ""}
        Pledge installments are added only in this projection, not the headline total. Expected amounts are not cash already received. Query 31076 · {refreshed(pledgeSnapshot)}. After payments arrive, use Refresh all dashboard sources to update cash and installments together.</p>
    </section>
    <div className={styles.goalBreakdown}>
      <h3>What counts toward the goal</h3>
      <dl>
        <div><dt><a href="#budget-cash-heading">Budget-relieving cash received</a><small>Query 31075 · {refreshed(cashSnapshot)}</small>
          {goal.salary && <small>After {revenueMoney(goal.salary.impactAllocatedCents)} of Impact Fund cash allocated to the separate salary goal.</small>}</dt><dd>{revenueMoney(goal.budgetCashCents)}</dd></div>
        <div><dt><a href="#reinvestment-totals">Gift re-investment (10%)</a><small>10% of query 31074's received total · {refreshed(reinvestmentSnapshot)}</small>
          {config.salaryGoal?.includeReinvestment && <small>{revenueMoney(goal.reinvestmentCents)} allocated to salaries instead.</small>}</dt><dd>{revenueMoney(goal.unrestrictedReinvestmentCents)}</dd></div>
        {config.fixedContributions.map(item => <div key={item.key}><dt>{item.label}<small><a href="#manual-cash-heading">Manual contribution · {RECEIPT_STATUS_LABELS[contributionReceiptStatus(item)]}</a></small></dt><dd>{revenueMoney(item.cents)}</dd></div>)}
      </dl>
      <p className={styles.help}>Manual contributions total {revenueMoney(goal.fixedTotalCents)}. The roll-up adds these to budget-relieving cash{goal.salary ? " after the salary allocation" : ""}{config.salaryGoal?.includeReinvestment ? ". The 10% re-investment is allocated separately to salaries" : " plus the 10% re-investment amount, not the full eligible-gifts total"}. Manual entries must be separate from these sources. No NXT records are changed.</p>
    </div>
  </section></>;
}
