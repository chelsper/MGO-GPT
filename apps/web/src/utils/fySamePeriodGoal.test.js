import { expect, it } from "vitest";
import { projectedRevenueGoal, conservativeComparisonCents } from "./fySamePeriodGoal";
import { opportunityProjectionScenarios } from "./opportunityScenarios";
import { revenuePledgedCoverage, salaryGoalDisplay } from "./revenueGoalDisplay";
const period = { startsOn: "2026-07-01", endsOn: "2027-06-30" };
const config = { ...period, cents: 650000, salaryGoal: { includeReinvestment: true } };
const goal = { activeFiscalYear: true, totalCents: 100000, salary: { targetCents: 85000, countedCents: 50000, remainingCents: 35000, receivedCents: 10000, expectedSavingsCents: 5000, fundName: "Impact" },
  savings: { available: true, operating: { expectedCents: 1000 } } };
const pledges = { period, refreshedAt: "saved", outstandingCents: 40000, countableCents: 40000, fundTotals: [{ fundName: "Impact", countableCents: 20000 }, { fundName: "Other", countableCents: 20000 }] };
const opportunities = { period, activeFiscalYear: true, pledgeRefreshedAt: "saved", totalCents: 3000 };
const comparison = { period, ready: true, tax: { cents: 15000 }, cash: { cents: 30000, impactCents: 20000 } };
it("moves only the projected excess to P&L, without changing either counted + pledged headline", () => {
  const settings = { ...config, cents: 650000000, salaryGoal: { ...config.salaryGoal, cents: 74246800 } };
  const counted = { ...goal, totalCents: 611027854, savings: { available: true },
    salary: { ...goal.salary, targetCents: 74246800, countedCents: 12717176, remainingCents: 61529624, expectedSavingsCents: 1000 } };
  const unpaid = { ...pledges, outstandingCents: 90047375, countableCents: 69200000, fundTotals: [
    { fundName: "Impact", countableCents: 40500000, manualSalaryCents: 25500000, manualRevenueCents: 0, automaticCents: 15000000 },
    { fundName: "Other", countableCents: 28700000 },
  ] };
  const planned = { ...opportunities, totalCents: 58910000, campaignTotalCents: 10000000 };
  const history = { ...comparison, tax: { cents: 18530968 }, cash: { cents: 67568521, impactCents: 0 } };
  const result = projectedRevenueGoal(settings, counted, unpaid, planned, history);
  expect(revenuePledgedCoverage(settings, counted, result)).toMatchObject({
    unrestricted: { totalCents: 639727854, remainingCents: 10272146 },
    salary: { totalCents: 53217176, remainingCents: 21029624 },
  });
  expect(result).toMatchObject({ campaignTransferCents: 7502344, totalCents: 763708719, salaryOpportunityCents: 10000000 });
  expect(salaryGoalDisplay(counted, result).projected).toBe(74246800);
  expect(result.totalCents + salaryGoalDisplay(counted, result).projected).toBe(756206375 + 81749144);
});
it.each([[-1, 0], [0, 0], [1, 1]])("moves only excess cents at the campaign threshold (%i), with no historical estimates", (difference, excess) => {
  const planned = { ...opportunities, totalCents: 10001, campaignTotalCents: 10000 + difference };
  const result = projectedRevenueGoal(config, goal, pledges, planned);
  expect(result.campaignTransferCents).toBe(excess);
  expect(salaryGoalDisplay(goal, result).projected).toBe(85000 + difference - excess);
  expect(result.totalCents).toBe(121001 - difference + excess);
});
it("separates each opportunity scenario without moving cash, savings or pledged amounts", () => {
  const split = { ...opportunities, campaignTotalCents: 1200, conservativeTotalCents: 2400, conservativeCampaignTotalCents: 0,
    highEndTotalCents: 4000, highEndCampaignTotalCents: 4000 };
  const result = projectedRevenueGoal(config, goal, pledges, split, comparison);
  expect(result).toMatchObject({ opportunityExpectedCents: 1800, salaryOpportunityCents: 1200, campaignTransferCents: 1200, totalCents: 159000,
    salaryExpectedCents: 15000, expectedCents: 25000, salarySavingsExpectedCents: 5000 });
  expect(result.scenarios.conservative).toMatchObject({ opportunityExpectedCents: 2400, salaryOpportunityCents: 0 });
  expect(result.scenarios.highEnd).toMatchObject({ opportunityExpectedCents: 0, salaryOpportunityCents: 4000, campaignTransferCents: 4000, totalCents: 160000 });
  const held = projectedRevenueGoal(config, goal, pledges, { ...split, campaignTotalCents: 3001 }, comparison);
  expect(held).toMatchObject({ totalCents: null, salaryOpportunityCents: null });
  const incomplete = projectedRevenueGoal(config, goal, pledges, { ...split, highEndCampaignTotalCents: undefined }, comparison);
  expect(incomplete.scenarios.highEnd).toMatchObject({ totalCents: null, salaryOpportunityCents: null });
});
it("lets a campaign opportunity replace only the remaining automatic historical Impact estimate", () => {
  const nonImpact = { ...pledges, fundTotals: [{ fundName: "Other", countableCents: 40000 }] };
  const result = projectedRevenueGoal(config, goal, nonImpact, { ...opportunities, campaignTotalCents: 2000 }, comparison);
  expect(result.scenarios.conservative).toMatchObject({ salaryOpportunityCents: 2000, opportunityExpectedCents: 1000 });
  expect(result).toMatchObject({ salaryOpportunityCents: 2000, opportunityExpectedCents: 1000, salarySamePeriodImpactCents: 13000,
    samePeriodCashCents: 17000, salaryExpectedCents: 0, expectedCents: 40000, totalCents: 159000 });
});
it("adds historical estimates to projections only and releases expected Impact installments before historical cash", () => {
  const original = structuredClone(goal), result = projectedRevenueGoal(config, goal, pledges, opportunities, comparison);
  expect(result).toMatchObject({ salaryExpectedCents: 15000, salarySavingsExpectedCents: 5000, salarySamePeriodCents: 15000,
    expectedCents: 25000, samePeriodCashCents: 30000, samePeriodTaxCents: 0, totalCents: 159000, remainingCents: 491000 });
  expect(goal).toEqual(original);
});
it("uses historical Impact cash only for campaign funding need not met by expected installments", () => {
  const result = projectedRevenueGoal(config, goal, { ...pledges, fundTotals: [{ fundName: "Other", countableCents: 40000 }] }, opportunities, comparison);
  expect(result).toMatchObject({ salaryExpectedCents: 0, salarySamePeriodCents: 30000, samePeriodCashCents: 15000, totalCents: 159000 });
});
it("moves excess campaign projections to P&L including excess re-investment and savings", () => {
  const result = projectedRevenueGoal(config, goal, pledges, opportunities, { ...comparison, tax: { cents: 40000 } });
  expect(result).toMatchObject({ salaryExpectedCents: 0, salarySamePeriodCents: 40000, salarySavingsExpectedCents: 0, samePeriodCashCents: 30000, campaignTransferCents: 10000, totalCents: 184000 });
});
it("adds both estimates to unrestricted when no campaign funding allocation applies", () => {
  expect(projectedRevenueGoal({ ...config, salaryGoal: null }, { ...goal, salary: null }, pledges, opportunities, comparison)).toMatchObject({
    samePeriodTaxCents: 15000, samePeriodCashCents: 30000, totalCents: 189000 });
});
it("does not publish partial projections or substitute zero for missing history", () => {
  expect(projectedRevenueGoal(config, goal, pledges, opportunities, { ...comparison, ready: false })).toMatchObject({ totalCents: null, salaryExpectedCents: null });
  expect(projectedRevenueGoal(config, goal, pledges, { ...opportunities, pledgeRefreshedAt: "old" }, comparison).totalCents).toBeNull();
  expect(projectedRevenueGoal(config, goal, pledges, opportunities, { ...comparison, period: { startsOn: "2027-07-01" } }).totalCents).toBeNull();
});
it("handles signed estimates without allocating a refund as received cash", () => {
  const result = projectedRevenueGoal(config, goal, pledges, opportunities, { ...comparison, tax: { cents: -1000 }, cash: { cents: -5000, impactCents: -5000 } });
  expect(result).toMatchObject({ salaryExpectedCents: 15000, salarySamePeriodCents: -1000, samePeriodCashCents: -5000, totalCents: 124000 });
});
it("recalculates conservative historical estimates and campaign funding allocations as well as opportunities", () => {
  const original = structuredClone(goal);
  const result = projectedRevenueGoal(config, goal, pledges, { ...opportunities, conservativeTotalCents: 0, highEndTotalCents: 10000 }, comparison);
  expect(result).toMatchObject({ totalCents: 159000, conservativeTotalCents: 147000, highEndTotalCents: 166000,
    salaryExpectedCents: 15000, samePeriodCashCents: 30000, samePeriodTaxCents: 0 });
  expect(goal).toEqual(original);
});
it("uses expected totals when optional scenarios are absent, also before comparison sources are configured", () => {
  for (const historical of [undefined, comparison]) {
    const result = projectedRevenueGoal(config, goal, pledges, opportunities, historical);
    expect(result.conservativeTotalCents).toBe(historical ? 150000 : result.totalCents); expect(result.highEndTotalCents).toBe(result.totalCents);
  }
});
it("uses exactly 80%, rounds once in cents, and preserves missing versus zero", () => {
  expect(conservativeComparisonCents(10000)).toBe(8000); expect(conservativeComparisonCents(101)).toBe(81);
  expect(conservativeComparisonCents(0)).toBe(0); expect(conservativeComparisonCents(null)).toBeNull();
  expect(conservativeComparisonCents(-101)).toBe(-81);
});
it("varies prior-year funds without changing the expected headline or original entries", () => {
  const inputs = { ...config, fixedContributions: [{ cents: 10000, conservativeCents: 0, highEndCents: 20000 }] };
  const before = structuredClone(inputs), result = projectedRevenueGoal(inputs, goal, pledges, opportunities, comparison);
  expect(result).toMatchObject({ totalCents: 159000, conservativeTotalCents: 140000, highEndTotalCents: 169000,
    countedScenarios: { conservative: 90000, expected: 100000, highEnd: 110000 } });
  expect(inputs).toEqual(before);
});
it("does not show scenario totals until all required sources are ready and share the fiscal period", () => {
  for (const invalid of [null, { ...opportunities, activeFiscalYear: false }, { ...opportunities, pledgeRefreshedAt: "old" }, { ...opportunities, period: {} }])
    expect(projectedRevenueGoal(config, goal, pledges, invalid, comparison)).toMatchObject({ totalCents: null, conservativeTotalCents: null, highEndTotalCents: null });
  expect(projectedRevenueGoal(config, goal, pledges, opportunities, { ...comparison, ready: false })).toMatchObject({ conservativeTotalCents: null, highEndTotalCents: null });
});
it.each([{ conservativeTotalCents: null }, { conservativeTotalCents: -1 }, { conservativeTotalCents: 3001 }, { highEndTotalCents: 2999 }, { highEndTotalCents: "10000" }])("withholds malformed scenario totals %j", invalid => {
  expect(projectedRevenueGoal(config, goal, pledges, { ...opportunities, ...invalid }, comparison)).toMatchObject({ totalCents: 159000, conservativeTotalCents: null, highEndTotalCents: null });
});
it("withholds scenarios that overflow the combined goal", () => {
  expect(opportunityProjectionScenarios({ totalCents: Number.MAX_SAFE_INTEGER, opportunityExpectedCents: 1 }, { conservativeTotalCents: 0, highEndTotalCents: 2 }))
    .toEqual({ conservativeTotalCents: null, highEndTotalCents: null });
});
it("honors manual salary/revenue splits across funds and all scenarios without reclassifying received cash", () => {
  const snapshot = { ...pledges, fundTotals: [
    { fundName: "Impact", countableCents: 20000, manualSalaryCents: 0, manualRevenueCents: 20000, automaticCents: 0 },
    { fundName: "Other", countableCents: 20000, manualSalaryCents: 17000, manualRevenueCents: 3000, automaticCents: 0 },
  ] };
  const original = structuredClone(goal);
  for (const history of [undefined, comparison]) {
    const result = projectedRevenueGoal(config, goal, snapshot, opportunities, history);
    for (const item of Object.values(result.scenarios)) {
      expect(item.salaryExpectedCents).toBe(17000); expect(item.expectedCents).toBe(23000);
      expect(item.salaryExpectedCents + item.expectedCents).toBe(40000);
    }
  }
  expect(goal).toEqual(original);
});
it("caps an explicit pledge split before moving forecast excess to P&L", () => {
  const snapshot = { ...pledges, fundTotals: [{ fundName: "Other", countableCents: 40000, manualSalaryCents: 40000, manualRevenueCents: 0, automaticCents: 0 }] };
  const result = projectedRevenueGoal(config, goal, snapshot, opportunities, comparison);
  expect(result).toMatchObject({ salaryExpectedCents: 35000, expectedCents: 5000, salarySavingsExpectedCents: 0, salarySamePeriodCents: 15000, campaignTransferCents: 20000 });
});
it.each([{ manualSalaryCents: 40001, manualRevenueCents: 0, automaticCents: 0 }, { manualSalaryCents: 0 },
  { manualSalaryCents: -1, manualRevenueCents: 1, automaticCents: 40000 }])("holds inconsistent allocation totals %j", patch => {
  const snapshot = { ...pledges, fundTotals: [{ fundName: "Impact", countableCents: 40000, ...patch }] };
  expect(projectedRevenueGoal(config, goal, snapshot, opportunities, comparison)).toMatchObject({ totalCents: null, salaryExpectedCents: null });
});
