import { useEffect, useRef, useState } from "react";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import { installmentDateLabel } from "@/utils/fyBudgetPledges";
import { SAVINGS_CATEGORIES, SAVINGS_STATUSES } from "@/utils/manualRevenueSavings";
import styles from "./revenue.module.css";
import { revenueReviewTarget } from "@/utils/revenueAttention";
import RevenueChangePreview from "./RevenueChangePreview";

const API = "/api/reports/fy-revenue-goals/manual-savings";
const blank = () => ({ key: null, label: "", category: "", amount: "", status: "", date: "", reason: "", confirmed: false });
export default function ManualSavingsPanel({ savings, loadError, canManage, managementMode = true, onChange, onRefreshBlockedChange }) {
  const [draft, setDraft] = useState(null), [operation, setOperation] = useState("save");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [needsReload, setNeedsReload] = useState(false), [accessLost, setAccessLost] = useState(false);
  const [draftRevision, setDraftRevision] = useState(null);
  const requestRef = useRef(null), pending = useRef(false);
  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => { onRefreshBlockedChange?.(busy || Boolean(draft)); }, [busy, draft, onRefreshBlockedChange]);
  const available = savings && !accessLost;
  const active = available ? savings.entries.filter(item => !item.archived) : [];
  const archived = available ? savings.entries.filter(item => item.archived) : [];
  const canEdit = canManage && managementMode && available && savings.activeFiscalYear;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  function begin(item, mode = "save") {
    setOperation(mode); setNotice(""); setError("");
    setDraftRevision(savings.revision);
    setDraft(item ? { ...item, amount: (item.cents / 100).toFixed(2), date: item.date || "", reason: "", confirmed: false } : blank());
  }
  const update = (key, value) => setDraft(previous => ({ ...previous, [key]: value,
    ...(key === "status" ? { date: "" } : {}), ...(key !== "confirmed" ? { confirmed: false } : {}) }));
  async function submit(reload = false) {
    if (pending.current || (!reload && (needsReload || !canEdit))) return;
    pending.current = true; setBusy(true); setError(""); setNotice("");
    const controller = new AbortController(); requestRef.current = controller;
    try {
      const options = { cache: "no-store", signal: controller.signal };
      if (!reload) Object.assign(options, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, revision: draftRevision, input: {
          key: draft.key, label: draft.label, category: draft.category, amount: draft.amount,
          status: draft.status, date: draft.date, reason: draft.reason, confirmed: draft.confirmed,
        } }) });
      const response = await fetch(API, options);
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.error || "Savings could not be saved."), { status: response.status });
      if (!result.savings?.period || !Array.isArray(result.savings.entries) || !result.savings.totals)
        throw new Error("The save response could not be confirmed. Reload saved savings before trying again.");
      onChange(result.savings); setNeedsReload(false); setAccessLost(false);
      if (reload) {
        setDraftRevision(result.savings.revision);
        setDraft(previous => previous && { ...previous, confirmed: false });
        setNotice("Saved savings reloaded. Your unsaved form is kept; check whether your change is already saved before continuing.");
      } else { setDraft(null); setNotice("Savings saved. Nothing changed in NXT."); }
    } catch (e) {
      if (e.name !== "AbortError") {
        setError(e.message); setNeedsReload(true);
        if ([401, 403].includes(e.status)) { setAccessLost(true); setDraft(null); onChange(null); }
      }
    } finally { pending.current = false; if (!controller.signal.aborted) setBusy(false); }
  }
  const table = (entries, label) => <div className={styles.cashTableScroll} role="region" aria-label={label} tabIndex={0}>
    <table className={`${styles.cashTable} ${styles.editableTable}`}><thead><tr>
      <th scope="col">Description</th><th scope="col">Savings type</th><th scope="col">Status</th><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">Notes</th>{canEdit && <th scope="col">Actions</th>}
    </tr></thead><tbody>{entries.map(item => <tr key={item.key} id={!item.archived ? revenueReviewTarget("saving", item.key) : undefined}>
      <th scope="row">{item.label}</th><td>{SAVINGS_CATEGORIES[item.category]}</td>
      <td><span className={styles.receiptBadge} data-status={item.status === "realized" ? "received" : "expected"}>{SAVINGS_STATUSES[item.status]}</span></td>
      <td>{item.date ? installmentDateLabel(item.date) : "Date not yet known"}</td><td>{revenueMoney(item.cents)}</td>
      <td>{item.reason}{item.updatedAt && <small>{item.updatedBy} / {new Date(item.updatedAt).toLocaleString()}</small>}</td>
      {canEdit && <td><div className={styles.cashActions}>
        {!item.archived && <button disabled={busy || Boolean(draft) || needsReload} aria-label={`Edit savings: ${item.label}`} onClick={() => begin(item)}>Edit</button>}
        <button disabled={busy || Boolean(draft) || needsReload} aria-label={`${item.archived ? "Restore" : "Archive"} savings: ${item.label}`}
          onClick={() => begin(item, item.archived ? "restore" : "archive")}>{item.archived ? "Restore" : "Archive"}</button>
      </div></td>}
    </tr>)}</tbody></table>
  </div>;
  return <section className={styles.cashPanel} aria-labelledby="manual-savings-heading" id="manual-savings">
    <header className={styles.cashHeader}><div><p className={styles.eyebrow}>EXPENSE SAVINGS{available && ` / ${savings.period.label}`}</p>
      <h2 id="manual-savings-heading">Operating &amp; salary savings</h2>
      <p className={styles.help}>Track costs avoided or reduced, separately from gifts and cash received. Realized means the saving has happened; Expected means it is still planned.</p>
    </div>{canEdit && <button className={styles.primary} disabled={busy || Boolean(draft) || needsReload} onClick={() => begin(null)}>Add savings</button>}</header>
    {(error || loadError || !available) && <div className={styles.error} role="alert">
      {error || loadError || "Saved savings are unavailable. Reload them rather than treating missing information as zero."}
      <button disabled={busy} onClick={() => submit(true)}>Reload saved savings</button>
    </div>}
    {notice && <p role="status">{notice}</p>}
    {available && <>
      <div className={styles.savingsTotals} aria-label="Savings totals">{Object.entries(SAVINGS_CATEGORIES).map(([key, label]) => <article key={key}>
        <h3>{label}</h3><dl><div><dt>Realized</dt><dd>{revenueMoney(savings.totals[key].realizedCents)}</dd></div>
          <div><dt>Expected</dt><dd>{revenueMoney(savings.totals[key].expectedCents)}</dd></div>
          <div><dt>Total savings</dt><dd>{revenueMoney(savings.totals[key].totalCents)}</dd></div></dl>
      </article>)}</div>
      <p className={styles.help}>Realized operating savings count toward the unrestricted goal; realized salary savings count toward the campaign funding goal. Expected savings appear in the bars and year-end projections, not the Counted + pledged headline. Savings are never labeled cash received. Realized salary savings can free up Impact Fund cash for the unrestricted goal.</p>
      {!savings.activeFiscalYear && <p className={styles.help}>These are saved {savings.period.label} entries. Update the fiscal-year configuration before making changes.</p>}
      {canEdit && draft && <form className={styles.setup} aria-label="Savings entry" onSubmit={e => { e.preventDefault(); submit(); }}><fieldset disabled={busy}>
        <legend>{operation === "archive" ? `Archive ${draft.label}` : operation === "restore" ? `Restore ${draft.label}` : draft.key ? `Edit ${draft.label}` : "Add savings"}</legend>
        {operation === "save" ? <div className={styles.formGrid}>
          <label>Savings description<input required maxLength={150} value={draft.label} onChange={e => update("label", e.target.value)} /></label>
          <label>Savings type<select required value={draft.category} onChange={e => update("category", e.target.value)}>
            <option value="" disabled>Choose a savings type</option>{Object.entries(SAVINGS_CATEGORIES).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>Savings amount<input required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={draft.amount} onChange={e => update("amount", e.target.value)} /></label>
        </div> : <p>{revenueMoney(Number(draft.amount) * 100)} in {SAVINGS_CATEGORIES[draft.category].toLowerCase()} will be {operation === "archive" ? "removed from" : "added back to"} savings totals. The entry and history are kept.</p>}
        {operation !== "archive" && <div className={styles.formGrid}>
          <label>Savings status<select required value={draft.status} onChange={e => update("status", e.target.value)}>
            <option value="" disabled>Choose Realized or Expected</option>{Object.entries(SAVINGS_STATUSES).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          {draft.status && <label>{draft.status === "realized" ? "Date realized" : "Expected savings date (optional)"}
            <input type="date" required={draft.status === "realized"} min={savings.period.startsOn}
              max={draft.status === "realized" && today < savings.period.endsOn ? today : savings.period.endsOn}
              value={draft.date} onChange={e => update("date", e.target.value)} /></label>}
        </div>}
        <label>Savings note or reason<input required maxLength={500} value={draft.reason} onChange={e => update("reason", e.target.value)} /></label>
        {operation !== "archive" && <label className={styles.check}><input type="checkbox" checked={draft.confirmed} onChange={e => update("confirmed", e.target.checked)} />
          I have checked this amount and status. These savings are not also entered as a manual contribution or another savings entry.</label>}
        <RevenueChangePreview change={{ kind: "savings", operation, revision: draftRevision, draft }}
          unavailable={needsReload ? "Reload saved savings before relying on this preview. Your unsaved form is kept." : null} />
        <div className={styles.cashActions}><button className={styles.primary} disabled={needsReload || !draft.reason.trim() || (operation !== "archive" && (!draft.confirmed || !draft.status))}>
          {operation === "archive" ? "Archive savings" : operation === "restore" ? "Restore savings" : "Save savings"}</button>
          <button type="button" onClick={() => setDraft(null)}>Cancel</button></div>
      </fieldset></form>}
      {active.length ? table(active, "Active savings") : <p>No savings entered yet.{canEdit && " Add an operating or salary saving to begin."}</p>}
      {archived.length > 0 && <details hidden={canManage && !managementMode} className={styles.details}><summary>Archived savings ({archived.length})</summary>{table(archived, "Archived savings")}</details>}
      <details hidden={canManage && !managementMode} className={styles.details}><summary>Savings change history ({savings.historyCount})</summary>
        {savings.history.length ? <><p>Most recent 25 changes. The full history is retained.</p><ol>{savings.history.map((event, index) => <li key={`${event.at}:${index}`}>
          <strong>{event.after.label}</strong>: {event.operation} / {event.by} / {new Date(event.at).toLocaleString()}<br />
          {event.before ? `${SAVINGS_CATEGORIES[event.before.category]} / ${revenueMoney(event.before.cents)} / ${SAVINGS_STATUSES[event.before.status]}` : "New entry"} to {event.after.archived ? "Archived (not counted)" : `${SAVINGS_CATEGORIES[event.after.category]} / ${revenueMoney(event.after.cents)} / ${SAVINGS_STATUSES[event.after.status]}`}. {event.reason}
        </li>)}</ol></> : <p>No changes yet.</p>}
      </details>
    </>}
  </section>;
}
