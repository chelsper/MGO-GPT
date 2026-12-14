import { expect, it } from "vitest";
import { revenueAttention, revenueReviewTarget, revenueReviewKind } from "./revenueAttention";
import { samePeriodEstimates } from "./fySamePeriod";
import { revenueExportFixture, exportTime } from "../../test/fixtures/revenueExport.mjs";
const fixture = () => {
  const input = revenueExportFixture();
  input.comparison = samePeriodEstimates(input.samePeriodData, exportTime, "Impact");
  input.data.goal.manual = { entries: structuredClone(input.data.goal.fixedContributions) };
  return input;
};
const items = (input, now = exportTime) => revenueAttention(input, now).items;
it("warns about a newly received payment only until unpaid balances catch up", () => {
  const input = fixture();
  input.cashData.snapshot.latestPaymentAt = "2026-12-07T15:00:00Z";
  input.pledgeData.snapshot.refreshedAt = "2026-12-06T15:00:00Z";
  const warning = () => items(input).find(item => item.id === "impact-balance");
  expect(warning()?.target).toBe("budget-pledge-heading");
  input.pledgeData.job = { status: "running" };
  expect(warning()).toBeUndefined();
  input.pledgeData.job = null;
  input.pledgeData.snapshot.refreshedAt = "2026-12-07T15:05:00Z";
  expect(warning()).toBeUndefined();
});
it("reads expected dates from the full ledger, preserves input and never changes the counted amount", () => {
  const input = fixture(); input.data.goal.manual.entries[1].expectedDate = "2026-12-06";
  const before = structuredClone(input), result = items(input);
  expect(result.find(r => r.id === "cash-date:planned")).toMatchObject({ title: "Fictional contribution", cents: 20000000, target: "revenue-review-cash-planned" });
  expect(input).toEqual(before);
});
it.each(["2026-12-07", "2026-12-08", "", null, "bad", "2026-02-31"])("does not call an expected receipt overdue for date %j", day => {
  const input = fixture(); input.data.goal.manual.entries[1].expectedDate = day;
  expect(items(input).some(r => r.id.startsWith("cash-date:"))).toBe(false);
});
it("uses Eastern midnight rather than UTC midnight for overdue flags", () => {
  const input = fixture(); input.data.goal.manual.entries[1].expectedDate = "2026-12-07";
  expect(items(input, new Date("2026-12-08T04:59:00Z")).some(r => r.id === "cash-date:planned")).toBe(false);
  expect(items(input, new Date("2026-12-08T05:00:00Z")).some(r => r.id === "cash-date:planned")).toBe(true);
});
it("ignores archived, received, realized and zero-dollar expected entries", () => {
  const input = fixture();
  input.data.goal.manual.entries = [
    { key: "a", status: "expected", archived: true, cents: 100, expectedDate: "2026-11-01" },
    { key: "b", status: "received", cents: 100, expectedDate: "2026-11-01" },
    { key: "c", status: "expected", cents: 0, expectedDate: "2026-11-01" },
    { key: "d", archived: true, cents: 100 },
  ];
  input.data.savings.entries[0].date = "2026-11-01";
  expect(items(input).filter(r => r.group === "Funding")).toEqual([]);
});
it("flags missing receipt status and past expected savings, but not optional missing dates", () => {
  const input = fixture(); delete input.data.goal.manual.entries[0].status;
  input.data.savings.entries[1].date = "2026-12-06";
  const result = items(input);
  expect(result.filter(r => r.group === "Funding").map(r => r.id)).toEqual(["cash-status:receipt", "saving-date:vacancy"]);
});
it("uses calendar-day freshness reminders only for current-year live sources, not prior-year history", () => {
  const input = fixture();
  input.data.snapshot.refreshedAt = "2026-11-29T20:00:00Z";
  input.cashData.snapshot.refreshedAt = "2026-11-30T20:00:00Z";
  input.comparison.tax.refreshedAt = "2026-07-01T12:00:00Z";
  input.comparison.cash.refreshedAt = "2026-07-01T12:00:00Z";
  expect(items(input).filter(r => r.id.startsWith("source-age:")).map(r => r.id)).toEqual(["source-age:reinvestment"]);
});
it("distinguishes genuine zero snapshots from unavailable or undated sources", () => {
  const input = fixture(); input.data.snapshot.receivedCents = 0;
  expect(items(input).some(r => r.id === "source:reinvestment")).toBe(false);
  input.cashData = null; input.data.savings = null; input.pledgeData = null; input.opportunityForecast = null;
  expect(items(input).filter(r => r.group === "Sources").map(r => r.id)).toEqual(["savings-unavailable", "source:cash", "source:pledges", "opportunities-unavailable"]);
  input.data.snapshot.refreshedAt = "bad";
  expect(items(input).some(r => r.id === "source-date:reinvestment")).toBe(true);
});
it("reports withheld opportunities and aggregate pledge adjustments, not just the visible page", () => {
  const input = fixture(); input.pledgeData.snapshot.adjustmentsNeedingReview = 9; input.pledgeData.rows = [];
  input.opportunityForecast.entries = [{ nxtOpportunityId: "18", constituentName: "Fictional Donor", title: "Scholarship", cents: 50000, countedCents: 0, issue: "A linked pledge is already counted." },
    { nxtOpportunityId: "19", include: false, issue: "Removed" }];
  const result = items(input);
  expect(result.find(r => r.id === "pledge-adjustments").title).toBe("9 pledge adjustments need review");
  expect(result.find(r => r.id === "opportunity:18")).toMatchObject({ cents: 50000, target: "revenue-review-opportunity-18" });
  expect(result.some(r => r.id === "opportunity:19")).toBe(false);
});
it.each(["running", "cooldown", "paused", "blocked"])("handles %s pledge work without confusing normal waiting with failure", status => {
  const input = fixture();
  input.pledgeData.job = { status: status === "cooldown" ? "paused" : status, resumeAfter: status === "cooldown" ? "2026-12-07T16:00:00Z" : null };
  input.pledgeData.snapshot.refreshedAt = "2026-10-01T12:00:00Z";
  const result = items(input);
  expect(result.some(r => r.id === "pledge-job")).toBe(["paused", "blocked"].includes(status));
  expect(result.some(r => r.id === "source-age:pledges")).toBe(false);
});
it("flags stale opportunity overlap checks and missing comparison readiness", () => {
  const input = fixture(); input.opportunityForecast.pledgeRefreshedAt = "old";
  input.comparison.cash = { ready: false, reason: "Refresh the saved comparison." }; input.comparison.ready = false;
  expect(items(input).map(r => r.id)).toContain("forecast-basis");
  expect(items(input).find(r => r.id === "comparison:cash").detail).toBe("Refresh the saved comparison.");
});
it("labels possible historical overlap as a reminder, never as a confirmed duplicate", () => {
  const input = fixture(), result = items(input);
  expect(result.find(r => r.id === "historical-overlap")).toMatchObject({ cents: null, target: "projection-overlap-review" });
  expect(result.find(r => r.id === "historical-overlap").detail).toMatch(/not a confirmed duplicate/);
  input.comparison.tax.cents = 0; input.comparison.cash.cents = 0;
  expect(items(input).some(r => r.id === "historical-overlap")).toBe(false);
});
it("avoids old-year overdue floods and reports configuration instead", () => {
  const input = fixture(); input.data.goal.manual.entries[1].expectedDate = "2026-12-06";
  expect(items(input, new Date("2027-07-01T15:00:00Z")).map(r => r.id)).toEqual(["fiscal-year"]);
});
it("handles unavailable configuration and stable safe row targets", () => {
  expect(revenueAttention({ data: null }, exportTime)).toEqual({ items: [], available: false });
  const target = revenueReviewTarget("cash", "one / two#three");
  expect(target).not.toMatch(/[ #]/); expect(revenueReviewKind(target)).toBe("cash");
  expect(revenueReviewKind("https://outside.example")).toBeNull();
});
