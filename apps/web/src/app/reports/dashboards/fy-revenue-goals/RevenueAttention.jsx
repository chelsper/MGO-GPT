import { useState } from "react";
import { revenueAttention, REVENUE_SOURCE_REVIEW_DAYS } from "@/utils/revenueAttention";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import styles from "./revenue.module.css";

export default function RevenueAttention({ sources, checking, canManage, now }) {
  const [expanded, setExpanded] = useState(false);
  const result = revenueAttention(sources, now), items = result.items;
  return <section className={styles.attention} aria-labelledby="revenue-attention-heading">
    <header><div><h2 id="revenue-attention-heading">Needs attention</h2>
      <p>{checking ? "Checking saved information..." : !result.available ? "Review checks are not available yet." : items.length
        ? `${items.length} ${items.length === 1 ? "item to review" : "items to review"}. Opening an item does not change totals or refresh NXT.`
        : "No items flagged by these checks. This is not a full reconciliation of the report."}</p></div>
      {!checking && items.length > 0 && <span className={styles.attentionCount} aria-label={`${items.length} review items`}>{items.length}</span>}
    </header>
    {!checking && result.available && <>
      {!!items.length && <ul className={styles.attentionList}>{(expanded ? items : items.slice(0, 5)).map(item => <li key={item.id}>
        <div><span className={styles.attentionGroup}>{item.group}</span><h3>{item.title}</h3><p>{item.detail}</p>
          {item.cents !== null && <p className={styles.attentionAmount}>Entry amount: {revenueMoney(item.cents)}</p>}</div>
        <a href={`#${item.target}`} aria-label={`Review ${item.title}`}>{canManage ? "Review item" : "View details"}</a>
      </li>)}</ul>}
      {items.length > 5 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? "Show fewer items" : `Show all ${items.length} items`}</button>}
      <p className={styles.help}>Current-year source reminders appear after {REVENUE_SOURCE_REVIEW_DAYS} days. Saved prior-year history does not need a daily refresh.
        {!canManage && " Ask a report manager to update entries or sources."}</p>
    </>}
  </section>;
}
