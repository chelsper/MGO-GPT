import { useEffect, useRef, useState } from "react";
import styles from "./revenue.module.css";

export default function RevenueExcelExport({ disabled }) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  const working = useRef(false);
  const mounted = useRef(true), blocked = useRef(disabled);
  blocked.current = disabled;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function download() {
    if (working.current || disabled) return;
    working.current = true; setBusy(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/reports/fy-revenue-goals/export", { cache: "no-store" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})); throw new Error(result.error || "The Excel report could not be prepared.");
      }
      if (!response.headers.get("content-type")?.includes("spreadsheetml.sheet")) throw new Error("Please sign in again before exporting.");
      const blob = await response.blob();
      if (!mounted.current) return;
      if (blocked.current) throw new Error("Finish your updates before exporting again.");
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      const filename = /filename="([A-Za-z0-9_.-]+\.xlsx)"/.exec(response.headers.get("content-disposition") || "")?.[1] || "JU-Revenue-Goals.xlsx";
      link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Excel prepared with the full saved pledge and opportunity detail. Check your browser downloads.");
    } catch (caught) { if (mounted.current) setError(caught.message); }
    finally { working.current = false; if (mounted.current) setBusy(false); }
  }
  return <section className={styles.pdfExport} aria-label="Export revenue Excel workbook"><div>
    <button disabled={disabled || busy} onClick={download}>{busy ? "Preparing Excel..." : "Download Excel"}</button>
    <p className={styles.help}>Summary by Counted, Pledged, and Projected, with three scenarios, supporting details, and separate contingency tabs. Uses saved data, not unsaved edits; nothing changes in NXT.</p>
  </div>{error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}</section>;
}
