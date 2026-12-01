import { expect, it } from "vitest";
import { contributionReceiptStatus, manualContributionTotals } from "./manualRevenueContributions";

it("does not infer receipt from an older label, note, origin or date", () => {
  for (const item of [{}, { receivedDate: "2026-10-19", reason: "Received", origin: "initial" }, { status: "unknown" }])
    expect(contributionReceiptStatus(item)).toBe("unclassified");
  expect(contributionReceiptStatus({ status: "received" })).toBe("received");
  expect(contributionReceiptStatus({ status: "expected" })).toBe("expected");
});
it("counts both statuses once, retains unclassified amounts and excludes archived items", () => {
  expect(manualContributionTotals([{ cents: 12501, status: "received" }, { cents: 30000, status: "expected" },
    { cents: 50000 }, { cents: 999999, archived: true, status: "received" }])).toEqual({
    totalCents: 92501, receivedCents: 12501, expectedCents: 30000, unclassifiedCents: 50000, unclassifiedCount: 1, overflow: false,
  });
});
it("keeps zero totals valid", () => {
  expect(manualContributionTotals([])).toMatchObject({ totalCents: 0, receivedCents: 0, expectedCents: 0, unclassifiedCents: 0, overflow: false });
});
it.each([NaN, Infinity, -1, 1.5, "100", null, Number.MAX_SAFE_INTEGER + 1])("does not publish unsafe amount %s", cents => {
  expect(manualContributionTotals([{ cents }])).toMatchObject({ totalCents: null, overflow: true });
});
it("checks the aggregate before converting exact cents to a number", () => {
  expect(manualContributionTotals([{ cents: Number.MAX_SAFE_INTEGER, status: "received" }, { cents: 1, status: "expected" }])).toMatchObject({ totalCents: null, overflow: true });
});
