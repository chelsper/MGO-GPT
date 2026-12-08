import { revenueMoney } from "@/utils/fyRevenueGoals";
import { revenueScenarioBreakdown, REVENUE_SCENARIOS, SCENARIO_LABELS } from "@/utils/revenueScenarioBreakdown";
import styles from "./revenue.module.css";

export default function RevenueScenarios({ config, goal, expected }) {
  return <section className={styles.cashPanel} aria-label="Funding scenarios"><h2>Counted, pledged, and projected</h2>
    <p>Counted is funding or realized savings already included toward the goal. Pledged is unpaid installments due this year. Projected is estimated future giving and expected savings, not commitments.</p>
    {revenueScenarioBreakdown(config, goal, expected).map(group => <div key={group.key}>
      <h3>{group.label} <small>Goal: {revenueMoney(group.targetCents)}</small></h3>
      <div className={styles.cashTableScroll}><table className={styles.cashTable}><thead><tr><th scope="col">Category</th>{REVENUE_SCENARIOS.map(key => <th scope="col" key={key}>{SCENARIO_LABELS[key]}</th>)}</tr></thead>
        <tbody>{[["counted", "Counted"], ["pledged", "Pledged"], ["projected", "Projected"], ["total", "Year-end total"], ["remaining", "Remaining to goal"]].map(([key, label]) => <tr key={key}>
          <th scope="row">{label}</th>{REVENUE_SCENARIOS.map(scenario => <td key={scenario}>{group.scenarios[scenario][key] === null ? "Awaiting source" : revenueMoney(group.scenarios[scenario][key])}</td>)}</tr>)}</tbody>
      </table></div>
    </div>)}
    <details><summary>How the scenarios work</summary>
      <p>Expected is the working estimate. Conservative uses 80% of the prior-year-based gift tax and budget-relieving cash estimates, plus the conservative amounts you enter for opportunities and prior-year funds. High-end uses your high-end entries; the prior-year-based estimates stay at Expected.</p>
      <p>Blank optional amounts use Expected. Pledged installments and savings do not change between scenarios, except where the salary allocation changes. Each scenario is an alternative, not additional funding.</p>
      <p><a href="#revenue-funding">Funding details</a> shows source amounts and dates. <a href="#revenue-manage">Manage Entries</a> is where authorized staff can change manual amounts.</p>
    </details>
  </section>;
}
