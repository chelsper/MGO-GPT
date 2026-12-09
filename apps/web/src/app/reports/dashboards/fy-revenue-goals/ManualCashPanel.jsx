import { useEffect, useState } from "react";
import { EXISTING_CASH_LABEL, revenueMoney } from "@/utils/fyRevenueGoals";
import { installmentDateLabel } from "@/utils/fyBudgetPledges";
import { contributionReceiptStatus, contributionFundingSource, MANUAL_FUNDING_SOURCES, manualContributionTotals, manualFundingSourceTotals, RECEIPT_STATUS_LABELS } from "@/utils/manualRevenueContributions";
import styles from "./revenue.module.css";
import { revenueReviewTarget } from "@/utils/revenueAttention";
import RevenueChangePreview from "./RevenueChangePreview";

const API = "/api/reports/fy-revenue-goals/manual-cash";
const blank = () => ({ key: null, label: "", amount: "", conservativeAmount: "", highEndAmount: "", fundingSource: "", status: "", receivedDate: "", expectedDate: "", reason: "", confirmed: false });
export default function ManualCashPanel({ config, canManage: permission, managementMode = true, onChange, onRefreshBlockedChange }) {
  const canManage = permission && managementMode;
  const [draft, setDraft] = useState(null), [operation, setOperation] = useState("save");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const refreshBlocked = busy || Boolean(draft);
  useEffect(() => { onRefreshBlockedChange?.(refreshBlocked); }, [refreshBlocked, onRefreshBlockedChange]);
  const manual = config?.manual;
  if (!manual) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const active = manual.entries.filter(item => !item.archived), archived = manual.entries.filter(item => item.archived);
  const totals = manualContributionTotals(active), sourceTotals = manualFundingSourceTotals(active);
  const begin = (item, mode = "save") => { setOperation(mode); setError(""); setNotice(""); setDraft({ ...(item ? { ...item, amount: (item.cents / 100).toFixed(2),
    conservativeAmount: item.conservativeCents == null ? "" : (item.conservativeCents / 100).toFixed(2), highEndAmount: item.highEndCents == null ? "" : (item.highEndCents / 100).toFixed(2),
    fundingSource: contributionFundingSource(item), status: contributionReceiptStatus(item) === "unclassified" ? "" : item.status, receivedDate: item.receivedDate || "", expectedDate: item.expectedDate || "", reason: "", confirmed: false } : blank()), revision: manual.revision }); };
  const update = (key, value) => setDraft({ ...draft, [key]: value,
    ...(key === "status" ? value === "expected" ? { receivedDate: "" } : { expectedDate: "" } : {}),
    ...(key !== "confirmed" ? { confirmed: false } : {}) });
  async function submit(reload = false) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(API, { cache: "no-store", ...(!reload ? { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, revision: draft.revision, input: { key: draft.key, label: draft.label, amount: draft.amount,
          conservativeAmount: draft.conservativeAmount, highEndAmount: draft.highEndAmount, fundingSource: draft.fundingSource,
          status: draft.status, receivedDate: draft.receivedDate, expectedDate: draft.expectedDate, reason: draft.reason, confirmed: draft.confirmed } }) } : {}) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The entry could not be saved.");
      onChange(result.goal);
      if (!reload) { setDraft(null); setNotice("Saved. The goal and receipt-status totals now reflect this change. Nothing changed in NXT."); }
      else { setDraft(previous => previous ? { ...previous, revision: result.goal.manual.revision, confirmed: false } : previous);
        setNotice("Saved entries reloaded. Your unsaved form is still here; check it before saving."); }
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const rows = entries => entries.map(item => <tr key={item.key} id={!item.archived ? revenueReviewTarget("cash", item.key) : undefined}><th scope="row">{item.label}<small>{MANUAL_FUNDING_SOURCES[contributionFundingSource(item)]}</small></th>
    <td><span className={styles.receiptBadge} data-status={contributionReceiptStatus(item)}>{RECEIPT_STATUS_LABELS[contributionReceiptStatus(item)]}</span></td>
    <td>{contributionReceiptStatus(item) === "expected" ? (item.expectedDate ? installmentDateLabel(item.expectedDate) : "Date not yet known")
      : item.receivedDate ? <>{installmentDateLabel(item.receivedDate)}{contributionReceiptStatus(item) === "unclassified" && <small>Previously saved date; receipt needs review</small>}</> : "No date recorded"}</td><td>{revenueMoney(item.cents)}<small>Conservative {revenueMoney(item.conservativeCents ?? item.cents)} / High-end {revenueMoney(item.highEndCents ?? item.cents)}</small></td>
    <td>{item.reason}{item.updatedAt && <small>{item.updatedBy} · {new Date(item.updatedAt).toLocaleString()}</small>}</td>
    {canManage && <td><div className={styles.cashActions}>{!item.archived && <button aria-label={`Edit ${item.label}`} disabled={busy || Boolean(draft)} onClick={() => begin(item)}>Edit</button>}
      <button aria-label={`${item.archived ? "Restore" : "Archive"} ${item.label}`} disabled={busy || Boolean(draft)} onClick={() => begin(item, item.archived ? "restore" : "archive")}>{item.archived ? "Restore" : "Archive"}</button></div></td>}</tr>);
  const table = entries => <div className={styles.cashTableScroll} role="region" aria-label="Manual contributions" tabIndex={0}><table className={`${styles.cashTable} ${styles.editableTable}`}>
    <thead><tr><th scope="col">Description</th><th scope="col">Receipt status</th><th scope="col">Receipt / expected date</th><th scope="col">Amount</th><th scope="col">Notes</th>{canManage && <th scope="col">Actions</th>}</tr></thead>
    <tbody>{rows(entries)}</tbody></table></div>;
  return <section className={styles.cashPanel} aria-labelledby="manual-cash-heading"><header className={styles.cashHeader}><div>
    <p className={styles.eyebrow}>MANUAL ENTRIES · {config.label}</p><h2 id="manual-cash-heading">{EXISTING_CASH_LABEL}</h2>
    <p className={styles.help}>Separate unused prior-year funds from other current-year revenue, such as endowment and LINE funding. Both are entered manually and approved by Finance toward this year's P&amp;L, not pulled from NXT as new cash gifts. Each entry counts once.</p></div>
    {canManage && <button className={styles.primary} disabled={busy || Boolean(draft)} onClick={() => begin(null)}>Add contribution</button>}</header>
    {error && <div className={styles.error} role="alert">{error} <button disabled={busy} onClick={() => submit(true)}>Reload manual entries</button></div>}
    {notice && <p role="status">{notice}</p>}
    <p><strong>{revenueMoney(totals.totalCents)}</strong> counted toward goal from {active.length} active entries</p>
    <dl className={styles.receiptTotals} aria-label="Manual funding sources">{Object.entries(MANUAL_FUNDING_SOURCES).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{revenueMoney(sourceTotals[key])}</dd></div>)}</dl>
    <dl className={styles.receiptTotals} aria-label="Manual contribution status totals">
      <div><dt>Received</dt><dd>{revenueMoney(totals.receivedCents)}</dd></div>
      <div><dt>Expected</dt><dd>{revenueMoney(totals.expectedCents)}</dd></div>
      {totals.unclassifiedCount > 0 && <div><dt>Needs review</dt><dd>{revenueMoney(totals.unclassifiedCents)}</dd></div>}
    </dl>
    {totals.unclassifiedCount > 0 && <p className={styles.help}>{totals.unclassifiedCount} existing {totals.unclassifiedCount === 1 ? "entry needs" : "entries need"} a receipt status. These amounts remain counted toward the goal, but are not labeled received or expected until reviewed. Previously saved dates and notes are preserved.</p>}
    {canManage && draft && <form className={styles.setup} aria-label="Manual contribution" onSubmit={e => { e.preventDefault(); submit(); }}><fieldset disabled={busy}>
      <legend>{operation === "archive" ? `Archive ${draft.label}` : operation === "restore" ? `Restore ${draft.label}` : draft.key ? `Edit ${draft.label}` : "Add contribution"}</legend>
      {operation === "save" ? <div className={styles.formGrid}>
        <label>Description or receipt reference<input required maxLength={150} value={draft.label} onChange={e => update("label", e.target.value)} /></label>
        <label>Funding source<select required value={draft.fundingSource} onChange={e => update("fundingSource", e.target.value)}><option value="" disabled>Choose a funding source</option>{Object.entries(MANUAL_FUNDING_SOURCES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Contribution amount<input required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={draft.amount} onChange={e => update("amount", e.target.value)} /></label>
        <label>Conservative amount (optional)<input inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={draft.conservativeAmount} onChange={e => update("conservativeAmount", e.target.value)} /></label>
        <label>High-end amount (optional)<input inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={draft.highEndAmount} onChange={e => update("highEndAmount", e.target.value)} /></label>
      </div> : <p>{revenueMoney(Number(draft.amount) * 100)} will be {operation === "archive" ? "removed from" : "added back to"} the goal total. The entry and its history are kept.</p>}
      {operation === "save" && <p className={styles.help}>Contribution amount is the Expected scenario and stays in the headline. Blank scenario amounts use Expected; enter 0 explicitly if appropriate. Conservative cannot exceed Expected; High-end cannot be lower.</p>}
      {operation !== "archive" && <div className={styles.formGrid}>
        <label>Receipt status<select required value={draft.status} onChange={e => update("status", e.target.value)}>
          <option value="" disabled>Choose Received or Expected</option><option value="received">Received</option><option value="expected">Expected</option>
        </select></label>
        {draft.status === "received" && <label>Receipt date{draft.origin === "initial" && " (optional for original entries)"}<input type="date" required={draft.origin !== "initial"} max={today} value={draft.receivedDate} onChange={e => update("receivedDate", e.target.value)} /></label>}
        {draft.status === "expected" && <label>Expected date (optional)<input type="date" min={config.startsOn} max={config.endsOn} value={draft.expectedDate} onChange={e => update("expectedDate", e.target.value)} /></label>}
      </div>}
      <label>Reason or source note<input required maxLength={500} value={draft.reason} onChange={e => update("reason", e.target.value)} /></label>
      {operation !== "archive" && <label className={styles.check}><input type="checkbox" checked={draft.confirmed} onChange={e => update("confirmed", e.target.checked)} />
        {draft.status === "expected" ? "I have checked the saved Expected receipt status." : draft.status === "received" ? "This contribution has been received." : "I have checked this contribution's receipt status."} Finance has approved this amount toward this year's goal. It is not already counted in budget-relieving cash, pledge installments, the 10% re-investment amount, or another manual entry.</label>}
      <RevenueChangePreview change={{ kind: "cash", operation, revision: draft.revision, draft }}
        unavailable={error ? "Reload manual entries before relying on this preview. Your unsaved form is kept." : null} />
      <div className={styles.cashActions}><button className={styles.primary} disabled={!draft.reason.trim() || (operation !== "archive" && (!draft.confirmed || !["received", "expected"].includes(draft.status))) || (operation === "save" && !Object.hasOwn(MANUAL_FUNDING_SOURCES, draft.fundingSource))}>{operation === "archive" ? "Archive entry" : operation === "restore" ? "Restore entry" : "Save contribution"}</button>
        <button type="button" onClick={() => setDraft(null)}>Cancel</button></div>
    </fieldset></form>}
    {table(active)}
    {archived.length > 0 && <details hidden={permission && !managementMode} className={styles.details}><summary>Archived entries ({archived.length})</summary>{table(archived)}</details>}
    <details hidden={permission && !managementMode} className={styles.details}><summary>Recent changes ({manual.historyCount})</summary>
      {manual.history.length ? <><p>Most recent 25 changes. The full change history is retained in the app.</p><ol>{manual.history.map((event, index) => <li key={`${event.at}:${index}`}>
        <strong>{event.operation === "goals" ? "Annual goals" : event.after?.label || event.before?.label}</strong>: {event.operation} · {event.by} · {new Date(event.at).toLocaleString()}<br />
        {event.operation === "goals" ? `Unrestricted ${revenueMoney(event.after.unrestrictedCents)}; campaign funding ${revenueMoney(event.after.salaryCents)}.` : <>{event.before ? `${revenueMoney(event.before.cents)} / ${RECEIPT_STATUS_LABELS[contributionReceiptStatus(event.before)]}` : "New entry"} to {event.after.archived ? "Archived (not counted)" : `${revenueMoney(event.after.cents)} / ${RECEIPT_STATUS_LABELS[contributionReceiptStatus(event.after)]}`}. </>}{event.reason}
      </li>)}</ol></> : <p>No changes yet. The original entries have been preserved.</p>}
    </details>
  </section>;
}
