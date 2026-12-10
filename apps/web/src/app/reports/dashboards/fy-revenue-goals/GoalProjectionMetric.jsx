import { revenueMoney } from "@/utils/fyRevenueGoals";
import styles from "./revenue.module.css";

export default function GoalProjectionMetric({ statement, withContingency = false }) {
  const value = key => statement?.rows.find(row => row.key === key)?.values.expected;
  const amount = cents => Number.isSafeInteger(cents) ? revenueMoney(cents) : "Awaiting projection";
  const additional = value("contingency"), remaining = value("remaining"), above = value("above");
  return <div>
    <dt>{withContingency ? "Year-end total with contingency" : "Projected year-end total"}</dt>
    <dd>{amount(value("total"))}</dd>
    {withContingency && <>
      <p className={styles.help}>Without contingency: {amount(value("without-contingency"))}</p>
      <p className={styles.help}>{additional === 0 ? "No contingency funding entered for this goal." : Number.isSafeInteger(additional)
        ? `Adds ${revenueMoney(additional)} in optional contingency funding.` : "Contingency funding is unavailable. The combined total cannot be shown yet."}</p>
      {Number.isSafeInteger(remaining) && <p className={styles.goalSurplus}>{above > 0 ? `${revenueMoney(above)} above goal with contingency` : `${revenueMoney(remaining)} remaining with contingency`}</p>}
    </>}
    {!withContingency && above > 0 && <p className={styles.goalSurplus}>{revenueMoney(above)} projected above goal</p>}
  </div>;
}
