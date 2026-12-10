import { useEffect, useState } from "react";
import { revenueReviewKind } from "@/utils/revenueAttention";

const sections = {
  "revenue-overview": "overview", "unrestricted-goal-heading": "overview", "salary-goal-heading": "overview",
  "contingency-planning": "overview",
  "revenue-funding": "funding", "budget-cash-heading": "funding", "reinvestment-totals": "funding",
  "revenue-source": "funding", "budget-cash-source": "funding", "budget-pledge-source": "funding",
  "budget-pledge-heading": "funding", "opportunity-installments-heading": "funding",
  "same-period-heading": "funding",
  "manual-cash-heading": "funding", "manual-savings": "funding", "manual-savings-heading": "funding",
  "contingency-funding": "funding", "contingency-heading": "funding",
  "revenue-manage": "manage",
  "revenue-attention-heading": "overview", "projection-overlap-review": "overview",
  "revenue-changes-heading": "overview", "revenue-monthly-heading": "overview",
  "revenue-pledge-adjustments": "manage",
  "forecast-overlap-heading": "manage",
  "comparison-percentages-heading": "manage",
};
export const REVENUE_VIEWS = [
  { key: "overview", label: "Overview" },
  { key: "funding", label: "Funding Details" },
  { key: "manage", label: "Manage Entries" },
];

export default function useRevenueView(canManage, ready) {
  const [target, setTarget] = useState(() => typeof window === "undefined" ? "" : window.location.hash.slice(1));
  const [navigation, setNavigation] = useState(0);
  const requested = revenueReviewKind(target) ? "manage" : sections[target] || "overview";
  const view = requested === "manage" && !canManage ? "funding" : requested;
  useEffect(() => {
    const changed = () => setTarget(window.location.hash.slice(1));
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    if (!ready || !target) return;
    // Wait until the destination is visible before focusing a cross-view link.
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(target) || (requested === "manage" &&
        document.getElementById(canManage ? "revenue-manage" : "revenue-funding"));
      if (!element || element.closest("[hidden]")) return;
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (parent.tagName === "DETAILS") parent.open = true;
      }
      if (element.tagName === "DETAILS") element.open = true;
      element.setAttribute("tabindex", "-1");
      element.focus({ preventScroll: true });
      element.scrollIntoView?.({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [target, view, ready, canManage, requested, navigation]);
  function navigate(id) {
    if (!sections[id] && !revenueReviewKind(id)) return;
    if (window.location.hash !== `#${id}`) window.history.pushState(window.history.state, "", `#${id}`);
    setTarget(id);
    setNavigation(value => value + 1);
  }
  function followSection(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = event.target.closest?.("a")?.getAttribute("href");
    if (!href?.startsWith("#") || (!sections[href.slice(1)] && !revenueReviewKind(href.slice(1)))) return;
    event.preventDefault(); navigate(href.slice(1));
  }
  return { view, navigate, followSection };
}
