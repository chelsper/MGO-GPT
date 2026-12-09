import { useEffect, useRef, useState } from "react";

const API = "/api/reports/fy-revenue-goals";

// Reload saved app data only. Never start or continue an NXT refresh here.
export default function useSavedRevenueSync({ enabled, blocked, onData, onAccessLost }) {
  const latest = useRef(null), active = useRef(null), lastRead = useRef(0), timeout = useRef(null);
  const [pending, setPending] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  latest.current = { enabled, blocked, onData, onAccessLost };
  useEffect(() => {
    let wasHidden = document.visibilityState === "hidden";
    const focus = () => {
      if (document.visibilityState !== "hidden" && latest.current.enabled && Date.now() - lastRead.current > 5000) setPending(true);
    };
    const visibility = () => {
      if (wasHidden && document.visibilityState !== "hidden") focus();
      wasHidden = document.visibilityState === "hidden";
    };
    window.addEventListener("focus", focus); document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", visibility); clearTimeout(timeout.current); active.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!pending || !enabled || blocked || active.current) return;
    const controller = new AbortController(); active.current = controller;
    let timedOut = false;
    timeout.current = setTimeout(() => { timedOut = true; controller.abort(); }, 30000);
    setPending(false); setBusy(true); setMessage("");
    (async () => {
      try {
        const values = [];
        for (const path of ["", "/budget-cash", "/budget-pledges", "/opportunity-installments"]) {
          const response = await fetch(`${API}${path}`, { cache: "no-store", signal: controller.signal });
          const value = await response.json();
          if (!response.ok) throw Object.assign(new Error("Saved totals could not be checked."), { status: response.status });
          values.push(value);
        }
        if (controller.signal.aborted) return;
        // An edit may have opened while the reads were in flight. Keep its draft.
        if (latest.current.blocked) { setPending(true); return; }
        if (!values[0]?.goal || !values[3]?.forecast || !Array.isArray(values[3].forecast.entries)) throw new Error("Incomplete saved totals.");
        latest.current.onData(values);
        lastRead.current = Date.now(); setMessage("Saved totals are up to date. NXT sources were not refreshed.");
      } catch (error) {
        if (!controller.signal.aborted || timedOut) {
          if ([401, 403].includes(error.status)) latest.current.onAccessLost();
          else setMessage("Could not check for saved changes. The last loaded totals are still shown. Try Reload saved totals.");
        }
      } finally {
        clearTimeout(timeout.current);
        active.current = null;
        if (!controller.signal.aborted || timedOut) setBusy(false);
      }
    })();
  }, [pending, enabled, blocked, busy]);
  return { busy, message, pending, reload: () => setPending(true) };
}
