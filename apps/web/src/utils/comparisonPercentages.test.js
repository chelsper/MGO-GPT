import { expect, it } from 'vitest';
import { comparisonPercentages, comparisonPercentageDraft, parseComparisonPercentages, scaleComparisonCents, comparisonForScenario, percentageLabel } from './comparisonPercentages';
import { revenueChangePreview, previewGoalTotals } from './revenueChangePreview';
import { revenueOverlapFixture } from '../../test/fixtures/revenueOverlap.mjs';
import { editForecastOverlap } from './revenueForecastOverlaps';

const draft = { taxConservativePercent: '50', taxHighEndPercent: '120', cashConservativePercent: '60', cashHighEndPercent: '150' };
it('retains legacy defaults and converts decimal percentages exactly without mutating input', () => {
  expect(comparisonPercentageDraft()).toEqual({ taxConservativePercent: '80', taxHighEndPercent: '100', cashConservativePercent: '80', cashHighEndPercent: '100' });
  const input = { ...draft, taxConservativePercent: ' 80.01 ', cashHighEndPercent: '1000' }, before = structuredClone(input);
  const rates = parseComparisonPercentages(input);
  expect(rates.tax).toEqual({ conservativeBps: 8001, highEndBps: 12000 });
  expect(rates.cash.highEndBps).toBe(100000); expect(input).toEqual(before);
  expect(percentageLabel(8001)).toBe('80.01%'); expect(percentageLabel(100000)).toBe('1,000%');
});
it.each(['', '-1', '1e2', '80%', '80,5', '.5', '80.001', 'Infinity', null, 80])('rejects malformed percentage %j', value => {
  expect(() => parseComparisonPercentages({ ...draft, taxConservativePercent: value })).toThrow();
});
it.each([{ taxConservativePercent: '100.01' }, { cashHighEndPercent: '99.99' }, { taxHighEndPercent: '1000.01' }])('enforces scenario bounds %j', patch => {
  expect(() => parseComparisonPercentages({ ...draft, ...patch })).toThrow();
});
it.each([null, {}, { rates: null }, { rates: { tax: {}, cash: {} } }, { rates: { ...comparisonPercentages(), expected: 9000 } }])('never substitutes defaults for malformed saved settings %j', saved => {
  expect(() => comparisonPercentages({ comparisonPercentages: saved })).toThrow();
});
it('rounds once in cents, retains refunds and zero, and withholds missing or unsafe values', () => {
  expect(scaleComparisonCents(101, 8000)).toBe(81); expect(scaleComparisonCents(-101, 8000)).toBe(-81);
  expect(scaleComparisonCents(1, 5000)).toBe(1); expect(scaleComparisonCents(-1, 5000)).toBe(-1);
  expect(scaleComparisonCents(0, 15000)).toBe(0); expect(scaleComparisonCents(100, 0)).toBe(0);
  expect(scaleComparisonCents(Number.MAX_SAFE_INTEGER, 10000)).toBe(Number.MAX_SAFE_INTEGER);
  for (const value of [null, undefined, NaN, 1.5, '100', Number.MAX_SAFE_INTEGER + 1]) expect(scaleComparisonCents(value, 10000)).toBeNull();
  expect(scaleComparisonCents(Number.MAX_SAFE_INTEGER, 100000)).toBeNull();
});
it('uses distinct source rates after overlap deductions, before campaign funding allocation, without changing Expected or current funding', () => {
  const { sources, input } = revenueOverlapFixture();
  sources.config.overlaps.entries = [editForecastOverlap([], 'save', input, sources.comparison, sources.opportunityForecast)];
  const before = structuredClone(sources), result = revenueChangePreview(sources, { kind: 'percentages', revision: 'cash-one', draft });
  expect(result.error).toBeUndefined(); expect(sources).toEqual(before);
  expect(result.current.unrestricted.projectedCents).toBe(119000000);
  expect(result.proposed.unrestricted).toMatchObject({ countedCents: 81000000, coveredCents: 91000000,
    projectedCents: 119000000, conservativeCents: 100600000, highEndCents: 139000000 });
  expect(result.proposed.salary).toMatchObject({ countedCents: 50000000, coveredCents: 70000000,
    projectedCents: 85000000, conservativeCents: 83000000, highEndCents: 85000000 });
});
it('does not multiply entered manual or opportunity scenarios, pledges, or savings', () => {
  const { sources } = revenueOverlapFixture();
  const rates = parseComparisonPercentages(draft); sources.config.comparisonPercentages = { rates };
  const before = previewGoalTotals(sources);
  expect(before.unrestricted.conservativeCents).toBe(103000000);
  expect(before.unrestricted.highEndCents).toBe(145000000);
  sources.config.fixedContributions[0].conservativeCents = 5000000;
  sources.opportunityForecast.conservativeTotalCents = 1000000;
  const after = previewGoalTotals(sources);
  expect(after.unrestricted.conservativeCents - before.unrestricted.conservativeCents).toBe(-4000000);
  expect(after.salary.conservativeCents).toBe(before.salary.conservativeCents);
});
it('holds stale previews, unavailable sources, overflow and fiscal rollover instead of showing zero', () => {
  const { sources } = revenueOverlapFixture();
  expect(revenueChangePreview(sources, { kind: 'percentages', revision: 'old', draft }).error).toMatch(/changed/);
  sources.config.comparisonPercentages = { rates: parseComparisonPercentages(draft) };
  const noCash = previewGoalTotals({ ...sources, comparison: { ...sources.comparison, ready: false } });
  expect(noCash.unrestricted.highEndCents).toBeNull(); expect(noCash.salary.conservativeCents).toBeNull();
  const overflow = previewGoalTotals({ ...sources, comparison: { ...sources.comparison, tax: { cents: Number.MAX_SAFE_INTEGER } } });
  expect(overflow.unrestricted.highEndCents).toBeNull();
  const future = previewGoalTotals({ ...sources, now: new Date('2027-07-02T12:00:00Z') });
  expect(future.unrestricted.projectedCents).toBeNull();
});
it('preserves signed refunds, metadata, and legacy absent comparison sources', () => {
  const config = { comparisonPercentages: { rates: parseComparisonPercentages(draft) } };
  const comparison = { ready: true, tax: { cents: -101 }, cash: { cents: -200, impactCents: -100 } };
  expect(comparisonForScenario(comparison, config, 'highEnd')).toEqual({ ready: true, tax: { cents: -121 }, cash: { cents: -300, impactCents: -150 } });
  expect(comparisonForScenario(comparison, config, 'expected')).toBe(comparison);
  expect(comparisonForScenario(undefined, config, 'conservative')).toBeUndefined();
});
