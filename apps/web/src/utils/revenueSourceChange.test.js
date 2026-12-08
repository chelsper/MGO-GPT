import { expect, it } from "vitest";
import { revenueSourceChange } from "./revenueSourceChange";
const state = (date, source = { queryId: "31075", columns: { amount: "Gift Amount" } }) => ({ source, snapshot: { refreshedAt: date, donor: "Must not copy" } });
const before = state("2026-12-01T15:00:00Z"), after = state("2026-12-08T15:00:00Z");
it.each([[100, 150, 50], [100, 70, -30], [0, 0, 0], [-50, 40, 90]])("keeps exact signed aggregate changes %s to %s", (a, b, delta) => {
  expect(revenueSourceChange(before, after, a, b)).toMatchObject({ beforeCents: a, afterCents: b, deltaCents: delta, reason: "" });
});
it("never substitutes zero for missing or invalid amounts and dates", () => {
  for (const value of [null, undefined, NaN, "10", 1.25]) expect(revenueSourceChange(before, after, value, 100).deltaCents).toBeNull();
  expect(revenueSourceChange(state("invalid"), after, 10, 100)).toMatchObject({ from: null, beforeCents: null, deltaCents: null });
});
it("withholds changes across settings changes or fiscal years", () => {
  expect(revenueSourceChange(before, state(after.snapshot.refreshedAt, { queryId: "other" }), 1, 2)).toMatchObject({ settingsChanged: true, deltaCents: null });
  expect(revenueSourceChange(state("2026-06-30T15:00:00Z"), after, 1, 2).deltaCents).toBeNull();
});
it("ignores property order and cosmetic query names but never copies donor data", () => {
  const renamed = state(after.snapshot.refreshedAt, { columns: { amount: "Gift Amount" }, queryId: "31075", queryName: "Renamed" });
  const result = revenueSourceChange(before, renamed, 1, 2, { startsOn: "2025-12-09", endsOn: "2026-06-30", extra: "private" });
  expect(result.deltaCents).toBe(1);
  expect(JSON.stringify(result)).not.toMatch(/Must not copy|private|columns|queryId/);
  expect(result.window).toEqual({ startsOn: "2025-12-09", endsOn: "2026-06-30" });
});
it("does not publish an unsafe delta", () => {
  expect(revenueSourceChange(before, after, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER).deltaCents).toBeNull();
});
