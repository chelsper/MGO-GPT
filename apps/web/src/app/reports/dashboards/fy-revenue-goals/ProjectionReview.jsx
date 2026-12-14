import { revenueMoney } from "@/utils/fyRevenueGoals";
import { campaignTransferRow, unrestrictedProjectionRows, salaryProjectionRows } from "@/utils/revenueGoalDisplay";
import { installmentDateLabel } from "@/utils/fyBudgetPledges";
import styles from "./revenue.module.css";

const amount = cents => Number.isSafeInteger(cents) ? revenueMoney(cents) : "Awaiting source";

function Group({ title, rows, children }) {
  const visible = rows.filter(row => row.cents !== 0);
  if (!visible.length && !children) return null;
  return <div className={styles.projectionGroup}>
    <h4>{title}</h4>
    <dl>{visible.map(({ label, cents, href, note }) => <div key={label}>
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

function Review({ name, countedRows, expectedRows, estimateRows, counted, projected, comparison, transfer, children }) {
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
    {transfer.cents > 0 || transfer.cents < 0 ? <Group title="Campaign goal adjustment" rows={[transfer]} /> : null}
    <p className={styles.projectionSubtotal}>Projected total: {projected === null ? "Awaiting projection" : amount(projected)}</p>
    <p className={styles.help}>Expected funding and estimates are not received cash. Savings are costs avoided, not gifts.</p>
    {children}
  </section>;
}

export function UnrestrictedProjectionReview({ config, goal, expected, comparison }) {
  const { countedRows, expectedRows, estimateRows } = unrestrictedProjectionRows(config, goal, expected);
  return <Review name="P&L" transfer={campaignTransferRow(expected, false)} countedRows={countedRows} expectedRows={expectedRows} estimateRows={estimateRows}
    counted={goal.totalCents} projected={expected.totalCents} comparison={comparison}>
    {comparison !== undefined && <>
      {config.salaryGoal?.includeReinvestment && <p className={styles.help}>The gift tax estimate supports Campaign first, then P&amp;L. Impact Fund cash supports P&amp;L through saved splits or after the campaign goal is covered.</p>}
      {!expected.samePeriodIncluded && <p className={styles.help}>Both comparison sources and the campaign funding allocation must be ready before the combined projection is shown.</p>}
      <aside id="projection-overlap-review" className={styles.overlapReview} aria-label="Review possible overlap">
        <h4>Review possible overlap</h4>
        <p>Prior-year receipts estimate future giving; they are not a list of new commitments. Excluding pledge payments does not rule out overlap with a manual entry or an opportunity.</p>
        <ul>
          <li><a href="#manual-cash-heading">Review manual entries</a> for funding already represented in cash, pledges, or opportunities.</li>
          <li><a href="#opportunity-installments-heading">Review opportunity forecasts</a> for giving that may also be represented in the historical estimate.</li>
          <li><a href="#same-period-heading">Review comparison sources</a> and their dates before relying on the combined forecast.</li>
        </ul>
        <p>Only saved, reviewed overlaps are deducted. <a href="#forecast-overlap-heading">Review overlap adjustments</a>. Other possible overlaps still need review; opening this section does not verify them.</p>
      </aside>
    </>}
  </Review>;
}

export function SalaryProjectionReview({ config, goal, expected, comparison, ready, counted, projected }) {
  const current = value => ready ? value : null;
  const { countedRows, expectedRows, estimateRows } = salaryProjectionRows(config, goal, expected, ready);
  return <Review name="Campaign" transfer={campaignTransferRow(expected, true)} countedRows={countedRows} expectedRows={expectedRows} estimateRows={estimateRows}
    counted={current(counted)} projected={projected} comparison={comparison} />;
}
