import { useState } from "react";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { REVENUE_SCENARIOS, SCENARIO_LABELS } from "@/utils/revenueScenarioBreakdown";
import { revenueFundingStatement, FUNDING_SECTIONS } from "@/utils/revenueFundingStatement";
import { comparisonPercentageExplanation } from "@/utils/comparisonPercentages";
import styles from "./revenue.module.css";

const amount = value => Number.isSafeInteger(value) ? revenueMoney(value) : "Awaiting source";
export default function RevenueScenarios({ config, goal, expected }) {
  const [scenario, setScenario] = useState("expected"), [explain, setExplain] = useState(false);
  const groups = revenueFundingStatement(config, goal, expected);
  return <section className={`${styles.cashPanel} ${styles.fundingStatement}`} aria-label="Funding scenarios">
    <h2>Funding statement</h2>
    <p>Read down each goal: <strong>counted + pledged + projected = year-end total.</strong> Subtotals explain the total; do not add them again.</p>
    <div className={styles.statementControls}>
      <label>Statement scenario<select value={scenario} onChange={event => setScenario(event.target.value)}>
        {["expected", "conservative", "highEnd"].map(key => <option key={key} value={key}>{SCENARIO_LABELS[key]}{key === "expected" ? " (working estimate)" : ""}</option>)}
      </select></label>
      <label className={styles.check}><input type="checkbox" checked={explain} onChange={event => setExplain(event.target.checked)} />Show where amounts come from</label>
    </div>
    <p className={styles.help} role="status">Showing {SCENARIO_LABELS[scenario]}. Changing this view does not save edits or change the Expected headlines above.</p>
    <div className={styles.statementGrid}>{groups.map(group => <article key={group.key} aria-label={`${group.label} statement`}>
      <h3>{group.label}</h3>
      <table className={styles.statementTable}>
        <caption>{SCENARIO_LABELS[scenario]} funding, by source</caption>
        <thead><tr><th scope="col">Funding line</th><th scope="col">{SCENARIO_LABELS[scenario]}</th></tr></thead>
        {[...FUNDING_SECTIONS, { key: "outlook", label: "Year-end outlook" }].map(section => <tbody key={section.key}>
          <tr className={styles.statementSection}><th colSpan={2} scope="rowgroup">{section.label}{section.note && <small>{section.note}</small>}</th></tr>
          {group.rows.filter(row => row.section === section.key).map(row => <tr key={row.key} data-statement-row={row.key} data-kind={row.kind}>
            <th scope="row">{explain && row.href ? <a href={row.href}>{row.label}</a> : row.label}{explain && row.note && <small>{row.note}</small>}</th>
            <td>{amount(row.values[scenario])}</td>
          </tr>)}
        </tbody>)}
      </table>
      {group.key === "salary" && <p className={styles.help}>Any uncovered salary obligation needs operating-budget support outside this report. Savings reduce the need; they are not cash repayments.</p>}
      <div className={styles.cashTableScroll} tabIndex={0} role="region" aria-label={`${group.label} scenario comparison`}>
        <table className={styles.cashTable}><caption>Alternative year-end totals</caption><thead><tr><th scope="col">Compare</th>{REVENUE_SCENARIOS.map(key => <th scope="col" key={key}>{SCENARIO_LABELS[key]}</th>)}</tr></thead>
          <tbody><tr><th scope="row">Year-end total</th>{REVENUE_SCENARIOS.map(key => <td key={key}>{amount(group.rows.find(row => row.key === "total").values[key])}</td>)}</tr></tbody>
        </table>
      </div>
    </article>)}</div>
    <details><summary>How to read this statement</summary>
      <p>Counted includes current funding, Finance-approved prior-year funds, and realized savings. It is not all cash received this year. Pledged means unpaid installments due this fiscal year. Projected means future giving estimates and expected savings.</p>
      <p>Expected is the working estimate. {comparisonPercentageExplanation(config)} Opportunities and prior-year funds use their own entered scenario amounts.</p>
      <p>Each scenario is an alternative, not additional funding. Missing or unverified amounts stay marked Awaiting source, never zero. A negative amount reduces the total.</p>
      <p><a href="#revenue-funding">Funding Details</a> shows the underlying people, entries, and source dates. <a href="#revenue-manage">Manage Entries</a> is where authorized staff can make changes.</p>
    </details>
  </section>;
}
