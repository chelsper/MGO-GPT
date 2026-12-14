import { useState } from "react";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { installmentDateLabel } from "@/utils/fyBudgetPledges";
import { impactReceiptRows } from "@/utils/impactGiftAllocations";
import { previewAmount } from "@/utils/revenueChangePreview";
import RevenueChangePreview from "./RevenueChangePreview";
import styles from "./revenue.module.css";

const dollars = cents => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
const pageSize = 10;

export default function ImpactGiftList({ snapshot, salary, config, revision, busy, draft, onEdit, onSave, onReload }) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const rows = impactReceiptRows(snapshot, salary);
  const matches = rows.filter(row => [row.donor, row.date, row.type, row.giftId, revenueMoney(row.cents)]
    .some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  const current = Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1));
  const disabled = busy || Boolean(draft);
  return <div className={styles.impactList} id="impact-gifts">
    <h3>Impact Fund gifts &amp; payments</h3>
    <p className={styles.help}>Use <strong>Refresh all dashboard sources</strong> to update payments and unpaid balances together. New payments that match a planned installment use its Expected split.</p>
    <p className={styles.help}>Adjusting a payment changes only this report, not NXT or the unpaid pledge. Payments without a split fill the campaign goal first, then go to P&amp;L.</p>
    {salary?.manualImpactToRevenueCents > 0 && <p>The saved splits below are unchanged. The report applies {revenueMoney(salary.manualImpactToRevenueCents)} above the Campaign goal to P&amp;L.</p>}
    {rows.some(row => !row.donor || !row.date || !row.type) && <p className={styles.help}>To show missing details, include Constituent Name, Gift Date and Gift Type in query 31075 and refresh cash totals.</p>}
    <label>Find a gift or payment<input type="search" value={search} disabled={disabled} placeholder="Donor, date, type or amount"
      onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
    {!matches.length && <p>No matching payments.</p>}
    {matches.slice(current * pageSize, (current + 1) * pageSize).map(row => {
      const inYear = !row.date || (row.date >= config.startsOn && row.date <= config.endsOn);
      const canAdjust = inYear && row.cents > 0 && Number.isSafeInteger(row.campaignCents);
      const updated = row.allocation;
      const inherited = updated?.source === "pledge";
      const tag = row.needsReview ? "Review split" : inherited ? "From pledge" : updated ? "Saved split" : "Automatic";
      return <article key={row.key} className={styles.impactGift}>
        <div className={styles.impactSummary}>
          <div><strong>{row.donor || `Gift #${row.giftId}`}</strong>
            <p>{[row.date && installmentDateLabel(row.date), row.type, row.donor && `Gift #${row.giftId}`, row.splitId && `Split #${row.splitId}`].filter(Boolean).join(" / ")}</p>
            <small>{tag}{inherited ? `: ${updated.reason}, due ${installmentDateLabel(updated.dueDate)}`
              : updated && ` by ${updated.updatedBy}: ${updated.reason}`}</small>
          </div>
          <dl>{[["Received", row.cents], ["P&L", row.revenueCents], ["Campaign", row.campaignCents], ["Excluded", row.excludedCents]].map(([label, cents]) =>
            <div key={label}><dt>{label}</dt><dd>{revenueMoney(cents)}</dd></div>)}</dl>
          {canAdjust && <button type="button" disabled={disabled} onClick={() => onEdit({ key: row.key, revision,
            revenueAmount: dollars(row.revenueCents), campaignAmount: dollars(row.campaignCents),
            excludedAmount: dollars(row.excludedCents), reason: "", reset: false })}>Adjust allocation</button>}
        </div>
        {row.needsReview && <p className={styles.goalNotice}>{row.pendingPledge
          ? "We could not confirm the pledge split. This payment uses automatic allocation for now. Refresh cash totals to check again or adjust the split."
          : "This payment changed. Its previous split no longer applies. Automatic allocation is in use."}</p>}
        {!inYear && <p className={styles.goalNotice}>This date is outside the goal year. Check the cash query.</p>}
        {draft?.key === row.key && <ImpactEditor {...{ row, draft, busy, onEdit, onSave, onReload }} />}
      </article>;
    })}
    {matches.length > pageSize && <div className={styles.cashActions}>
      <button type="button" disabled={disabled || !current} onClick={() => setPage(current - 1)}>Previous</button>
      <span>Page {current + 1} of {Math.ceil(matches.length / pageSize)}</span>
      <button type="button" disabled={disabled || (current + 1) * pageSize >= matches.length} onClick={() => setPage(current + 1)}>Next</button>
    </div>}
  </div>;
}

function previewSplit(row, draft) {
  if (draft.reset) return { allocation: null };
  try {
    const revenueCents = previewAmount(draft.revenueAmount), campaignCents = previewAmount(draft.campaignAmount);
    const excludedCents = previewAmount(draft.excludedAmount);
    const left = row.cents - revenueCents - campaignCents - excludedCents;
    if (left > 0) return { error: `${revenueMoney(left)} left to allocate.` };
    if (left < 0) return { error: `Over by ${revenueMoney(-left)}. Reduce one or more amounts.` };
    return { allocation: { revenueCents, campaignCents, excludedCents } };
  } catch {
    return { error: "Enter a nonnegative dollar amount in each box. Use 0 if none applies." };
  }
}

function ImpactEditor({ row, draft, busy, onEdit, onSave, onReload }) {
  const { allocation, error } = previewSplit(row, draft);
  const update = patch => onEdit({ ...draft, ...patch, error: "" });
  return <form aria-label="Impact Fund allocation" className={styles.impactEditor} onSubmit={event => {
    event.preventDefault();
    if (!error && !busy && draft.reason.trim() && !draft.stale) onSave();
  }}>
    <fieldset disabled={busy || draft.stale}>
      <legend>Allocate {revenueMoney(row.cents)} received</legend>
      {(row.allocation || row.needsReview) && <label className={styles.check}>
        <input type="checkbox" checked={draft.reset} onChange={e => update({ reset: e.target.checked })} />Use automatic allocation</label>}
      {!draft.reset && <>
        <p className={styles.help}>Enter all three amounts. Excluded cash stays in the received total but counts toward neither goal.</p>
        <div className={styles.impactFields}>
          {[["revenueAmount", "P&L"], ["campaignAmount", "Campaign"], ["excludedAmount", "Excluded"]].map(([name, label]) =>
            <label key={name}>{label} amount ($)<input name={name} inputMode="decimal" value={draft[name]} required
              onChange={e => update({ [name]: e.target.value })} /></label>)}
        </div>
        <p role="status" className={error ? styles.goalNotice : styles.help}>{error || "All funds allocated."}</p>
      </>}
      <label>Reason for this split (required)<input required maxLength={500} value={draft.reason} onChange={e => update({ reason: e.target.value })} /></label>
      {!error && <RevenueChangePreview change={{ kind: "impact", key: row.key, allocation }} />}
    </fieldset>
    {draft.error && <p role="alert" className={styles.error}>{draft.error}</p>}
    <div className={styles.cashActions}>
      {draft.stale ? <button type="button" disabled={busy} onClick={onReload}>Reload saved totals</button>
        : <button className={styles.primary} type="submit" disabled={busy || Boolean(error) || !draft.reason.trim()}>{busy ? "Saving..." : draft.reset ? "Restore automatic allocation" : "Save allocation"}</button>}
      <button type="button" disabled={busy} onClick={() => onEdit(null)}>Cancel</button>
    </div>
  </form>;
}
