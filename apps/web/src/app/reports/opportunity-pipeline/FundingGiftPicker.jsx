"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./pipeline.module.css";

const money = amount => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
const description = gift => `${gift.date} | ${money(gift.amount)} | ${gift.type} | ${gift.fund} | Gift ${gift.id}`;

export default function FundingGiftPicker({ opportunityId, selected, disabled, onSelect, onBusy }) {
  const [gifts, setGifts] = useState(null);
  const [nextOffset, setNextOffset] = useState(null);
  const [giftId, setGiftId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  async function load(query, choosing = false) {
    if (loading || disabled) return;
    const controller = new AbortController(); request.current = controller;
    setLoading(true); onBusy(true); setError("");
    try {
      const response = await fetch(`/api/reports/opportunity-pipeline/${encodeURIComponent(opportunityId)}?gifts=1&${query}`, { cache: "no-store", signal: controller.signal });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "Gifts could not be loaded. Try again.");
      if (choosing) {
        if (!payload?.gift?.version) throw new Error("Gift details were incomplete. Try again.");
        onSelect(payload.gift);
      } else {
        if (!Array.isArray(payload?.gifts)) throw new Error("The gift list was incomplete. Try again.");
        setGifts(current => [...new Map([...(current || []), ...payload.gifts].map(gift => [gift.id, gift])).values()]);
        setNextOffset(payload.hasMore ? payload.nextOffset : null);
      }
    } catch (err) { if (!controller.signal.aborted) setError(err.message); }
    finally { if (!controller.signal.aborted) { setLoading(false); onBusy(false); } }
  }

  return <section className={styles.fundingGifts} aria-label="Choose a funding gift">
    <h3>Fund with an existing gift</h3>
    <p>Choose a gift to fill in the amount and date, then review before saving. You can use part of the gift.</p>
    <p className={styles.source}>This records the gift link in the app only. It does not create a gift or link it inside NXT. Pledges are not received cash.</p>
    {selected && <div className={styles.notice}><strong>Selected gift</strong><p>{description(selected)}</p>
      <button type="button" className={styles.button} disabled={disabled || loading} onClick={() => onSelect(null)}>Clear gift selection</button></div>}
    <button type="button" className={styles.button} disabled={disabled || loading} onClick={() => load("offset=0")}>{gifts === null ? "Choose a gift" : "Reload gifts"}</button>
    {gifts !== null && <div className={styles.giftChoices}>
      {gifts.length === 0 && <p>No eligible gifts found on this page. Try the next page or find a gift by its system record ID.</p>}
      {gifts.map(gift => <button key={gift.id} type="button" className={styles.button} disabled={disabled || loading}
        aria-pressed={selected?.id === gift.id} onClick={() => load(`giftId=${encodeURIComponent(gift.id)}`, true)}>{description(gift)}</button>)}
      {nextOffset !== null && <button type="button" className={styles.button} disabled={disabled || loading} onClick={() => load(`offset=${nextOffset}`)}>Load more gifts</button>}
    </div>}
    <details><summary>Find a specific gift</summary>
      <label>Gift system record ID<input inputMode="numeric" value={giftId} disabled={disabled || loading} onChange={event => setGiftId(event.target.value)} /></label>
      <button type="button" className={styles.button} disabled={disabled || loading || !/^[1-9]\d{0,15}$/.test(giftId.trim())}
        onClick={() => load(`giftId=${encodeURIComponent(giftId.trim())}`, true)}>Find gift</button>
      <p className={styles.source}>Only gifts belonging to this constituent can be selected.</p>
    </details>
    {loading && <p role="status">Checking gift details...</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
