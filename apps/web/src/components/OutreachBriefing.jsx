import { briefingDate, briefingMoney, outreachBriefingSections } from "@/utils/outreachBriefing";
import DonorBriefingContent from "./DonorBriefingContent";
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

export default function OutreachBriefing({ context, pledgeContext, updatedAt, today, compact = false, portfolio }) {
  if (compact && !context?.gift && !context?.action && !context?.giftNeedsReview && !context?.actionNeedsReview && !pledgeContext) return null;
  const checked = new Date(updatedAt);
  const newerActivity = new Set(["gift", "action"].filter(kind =>
    Date.parse(portfolio?.activityCheckedAt?.[kind]) >= (Number.isFinite(checked.getTime()) ? checked.getTime() : 0)));
  const savedSections = (portfolio?.sections || []).filter(section => !["gift", "action"].includes(section.key) || newerActivity.has(section.key));
  const savedKeys = new Set(savedSections.map(section => section.key));
  const gift = !newerActivity.has("gift") && context?.gift, action = !newerActivity.has("action") && context?.action;
  const querySections = outreachBriefingSections(context, pledgeContext, today).filter(section => !savedKeys.has(section.key) && !newerActivity.has(section.key));
  const order = ["relationship", "giving", "gift", "action", "pledges", "opportunities", "next-step"];
  const sections = [...savedSections, ...querySections].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    .map(section => section.key === "pledges" ? { ...section, details: <OutreachPledgeDetails context={pledgeContext} /> } : section);
  const content = <DonorBriefingContent sections={sections}
    intro="A quick read of the information already saved for this constituent."
    emptyText="Giving and activity details are not available in this list yet."
    note={<>{updatedAt && Number.isFinite(checked.getTime()) ? `Call list updated ${checked.toLocaleString("en-US", {month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York",timeZoneName:"short"})}. ` : "List update date unavailable. "}Saved portfolio details show their own check dates. Recent changes in NXT may not appear yet.</>}>
    {context?.giftNeedsReview && !newerActivity.has("gift") && <p className={styles.warning}>Gift details disagree or are incomplete. Check the last gift in NXT.</p>}
    {context?.actionNeedsReview && !newerActivity.has("action") && <p className={styles.warning}>We could not identify one latest action. Check the recent actions in NXT.</p>}
    {(gift || action) && <details className={styles.briefingDetails}>
      <summary>Gift and action details</summary>
      <dl className={styles.briefingFacts}>
        {!newerActivity.has("gift") && <div><dt>Last gift</dt><dd>{gift && !context.giftNeedsReview ? <>
          <strong>{gift.cents != null ? briefingMoney(gift.cents) : "Amount unavailable"}</strong>
          <span>{gift.date ? briefingDate(gift.date) : "Date unavailable"}</span>
          {gift.type && <span>{gift.type}</span>}{gift.fund && <span>{gift.fund}</span>}
        </> : "Not available in this list"}</dd></div>}
        {!newerActivity.has("action") && <div><dt>{action?.date > today ? "Upcoming NXT action" : "Latest NXT action"}</dt><dd>{action && !context.actionNeedsReview ? <>
          <strong>{action.date ? briefingDate(action.date) : "Date unavailable"}</strong>
          {action.type && <span>{action.type}</span>}{action.status && <span>{action.status}</span>}
          {action.summary && <span>{action.summary}</span>}{action.notes && action.notes !== action.summary && <span>{action.notes}</span>}
        </> : "Not available in this list"}</dd></div>}
      </dl>
    </details>}
  </DonorBriefingContent>;
  return compact ? <details className={`${styles.callBriefing} donor-briefing`}><summary>Donor briefing</summary>{content}</details>
    : <section className={`${styles.callBriefing} donor-briefing`} aria-label="Donor briefing"><h4>Donor briefing</h4>{content}</section>;
}
