import { briefingDate, briefingMoney, outreachBriefingSummary } from "@/utils/outreachBriefing";
import styles from "./projectOutreach.module.css";

export function OutreachPledgeDetails({ context }) {
  if (!context) return null;
  return <aside className={styles.pledgeContext} aria-label="Saved pledge reminders">
    {context.installments.map(item => <p key={item.slot}>
      <strong>{item.status} pledge payment</strong>{" "}
      {briefingMoney(item.cents)} remaining / Due {briefingDate(item.date)}
    </p>)}
    {context.needsReview && <p>Some pledge details are incomplete or disagree. Check those payments in NXT.</p>}
    <small>Payments shown were unpaid when this list was updated. Recent payments may not appear yet.</small>
  </aside>;
}

export default function OutreachBriefing({ context, pledgeContext, updatedAt, today, compact = false }) {
  if (compact && !context?.gift && !context?.action && !context?.giftNeedsReview && !context?.actionNeedsReview && !pledgeContext) return null;
  const checked = new Date(updatedAt);
  const gift = context?.gift, action = context?.action;
  const content = <>
    <p className={styles.briefingSummary}>{outreachBriefingSummary(context, pledgeContext, today)}</p>
    {context?.giftNeedsReview && <p className={styles.warning}>Gift details disagree or are incomplete. Check the last gift in NXT.</p>}
    {context?.actionNeedsReview && <p className={styles.warning}>We could not identify one latest action. Check the recent actions in NXT.</p>}
    <OutreachPledgeDetails context={pledgeContext} />
    {!compact && <details className={styles.briefingDetails}>
      <summary>Gift and action details</summary>
      <dl className={styles.briefingFacts}>
        <div><dt>Last gift</dt><dd>{gift && !context.giftNeedsReview ? <>
          <strong>{gift.cents != null ? briefingMoney(gift.cents) : "Amount unavailable"}</strong>
          <span>{gift.date ? briefingDate(gift.date) : "Date unavailable"}</span>
          {gift.type && <span>{gift.type}</span>}{gift.fund && <span>{gift.fund}</span>}
        </> : "Not available in this list"}</dd></div>
        <div><dt>{action?.date > today ? "Upcoming NXT action" : "Latest NXT action"}</dt><dd>{action && !context.actionNeedsReview ? <>
          <strong>{action.date ? briefingDate(action.date) : "Date unavailable"}</strong>
          {action.type && <span>{action.type}</span>}{action.status && <span>{action.status}</span>}
          {action.summary && <span>{action.summary}</span>}{action.notes && action.notes !== action.summary && <span>{action.notes}</span>}
        </> : "Not available in this list"}</dd></div>
      </dl>
    </details>}
    <small>{updatedAt && Number.isFinite(checked.getTime()) ? `List updated ${checked.toLocaleString("en-US", {month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York",timeZoneName:"short"})}. ` : "List update date unavailable. "}Summary uses only the details in this list.</small>
  </>;
  return compact ? <details className={styles.callBriefing}><summary>Giving &amp; recent activity</summary>{content}</details>
    : <section className={styles.callBriefing} aria-label="Before you call"><h4>Before you call</h4>{content}</section>;
}
