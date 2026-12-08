import { EXISTING_CASH_LABEL, revenueMoney } from "@/utils/fyRevenueGoals";
import { installmentDateLabel } from "@/utils/fyBudgetPledges";
import styles from "./revenue.module.css";

const amount = cents => Number.isSafeInteger(cents) ? revenueMoney(cents) : "Awaiting source";

function Group({ title, rows, children }) {
  return <div className={styles.projectionGroup}>
    <h4>{title}</h4>
    <dl>{rows.map(({ label, cents, href, note }) => <div key={label}>
      <dt>{href ? <a href={href}>{label}</a> : label}{note && <small>{note}</small>}</dt>
      <dd>{amount(cents)}</dd>
    </div>)}</dl>
    {children}
  </div>;
}

function ComparisonDates({ comparison }) {
  const window = comparison?.tax?.window;
  return <>
    <p className={styles.help}>{window?.active ? window.empty
      ? "The fiscal year ends today; no future days remain in the comparison."
      : `FY26 comparison: ${installmentDateLabel(window.startsOn)} through ${installmentDateLabel(window.endsOn)}, inclusive. The start advances daily at midnight Eastern.`
      : "The comparison period is not available for this fiscal year."}</p>
    <ul className={styles.projectionSources}>{["tax", "cash"].map(kind => {
      const stamp = comparison?.[kind]?.refreshedAt;
      return <li key={kind}>{kind === "tax" ? "Gift tax" : "Budget-relieving cash"} source: {stamp && Number.isFinite(Date.parse(stamp))
        ? new Date(stamp).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " Eastern"
        : "not yet saved"}</li>;
    })}</ul>
  </>;
}

function Review({ name, countedRows, expectedRows, estimateRows, counted, projected, comparison, children }) {
  return <section className={styles.projectionReview} aria-label={`${name} projection review`}>
    <h3>How we reach the goal</h3>
    <p className={styles.help}>Already counted + specific expected funding{comparison !== undefined && " + prior-year estimates"}. These are the same amounts used in the totals above.</p>
    <Group title="1. Already counted" rows={countedRows}>
      <p className={styles.projectionSubtotal}>Starting total: {amount(counted)}</p>
    </Group>
    <Group title="2. Specific expected funding" rows={expectedRows} />
    {comparison !== undefined && <Group title="3. Prior-year estimates" rows={estimateRows}>
      <ComparisonDates comparison={comparison} />
    </Group>}
    <p className={styles.projectionSubtotal}>Projected total: {projected === null ? "Awaiting projection" : amount(projected)}</p>
    <p className={styles.help}>Expected funding and estimates are not received cash. Savings are costs avoided, not gifts.</p>
    {children}
  </section>;
}

export function UnrestrictedProjectionReview({ config, goal, expected, comparison }) {
  const current = value => goal.activeFiscalYear ? value : null;
  // Display the existing calculator's allocations; this review never adjusts totals.
  const countedRows = [
    { label: "Received cash", cents: goal.receivedCents, note: `Includes manual entries marked Received${goal.salary ? "; after salary allocation" : ""}.` },
    { label: `${EXISTING_CASH_LABEL}: expected`, cents: current(goal.manual.expectedCents), href: "#manual-cash-heading", note: "Already in the headline; not added again below." },
    ...(goal.manual.unclassifiedCount > 0 ? [{ label: "Manual cash: status needs review", cents: current(goal.manual.unclassifiedCents), href: "#manual-cash-heading", note: "Counted, but not confirmed as received or expected." }] : []),
    { label: "Realized operating savings", cents: current(goal.operatingSavingsCents), href: "#manual-savings" },
  ];
  const expectedRows = [
    { label: "Pledge installments due", cents: current(expected.expectedCents), href: "#budget-pledge-heading", note: `After ${goal.salary ? "salary allocation and " : ""}saved installment adjustments.` },
    { label: "Opportunity forecasts", cents: current(expected.opportunityExpectedCents), href: "#opportunity-installments-heading" },
    { label: "Expected operating savings", cents: current(expected.operatingSavingsExpectedCents), href: "#manual-savings" },
  ];
  const estimateRows = [
    { label: "Budget-relieving cash estimate", cents: current(expected.samePeriodCashCents), href: "#same-period-heading", note: goal.salary ? "After any Impact Fund estimate allocated to salaries." : undefined },
    ...(!config.salaryGoal?.includeReinvestment ? [{ label: "Gift tax estimate (10%)", cents: current(expected.samePeriodTaxCents), href: "#same-period-heading" }] : []),
  ];
  return <Review name="Unrestricted" countedRows={countedRows} expectedRows={expectedRows} estimateRows={estimateRows}
    counted={goal.totalCents} projected={expected.totalCents} comparison={comparison}>
    {comparison !== undefined && <>
      {config.salaryGoal?.includeReinvestment && <p className={styles.help}>The gift tax estimate supports the salary goal, not this goal. Only excess Impact Fund funding supports unrestricted revenue.</p>}
      {!expected.samePeriodIncluded && <p className={styles.help}>Both comparison sources and the salary allocation must be ready before the combined projection is shown.</p>}
      <aside className={styles.overlapReview} aria-label="Review possible overlap">
        <h4>Review possible overlap</h4>
        <p>Prior-year receipts estimate future giving; they are not a list of new commitments. Excluding pledge payments does not rule out overlap with a manual entry or an opportunity.</p>
        <ul>
          <li><a href="#manual-cash-heading">Review manual entries</a> for funding already represented in cash, pledges, or opportunities.</li>
          <li><a href="#opportunity-installments-heading">Review opportunity forecasts</a> for giving that may also be represented in the historical estimate.</li>
          <li><a href="#same-period-heading">Review comparison sources</a> and their dates before relying on the combined forecast.</li>
        </ul>
        <p>No overlap has been automatically deducted. Opening this review does not change any totals or mark them verified.</p>
      </aside>
    </>}
  </Review>;
}

export function SalaryProjectionReview({ config, goal, expected, comparison, ready, counted, projected }) {
  const salary = goal.salary;
  const current = value => ready ? value : null;
  const countedRows = [
    { label: "Impact Fund cash allocated to salaries", cents: current(salary.impactAllocatedCents), href: "#budget-cash-heading" },
    ...(config.salaryGoal.includeReinvestment ? [{ label: "Gift re-investment allocated to salaries", cents: current(salary.reinvestmentCents), href: "#reinvestment-totals", note: "Full 10% set-aside; not counted toward the unrestricted goal." }] : []),
    { label: "Realized salary savings", cents: current(salary.savingsCents), href: "#manual-savings" },
  ];
  const expectedRows = [
    { label: "Pledge installments allocated to salaries", cents: current(expected.salaryExpectedCents), href: "#budget-pledge-heading", note: "Fills only the remaining salary need." },
    { label: "Expected salary savings", cents: current(expected.salaryExpectedCents !== null ? expected.salarySavingsExpectedCents : null), href: "#manual-savings", note: "Limited to the remaining need; excess is not transferred to unrestricted revenue." },
  ];
  const estimateRows = [{ label: "Estimates allocated to salaries", cents: current(expected.salarySamePeriodCents), href: "#same-period-heading",
    note: `${config.salaryGoal.includeReinvestment ? "Projected gift tax and any" : "Any"} needed Impact Fund cash estimate.` }];
  return <Review name="Salary" countedRows={countedRows} expectedRows={expectedRows} estimateRows={estimateRows}
    counted={current(counted)} projected={projected} comparison={comparison} />;
}
