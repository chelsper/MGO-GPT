import { describe, expect, it } from "vitest";
import { unrestrictedGoalProgress } from "./unrestrictedGoalProgress";

const goal = (receivedCents = 3000, expectedCents = 2000, unclassifiedCents = 1000, target = 10000) => ({
  activeFiscalYear: true, overflow: false, receivedCents,
  totalCents: receivedCents + expectedCents + unclassifiedCents,
  remainingCents: Math.max(0, target - receivedCents - expectedCents - unclassifiedCents),
  manual: { expectedCents, unclassifiedCents, unclassifiedCount: unclassifiedCents ? 1 : 0 },
});
describe("unrestricted goal progress display", () => {
  it("splits the same counted total into received, expected, review, and remaining", () => {
    const input = goal(), before = structuredClone(input);
    expect(unrestrictedGoalProgress(10000, input)).toEqual({ netOnly: false, percent: 60, progress: 60,
      amounts: [{ key: "received", cents: 3000 }, { key: "expected", cents: 2000 }, { key: "unclassified", cents: 1000 }, { key: "remaining", cents: 4000 }],
      segments: [{ key: "received", width: 30 }, { key: "expected", width: 20 }, { key: "unclassified", width: 10 }, { key: "remaining", width: 40 }],
    });
    expect(input).toEqual(before);
  });
  it("moves amounts between statuses without changing overall progress or remaining", () => {
    const reviewed = [goal(3000, 0, 2000), goal(3000, 2000, 0), goal(5000, 0, 0)].map(value => unrestrictedGoalProgress(10000, value));
    for (const view of reviewed) {
      expect(view.progress).toBe(50);
      expect(view.amounts.at(-1).cents).toBe(5000);
      expect(view.segments.at(-1).width).toBe(50);
    }
  });
  it("shows zero received and expected without implying missing data", () => {
    const view = unrestrictedGoalProgress(10000, goal(0, 0, 0));
    expect(view.progress).toBe(0);
    expect(view.segments.map(item => item.width)).toEqual([0, 0, 0, 100]);
    expect(view.amounts.map(item => item.cents)).toEqual([0, 0, 0, 10000]);
  });
  it.each([[10000, 0, 0], [12000, 2000, 1000], [6000, 8000, 3000]])("caps the bar at the goal, preserving uncapped amounts (%s, %s, %s)", (received, expected, review) => {
    const view = unrestrictedGoalProgress(10000, goal(received, expected, review));
    expect(view.progress).toBe(100);
    expect(view.percent).toBe((received + expected + review) / 100);
    expect(view.amounts.map(item => item.cents)).toEqual([received, expected, review, 0]);
    expect(view.segments.reduce((sum, item) => sum + item.width, 0)).toBe(100);
    expect(view.segments[0].width).toBe(Math.min(100, received / 100));
    expect(view.segments[1].width).toBe(Math.min(expected / 100, 100 - view.segments[0].width));
  });
  it.each([[-500, 2000, 0, 15], [-500, 200, 0, 0]])("uses a neutral net bar for negative received %s and expected %s", (received, expected, review, progress) => {
    const view = unrestrictedGoalProgress(10000, goal(received, expected, review));
    expect(view.netOnly).toBe(true); expect(view.progress).toBe(progress);
    expect(view.amounts[0].cents).toBe(received);
    expect(view.segments).toEqual([{ key: "net", width: progress }, { key: "remaining", width: 100 - progress }]);
  });
  it.each([null, { ...goal(), activeFiscalYear: false }, { ...goal(), overflow: true }, { ...goal(), receivedCents: null },
    { ...goal(), totalCents: null }, { ...goal(), totalCents: 6001 }, { ...goal(), remainingCents: 3999 },
    { ...goal(), manual: { expectedCents: -2000, unclassifiedCents: 1000 } },
    { ...goal(), receivedCents: Number.MAX_SAFE_INTEGER + 1 }])("does not draw unavailable or inconsistent totals: %j", value => {
    expect(unrestrictedGoalProgress(10000, value)).toBeNull();
  });
  it.each([0, -1, 100.5, null, Infinity, Number.MAX_SAFE_INTEGER + 1])("rejects an invalid goal %s", target => {
    expect(unrestrictedGoalProgress(target, goal())).toBeNull();
  });
  it("keeps fractional percentages bounded while retaining exact cent amounts", () => {
    const view = unrestrictedGoalProgress(9999, goal(1, 2, 3, 9999));
    expect(view.segments.every(item => item.width >= 0 && item.width <= 100)).toBe(true);
    expect(view.segments.reduce((sum, item) => sum + item.width, 0)).toBeCloseTo(100, 10);
    expect(view.amounts.map(item => item.cents)).toEqual([1, 2, 3, 9993]);
  });
});
