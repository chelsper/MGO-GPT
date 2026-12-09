import { useEffect, useRef, useState } from "react";
import { revenueGoalExport } from "@/utils/revenueGoalExport";
import { easternRevenueDay } from "@/utils/fySamePeriod";
import styles from "./revenue.module.css";

export default function RevenuePdfExport({ sources, disabled }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [complete, setComplete] = useState(false);
  const working = useRef(false), current = useRef(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  current.current = { sources, disabled };
  async function download() {
    if (working.current || disabled) return;
    working.current = true; setBusy(true); setError(""); setComplete(false);
    try {
      const basis = current.current.sources;
      const model = revenueGoalExport(basis);
      const { renderRevenueGoalPdf, downloadRevenueGoalPdf } = await import("@/utils/revenueGoalPdf");
      const bytes = await renderRevenueGoalPdf(model);
      if (!mounted.current) return;
      if (current.current.disabled || Object.keys(basis).some(key => basis[key] !== current.current.sources[key]))
        throw new Error("Report changed during export.");
      if (easternRevenueDay(new Date(model.generatedAt)) !== easternRevenueDay()) throw new Error("Reporting day changed.");
      downloadRevenueGoalPdf(bytes, model.filename); setComplete(true);
    } catch {
      if (mounted.current) setError("The PDF could not be created. Finish any updates and try again. If it still fails, contact your administrator; no data was changed.");
    } finally { working.current = false; if (mounted.current) setBusy(false); }
  }
  return <section className={styles.pdfExport} aria-label="Export revenue report">
    <div><button onClick={download} disabled={disabled || busy}>{busy ? "Preparing PDF..." : "Download PDF"}</button>
      <p className={styles.help}>Both goals, funding breakdowns, source dates, and a separate contingency comparison. Uses saved totals; no refresh or NXT changes.</p></div>
    {disabled && <p className={styles.help}>Finish loading, refreshing, or editing before exporting.</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {complete && <p role="status">PDF prepared. Check your browser downloads.</p>}
  </section>;
}
