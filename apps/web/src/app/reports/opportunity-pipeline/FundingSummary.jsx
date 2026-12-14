"use client";

import { useEffect, useState } from "react";
import { formatCalendarDate } from "@/utils/prospectActivity";
import styles from "./pipeline.module.css";

const money = value => value == null ? "Not recorded" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
const date = value => formatCalendarDate(value, { month: "short", day: "numeric", year: "numeric" }) || "Not recorded";
const confirmedTime = value => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(value));
const states = {
  confirmed: "Funding confirmed in NXT",
  pending: "Awaiting NXT confirmation",
  unverified: "Funding recorded; confirmation history unavailable",
  not_funded: "No confirmed funding recorded",
};

function GiftDetails({ gift }) {
  return <><strong>{gift.id ? `Gift ${gift.id}` : "Saved gift link"}{gift.selectedForFunding ? " / Selected when funding" : ""}</strong>
    {gift.needsReview ? <p>Saved copies of this gift link differ. Review the link before relying on its amount.</p> : <>
      <dl><div><dt>Gift date</dt><dd>{date(gift.date)}</dd></div><div><dt>Full gift amount</dt><dd>{money(gift.amount)}</dd></div>
        <div><dt>Amount applied to opportunity</dt><dd>{money(gift.appliedAmount)}</dd></div></dl>
      <p>{[gift.type, gift.fund].filter(Boolean).join(" / ") || "Gift type and fund not recorded"}</p>
    </>}</>;
}

export default function FundingSummary({ row, reloadKey = 0 }) {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setSummary(null); setError("");
    fetch(`/api/reports/opportunity-pipeline/${encodeURIComponent(row.id)}/funding-summary`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || "Funding details could not be loaded.");
        const value = payload?.summary;
        if (value?.opportunityId !== String(row.id) || value?.source !== "saved_app_records" ||
            !Array.isArray(value.gifts) || !states[value.confirmation?.state]) throw new Error("The funding summary was incomplete. Reload to try again.");
        if (!controller.signal.aborted) setSummary(value);
      }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [row.id, row.savedAt, row.pendingChange, reloadKey, attempt]);
  return <section className={styles.fundingSummary} aria-label="Funding summary">
    <header><h3>Funding summary</h3><button type="button" className={styles.button} onClick={() => setAttempt(value => value + 1)}>Reload summary</button></header>
    {error ? <p role="alert">{error}</p> : !summary ? <p role="status">Loading saved funding details...</p> : <>
      <p className={styles.fundingStatus} data-state={summary.confirmation.state}>{states[summary.confirmation.state]}</p>
      {summary.confirmation.confirmedAt && <p>Confirmed {confirmedTime(summary.confirmation.confirmedAt)}. This is the last saved confirmation, not a live NXT check.</p>}
      {summary.confirmation.state === "pending" && <p>A saved change still needs confirmation. Do not fund it again; use Check sync status below or ask the opportunity owner to check it.</p>}
      {summary.confirmation.state === "unverified" && <p>This older or changed record has no matching saved confirmation. That does not mean the update failed.</p>}
      <dl><div><dt>Recorded funded amount</dt><dd>{money(summary.fundedAmount)}</dd></div><div><dt>Recorded funded date</dt><dd>{date(summary.fundedDate)}</dd></div></dl>
      {summary.pendingFunding && <div className={styles.pendingFunding}><h4>Requested funding / awaiting confirmation</h4>
        <p>{money(summary.pendingFunding.amount)} / {date(summary.pendingFunding.date)}</p>
        {summary.pendingFunding.gift && <GiftDetails gift={summary.pendingFunding.gift} />}
        <p>This selection is saved for recovery, not yet a completed funding update.</p>
      </div>}
      <h4>Saved gift links</h4>
      {summary.gifts.length ? <ul className={styles.fundingGiftList}>{summary.gifts.map((gift, index) => <li key={gift.id || index}><GiftDetails gift={gift} /></li>)}</ul>
        : <p>No gift has been linked in the app. This does not mean there is no gift in NXT.</p>}
      <p className={styles.source}>Gift links shown here are app records. Their links inside NXT have not been verified. Shared workspace copies are shown once.</p>
    </>}
    <details className={styles.fundingGuide}><summary>Funded, expected, or received?</summary>
      <p><strong>Funded</strong> is the opportunity's recorded outcome. It may include a pledge and does not by itself confirm cash received.</p>
      <p><strong>Expected this FY</strong> is an unpaid forecast. The campaign portion goes to the Campaign goal and the remainder to P&amp;L. It is not received cash.</p>
      <p><strong>Received</strong> describes cash recorded as received, not the opportunity's ask or funded status. This summary does not change dashboard totals.</p>
    </details>
    <p className={styles.source}>Saved app records only. Opening or reloading this summary does not contact NXT.</p>
  </section>;
}
