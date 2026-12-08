import { EXISTING_CASH_LABEL, revenueMoney } from "@/utils/fyRevenueGoals";
import { unrestrictedRevenueGoal } from "@/utils/unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "@/utils/fySamePeriodGoal";
import { contributionReceiptStatus, RECEIPT_STATUS_LABELS } from "@/utils/manualRevenueContributions";
import SalaryGoalSummary from "./SalaryGoalSummary";
import UnrestrictedGoalProgress from "./UnrestrictedGoalProgress";
import styles from "./revenue.module.css";

const refreshed = snapshot => snapshot?.refreshedAt && Number.isFinite(Date.parse(snapshot.refreshedAt))
  ? `Saved ${new Date(snapshot.refreshedAt).toLocaleString()}` : "No saved query total";

const dateLabel = day => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
export default function UnrestrictedGoalSummary({ config, savings, reinvestmentSnapshot, cashSnapshot, cashFundNames, pledgeSnapshot, opportunityForecast, comparison, now }) {
  if (!config) return null;
  const goal = unrestrictedRevenueGoal(config, reinvestmentSnapshot, cashSnapshot, now, cashFundNames, savings);
  const expected = projectedRevenueGoal(config, goal, pledgeSnapshot, opportunityForecast, comparison);
  const hasSavings = goal.savings.available && (goal.savings.operating.totalCents > 0 || goal.savings.salary.totalCents > 0);
  const complete = goal.totalCents !== null;
  const pending = !goal.activeFiscalYear ? `${config.label} configuration needs updating` : goal.overflow ? "Total needs review" : "Awaiting source totals";
  return <div className={styles.goalOverview} aria-label="Fiscal year goals"><section className={styles.goalSummary} aria-labelledby="unrestricted-goal-heading">
    <header className={styles.goalHeader}><div><p className={styles.eyebrow}>{config.label} · {dateLabel(config.startsOn)} - {dateLabel(config.endsOn)}</p>
      <h2 id="unrestricted-goal-heading">Unrestricted revenue goal</h2><p>Budget-relieving cash and {EXISTING_CASH_LABEL}{hasSavings && ", plus realized operating savings"}{goal.salary && ", after the salary allocation"}.</p></div></header>
    <dl className={styles.goalTarget}><div><dt>Annual goal</dt><dd>{revenueMoney(config.cents)}</dd></div></dl>
    <dl className={styles.goalMetrics}>
      <div><dt>Counted toward goal</dt><dd className={styles.goalTotal}>{complete ? revenueMoney(goal.totalCents) : <span className={styles.goalPending}>{pending}</span>}</dd></div>
      <div><dt>Remaining to goal</dt><dd>{complete ? revenueMoney(goal.remainingCents) : <span className={styles.goalPending}>{pending}</span>}</dd>
        {goal.aboveGoalCents > 0 && <p className={styles.goalSurplus}>{revenueMoney(goal.aboveGoalCents)} above goal</p>}</div>
      <div><dt>Projected year-end total</dt><dd>{expected.totalCents !== null ? revenueMoney(expected.totalCents) : <span className={styles.goalPending}>Awaiting projection</span>}</dd>
        {expected.aboveGoalCents > 0 && <p className={styles.goalSurplus}>{revenueMoney(expected.aboveGoalCents)} projected above goal</p>}</div>
    </dl>
    {complete ? <UnrestrictedGoalProgress config={config} goal={goal} /> : <p role="status" className={styles.goalNotice}>{!goal.activeFiscalYear
      ? `These fixed entries and the ${revenueMoney(config.cents)} target apply to ${config.label} only. Update the fiscal-year configuration before combining them with another year's query totals.`
      : goal.overflow ? "A source amount exceeds the supported reporting range. The combined total has not been calculated."
      : `Waiting for saved ${goal.missing.join(" and ")} totals. The full goal total and remaining amount will appear once all required sources are available.`}</p>}
    <p className={styles.help}>The year-end projection adds pledge installments due, opportunity forecasts, expected operating savings, and FY26-based estimates for the rest of FY27, not received cash.</p>
    <details className={styles.goalDetails}><summary>View unrestricted breakdown</summary>
    <section className={styles.expectedSummary} aria-labelledby="expected-revenue-heading"><h3 id="expected-revenue-heading">Year-end projection breakdown</h3>
      <p>The counted total includes {EXISTING_CASH_LABEL}, whether marked Received or Expected. The projection adds budget-relieving pledge installments due this fiscal year, opportunity forecasts, and expected operating savings.{goal.salary && " Impact Fund installments fill the remaining salary need first; only the excess is included here."}{hasSavings && " Expected salary savings reduce projected salary need, but do not release received Impact Fund cash until realized."}</p>
      <dl className={styles.goalMetrics}>
        <div><dt><a href="#budget-pledge-heading">Pledge installments due</a></dt><dd>{revenueMoney(expected.expectedCents)}</dd>
          {expected.salaryExpectedCents > 0 && <p className={styles.help}>{revenueMoney(expected.salaryExpectedCents)} allocated separately to salaries.</p>}</div>
        <div><dt>{hasSavings ? "Remaining after expected funding and savings" : "Remaining after expected receipts"}</dt><dd>{revenueMoney(expected.remainingCents)}</dd>
          </div>
      </dl>
      {expected.operatingSavingsExpectedCents > 0 && <p>Expected operating savings included in this projection: <strong>{revenueMoney(expected.operatingSavingsExpectedCents)}</strong>.</p>}
      {comparison !== undefined && <p><a href="#same-period-heading">FY26-based cash estimate</a> after salary allocation: <strong>{revenueMoney(expected.samePeriodCashCents)}</strong>.
        {!config.salaryGoal?.includeReinvestment && <> Projected gift tax: <strong>{revenueMoney(expected.samePeriodTaxCents)}</strong>.</>}
        {!expected.samePeriodIncluded && " Both comparison sources must be available before the combined projection is shown."}</p>}
      {opportunityForecast !== undefined && <p><a href="#opportunity-installments-heading">Opportunity forecasts</a>: <strong>{revenueMoney(expected.opportunityExpectedCents)}</strong>. Added only to this unrestricted projection, not received cash or the headline total.</p>}
      {expected.opportunityExpectedCents === null && <p role="status">The combined projection is waiting for saved opportunity installments to be checked against the current pledge list.</p>}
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
        {config.fixedContributions.map(item => <div key={item.key}><dt>{item.label}<small><a href="#manual-cash-heading">{EXISTING_CASH_LABEL} · {RECEIPT_STATUS_LABELS[contributionReceiptStatus(item)]}</a></small></dt><dd>{revenueMoney(item.cents)}</dd></div>)}
        {goal.operatingSavingsCents > 0 && <div><dt><a href="#manual-savings">Realized operating savings</a><small>Costs avoided, not cash received</small></dt><dd>{revenueMoney(goal.operatingSavingsCents)}</dd></div>}
      </dl>
      <p className={styles.help}>{EXISTING_CASH_LABEL} totals {revenueMoney(goal.fixedTotalCents)}. These are manual entries; Expected status does not mean cash received. The roll-up adds these to budget-relieving cash{goal.salary ? " after the salary allocation" : ""}{config.salaryGoal?.includeReinvestment ? ". The 10% re-investment is allocated separately to salaries" : " plus the 10% re-investment amount, not the full eligible-gifts total"}. Manual entries must be separate from these sources. No NXT records are changed.</p>
    </div>
    </details>
  </section><SalaryGoalSummary config={config} goal={goal} expected={expected} /></div>;
}
