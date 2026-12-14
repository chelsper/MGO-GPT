import { useState } from "react";
import { EXISTING_CASH_LABEL, REVENUE_GOAL_LABELS, revenueMoney } from "@/utils/fyRevenueGoals";
import { unrestrictedRevenueGoal } from "@/utils/unrestrictedRevenueGoal";
import { projectedRevenueGoal } from "@/utils/fySamePeriodGoal";
import { contributionReceiptStatus, RECEIPT_STATUS_LABELS } from "@/utils/manualRevenueContributions";
import SalaryGoalSummary from "./SalaryGoalSummary";
import UnrestrictedGoalProgress from "./UnrestrictedGoalProgress";
import { UnrestrictedProjectionReview } from "./ProjectionReview";
import styles from "./revenue.module.css";
import RevenueScenarios from "./RevenueScenarios";
import { revenuePledgedCoverage } from "@/utils/revenueGoalDisplay";
import GoalFundingSources from "./GoalFundingSources";
import GoalProjectionMetric from "./GoalProjectionMetric";
import { contingencyFundingStatement, revenueFundingStatement } from "@/utils/revenueFundingStatement";

const refreshed = snapshot => snapshot?.refreshedAt && Number.isFinite(Date.parse(snapshot.refreshedAt))
  ? `Saved ${new Date(snapshot.refreshedAt).toLocaleString()}` : "No saved query total";

const dateLabel = day => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
export default function UnrestrictedGoalSummary({ config, savings, contingency, reinvestmentSnapshot, cashSnapshot, cashFundNames, pledgeSnapshot, opportunityForecast, comparison, now }) {
  const [withContingency, setWithContingency] = useState(false);
  if (!config) return null;
  const goal = unrestrictedRevenueGoal(config, reinvestmentSnapshot, cashSnapshot, now, cashFundNames, savings);
  const expected = projectedRevenueGoal(config, goal, pledgeSnapshot, opportunityForecast, comparison);
  const mainStatements = revenueFundingStatement(config, goal, expected);
  const statements = withContingency ? contingencyFundingStatement(mainStatements, contingency, config.startsOn) : mainStatements;
  const revenueStatement = statements.find(group => group.key === "unrestricted");
  const coverage = revenuePledgedCoverage(config, goal, expected).unrestricted;
  const hasSavings = goal.savings.available && (goal.savings.operating.totalCents > 0 || goal.savings.salary.totalCents > 0);
  const complete = goal.totalCents !== null;
  const pending = !goal.activeFiscalYear ? `${config.label} configuration needs updating` : goal.overflow ? "Total needs review" : "Awaiting source totals";
  return <><section className={styles.contingencyComparison} id="contingency-planning" aria-label="Contingency planning">
    <h2>Contingency planning</h2>
    <label className={styles.check}><input type="checkbox" checked={withContingency} onChange={event => setWithContingency(event.target.checked)} />With contingency funding</label>
    <p role="status">{withContingency ? "Year-end totals and source breakdowns below include contingency funding. Counted and pledged amounts and progress bars are unchanged."
      : "Year-end totals exclude contingency funding. Turn this on to see how fallback funds could help each goal."}</p>
    <p className={styles.help}>This view does not save changes, approve funds, or change NXT. PDF and Excel include separate comparisons with and without contingency.</p>
  </section><div className={styles.goalOverview} aria-label="Fiscal year goals"><section className={styles.goalSummary} aria-labelledby="unrestricted-goal-heading">
    <header className={styles.goalHeader}><div><p className={styles.eyebrow}>{config.label} · {dateLabel(config.startsOn)} - {dateLabel(config.endsOn)}</p>
      <h2 id="unrestricted-goal-heading">{REVENUE_GOAL_LABELS.unrestricted}</h2><p>Budget-relieving cash and {EXISTING_CASH_LABEL}{hasSavings && ", plus realized operating savings"}{goal.salary && ", after the campaign funding allocation"}.</p></div></header>
    <dl className={styles.goalTarget}><div><dt>Annual goal</dt><dd>{revenueMoney(config.cents)}</dd></div></dl>
    <dl className={styles.goalMetrics}>
      <div><dt>Counted + pledged</dt><dd className={styles.goalTotal}>{coverage ? revenueMoney(coverage.totalCents) : <span className={styles.goalPending}>{complete ? "Awaiting pledge allocation" : pending}</span>}</dd></div>
      <div><dt>Remaining after pledges</dt><dd>{coverage ? revenueMoney(coverage.remainingCents) : <span className={styles.goalPending}>Awaiting totals</span>}</dd>
        {coverage?.aboveGoalCents > 0 && <p className={styles.goalSurplus}>{revenueMoney(coverage.aboveGoalCents)} above goal including pledges</p>}</div>
      <GoalProjectionMetric statement={revenueStatement} withContingency={withContingency} />
    </dl>
    <GoalFundingSources config={config} goal={goal} expected={expected} goalKey="unrestricted" statement={revenueStatement} withContingency={withContingency} />
    <dl className={styles.coverageBasis}><div><dt>Counted toward goal</dt><dd>{revenueMoney(goal.totalCents)}</dd></div>
      <div><dt>Pledged toward this goal</dt><dd>{revenueMoney(coverage?.pledgedCents)}</dd></div></dl>
    {complete ? <UnrestrictedGoalProgress config={config} goal={goal} coverage={coverage} expectedSavingsCents={expected.operatingSavingsExpectedCents} /> : <p role="status" className={styles.goalNotice}>{!goal.activeFiscalYear
      ? `These fixed entries and the ${revenueMoney(config.cents)} target apply to ${config.label} only. Update the fiscal-year configuration before combining them with another year's query totals.`
      : goal.overflow ? "A source amount exceeds the supported reporting range. The combined total has not been calculated."
      : `Waiting for saved ${goal.missing.join(" and ")} totals. The full goal total and remaining amount will appear once all required sources are available.`}</p>}
    <p className={styles.help}>The year-end projection includes the counted and pledged amounts above, then adds opportunity forecasts, expected operating savings, and FY26-based estimates. Pledges are included once, not added again.</p>
    <details className={styles.goalDetails}><summary>View P&L breakdown</summary>
    {withContingency && <p className={styles.help}>The breakdown below shows the main plan without contingency. Optional contingency is added in the source table above.</p>}
    <UnrestrictedProjectionReview config={config} goal={goal} expected={expected} comparison={comparison} />
    <div className={styles.projectionNotes}>
      <p>Remaining after expected funding and savings: <strong>{revenueMoney(expected.remainingCents)}</strong>.</p>
      {expected.salaryExpectedCents > 0 && <p className={styles.help}>{revenueMoney(expected.salaryExpectedCents)} of pledge installments allocated separately to campaign funding.</p>}
      {expected.opportunityExpectedCents === null && <p role="status">The combined projection is waiting for saved opportunity installments to be checked against the current pledge list.</p>}
      <p className={styles.help}>{expected.totalCents === null ? "The projection appears once cash totals and verified installments for this fiscal year are available. " : ""}
        Pledge installments appear in both the headline and projection, counted once in each. They are not cash already received. Query 31076 · {refreshed(pledgeSnapshot)}. After payments arrive, use Refresh all dashboard sources to update cash and installments together.</p>
      {hasSavings && <p className={styles.help}>Expected salary savings reduce projected campaign funding need, but do not release received Impact Fund cash until realized.</p>}
    </div>
    <div className={styles.goalBreakdown}>
      <h3>What counts toward the goal</h3>
      <dl>
        <div><dt><a href="#budget-cash-heading">Budget-relieving cash received</a><small>Query 31075 · {refreshed(cashSnapshot)}</small>
          {goal.salary && goal.salary.impactAllocatedCents !== 0 && <small>After {revenueMoney(goal.salary.impactAllocatedCents)} of Impact Fund cash allocated to the separate campaign goal.</small>}
          {goal.salary?.impactExcludedCents > 0 && <small>Also excludes {revenueMoney(goal.salary.impactExcludedCents)} of Impact Fund cash from both goals.</small>}</dt><dd>{revenueMoney(goal.budgetCashCents)}</dd></div>
        <div><dt><a href="#reinvestment-totals">Gift re-investment (10%)</a><small>10% of query 31074's received total · {refreshed(reinvestmentSnapshot)}</small>
          {config.salaryGoal?.includeReinvestment && <small>{revenueMoney(goal.salary.reinvestmentCents)} applied to Campaign. Any excess goes to P&amp;L.</small>}</dt><dd>{revenueMoney(goal.unrestrictedReinvestmentCents)}</dd></div>
        {config.fixedContributions.filter(item => item.cents !== 0).map(item => <div key={item.key}><dt>{item.label}<small><a href="#manual-cash-heading">{EXISTING_CASH_LABEL} · {RECEIPT_STATUS_LABELS[contributionReceiptStatus(item)]}</a></small></dt><dd>{revenueMoney(item.cents)}</dd></div>)}
        {goal.salary?.savingsToRevenueCents > 0 && <div><dt>Salary savings above the Campaign goal</dt><dd>{revenueMoney(goal.salary.savingsToRevenueCents)}</dd></div>}
        {goal.operatingSavingsCents > 0 && <div><dt><a href="#manual-savings">Realized operating savings</a><small>Costs avoided, not cash received</small></dt><dd>{revenueMoney(goal.operatingSavingsCents)}</dd></div>}
      </dl>
      <p className={styles.help}>{EXISTING_CASH_LABEL} totals {revenueMoney(goal.fixedTotalCents)}. These are manual entries; Expected status does not mean cash received. The roll-up adds these to budget-relieving cash{goal.salary ? " after the campaign funding allocation" : ""}{config.salaryGoal?.includeReinvestment ? ". The 10% re-investment supports Campaign first, then P&L" : " plus the 10% re-investment amount, not the full eligible-gifts total"}. Manual entries must be separate from these sources. No NXT records are changed.</p>
    </div>
    </details>
  </section><SalaryGoalSummary config={config} goal={goal} expected={expected} comparison={comparison} statement={statements.find(group => group.key === "salary")} withContingency={withContingency} /></div>
    <RevenueScenarios config={config} goal={goal} expected={expected} contingency={contingency} withContingency={withContingency} onContingencyChange={setWithContingency} /></>;
}
