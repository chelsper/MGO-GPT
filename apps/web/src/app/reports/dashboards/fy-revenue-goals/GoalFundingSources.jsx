import { revenueMoney } from "@/utils/fyRevenueGoals";
import { CONTINGENCY_SECTION, FUNDING_SECTIONS, revenueFundingStatement } from "@/utils/revenueFundingStatement";
import styles from "./revenue.module.css";

export default function GoalFundingSources({ config, goal, expected, goalKey, statement, withContingency = false }) {
  const group = statement || revenueFundingStatement(config, goal, expected).find(item => item.key === goalKey);
  if (!group) return null;
  const amount = value => Number.isSafeInteger(value) ? revenueMoney(value) : "Awaiting source";
  const total = group.rows.find(row => row.key === "total").values.expected;
  return <section className={styles.overviewSources} aria-label={`${group.label} projected funding sources`}>
    <h3>Where the projected total comes from</h3>
    <table className={styles.statementTable}>
      <caption>Expected year-end funding{withContingency && " with contingency"}</caption>
      <thead><tr><th scope="col">Source</th><th scope="col">Amount</th></tr></thead>
      {[...FUNDING_SECTIONS, ...(withContingency ? [CONTINGENCY_SECTION] : [])].map(section => {
        const rows = group.rows.filter(row => row.section === section.key && row.kind === "line" && row.values.expected !== 0);
        if (!rows.length) return null;
        return <tbody key={section.key}>
          <tr className={styles.statementSection}><th colSpan={2} scope="rowgroup">{section.label}</th></tr>
          {rows.map(row => <tr key={row.key}><th scope="row">{row.href ? <a href={row.href}>{row.label}</a> : row.label}</th><td>{amount(row.values.expected)}</td></tr>)}
        </tbody>;
      })}
      <tfoot><tr data-kind="total"><th scope="row">Total from these sources</th><td>{amount(total)}</td></tr></tfoot>
    </table>
    <p className={styles.help}>These sources make up the total above; they are not extra amounts. Pledged and projected funding is not received cash. Select a source for its details.</p>
    {withContingency && <p className={styles.help}>Contingency is included only in this optional view. It has not been approved or used.</p>}
  </section>;
}
