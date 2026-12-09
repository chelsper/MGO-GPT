import { expect, it } from 'vitest';
import { applyForecastOverlaps, editForecastOverlap, validateForecastOverlaps } from './revenueForecastOverlaps';
import { revenueOverlapFixture } from '../../test/fixtures/revenueOverlap.mjs';
import { revenueChangePreview, previewGoalTotals } from './revenueChangePreview';
import { salaryObligationRows } from './revenueGoalDisplay';
import { unrestrictedRevenueGoal } from './unrestrictedRevenueGoal';
import { projectedRevenueGoal } from './fySamePeriodGoal';

function saved() {
  const f = revenueOverlapFixture();
  f.row = editForecastOverlap([], 'save', f.input, f.sources.comparison, f.sources.opportunityForecast);
  f.sources.config.overlaps.entries = [f.row];
  f.apply = () => applyForecastOverlaps(f.sources.config, f.sources.comparison, f.sources.opportunityForecast);
  return f;
}
it('preserves existing totals with no adjustments and never mutates any source', () => {
  const { sources } = revenueOverlapFixture(), original = structuredClone(sources);
  expect(applyForecastOverlaps(sources.config, sources.comparison, sources.opportunityForecast)).toMatchObject({ ready: true, deductionCents: 0, netCents: 30000000 });
  expect(previewGoalTotals(sources).unrestricted.projectedCents).toBe(123000000);
  expect(sources).toEqual(original);
});
it('deducts once from the historical estimate; previews Expected, Conservative and High-end consistently', () => {
  const { sources, input } = revenueOverlapFixture(), original = structuredClone(sources);
  const preview = revenueChangePreview(sources, { kind: 'overlap', operation: 'save', revision: 'cash-one', draft: input });
  expect(preview.error).toBeUndefined();
  expect(preview.proposed.unrestricted.projectedCents).toBe(preview.current.unrestricted.projectedCents - 4000000);
  expect(preview.proposed.unrestricted.conservativeCents).toBe(preview.current.unrestricted.conservativeCents - 3200000);
  expect(preview.proposed.unrestricted.highEndCents).toBe(preview.current.unrestricted.highEndCents - 4000000);
  expect(preview.proposed.unrestricted.countedCents).toBe(preview.current.unrestricted.countedCents);
  expect(sources).toEqual(original);
  const f = saved(); expect(f.apply()).toMatchObject({ ready: true, deductionCents: 4000000, netCents: 26000000, comparison: { cash: { impactCents: 10000000 } } });
});
it('expires by historical date, including the final fiscal-year day', () => {
  for (const startsOn of ['2025-12-09', '2026-07-01']) {
    const f = saved(); f.sources.comparison.cash.window.startsOn = startsOn;
    expect(f.apply()).toMatchObject({ ready: true, deductionCents: 0, rows: [{ status: 'Outside remaining period' }] });
  }
});
it.each(['archived', 'removed', 'excluded', 'held', 'zero'])('does not deduct for %s opportunities/adjustments', kind => {
  const f = saved();
  if (kind === 'archived') f.row.archived = true;
  if (kind === 'removed') f.sources.opportunityForecast.entries = [];
  if (kind === 'excluded') f.opportunity.include = false;
  if (kind === 'held') f.opportunity.issue = 'Linked pledge now counted';
  if (kind === 'zero') f.opportunity.countedCents = 0;
  expect(f.apply()).toMatchObject({ ready: true, deductionCents: 0 });
});
it.each(['amount', 'version', 'bucket', 'missingBucket', 'missingOpportunities', 'missingCash', 'invalidTotal'])('holds projections for %s changes rather than silently applying an old review', kind => {
  const f = saved();
  if (kind === 'amount') f.opportunity.cents++;
  if (kind === 'version') f.opportunity.opportunityVersion = 'version-two';
  if (kind === 'bucket') f.sources.comparison.cash.buckets[1].cents++;
  if (kind === 'missingBucket') f.sources.comparison.cash.buckets = [];
  if (kind === 'missingOpportunities') f.sources.opportunityForecast = null;
  if (kind === 'missingCash') f.sources.comparison.cash.ready = false;
  if (kind === 'invalidTotal') f.sources.comparison.cash.cents = null;
  expect(f.apply()).toMatchObject({ ready: false, netCents: null, comparison: { ready: false, cash: { cents: null } } });
  expect(previewGoalTotals(f.sources).unrestricted.projectedCents).toBeNull();
});
it.each(['-1', '0', '50000.01', '1e5', '1.001', '', 4])('rejects invalid amount %j', amount => {
  const { sources, input } = revenueOverlapFixture();
  expect(() => editForecastOverlap([], 'save', { ...input, amount }, sources.comparison, sources.opportunityForecast)).toThrow();
});
it('rejects duplicates, cumulative overdraw and stale selections', () => {
  const f = saved();
  expect(() => editForecastOverlap([f.row], 'save', f.input, f.sources.comparison, f.sources.opportunityForecast)).toThrow('already');
  expect(() => editForecastOverlap([], 'save', { ...f.input, bucketCents: 1 }, f.sources.comparison, f.sources.opportunityForecast)).toThrow('changed');
  f.sources.config.overlaps.entries.push({ ...f.row, key: 'second', date: '2025-12-09' });
  f.sources.comparison.cash.buckets.push({ date: '2025-12-09', fundName: 'Other', cents: 20000000 });
  expect(f.apply()).toMatchObject({ ready: false });
});
it('caps a historical bucket across different opportunities', () => {
  const f = saved(); f.row.bucketCents = 5000000; f.sources.comparison.cash.buckets[1].cents = 5000000;
  f.sources.opportunityForecast.entries.push({ ...f.opportunity, nxtOpportunityId: '902' });
  const input = { ...f.input, nxtOpportunityId: '902', bucketCents: 5000000, opportunityBasis: JSON.stringify(['902','101','version-one',5000000,0,10000000]) };
  const other = editForecastOverlap([f.row], 'save', input, f.sources.comparison, f.sources.opportunityForecast); other.key = 'second';
  f.sources.config.overlaps.entries.push(other);
  expect(f.apply()).toMatchObject({ ready: false });
});
it('allows removing a stale review without requiring source data', () => {
  const f = saved(); const result = editForecastOverlap([f.row], 'archive', { key: f.row.key }, null, null);
  expect(result.archived).toBe(true); expect(f.row.archived).toBe(false);
});
it('reduces historical Impact funding before campaign funding allocation, preserving source eligibility', () => {
  const { sources, input } = revenueOverlapFixture();
  sources.config.salaryGoal.cents = 200000000;
  const preview = revenueChangePreview(sources, { kind: 'overlap', operation: 'save', revision: 'cash-one',
    draft: { ...input, fundName: 'Impact', bucketCents: 10000000 } });
  expect(preview.error).toBeUndefined();
  expect(preview.proposed.salary.projectedCents).toBe(preview.current.salary.projectedCents - 4000000);
  expect(preview.proposed.salary.operatingSupportCents).toBe(preview.current.salary.operatingSupportCents + 4000000);
  expect(preview.proposed.unrestricted.projectedCents).toBe(preview.current.unrestricted.projectedCents);
});
it('shows the campaign funding obligation without changing totals and leaves unknown funding unknown', () => {
  const { sources: s } = revenueOverlapFixture();
  const goal = unrestrictedRevenueGoal(s.config, s.reinvestmentSnapshot, s.cashSnapshot, s.now, s.cashFundNames, s.savings);
  const expected = projectedRevenueGoal(s.config, goal, s.pledgeData.snapshot, s.opportunityForecast, s.comparison);
  const rows = salaryObligationRows(s.config, goal, expected);
  expect(rows.find(row => row.label === 'Still to cover with current funding').cents).toBe(35000000);
  expect(rows.at(-1).cents).toBe(0);
  expect(rows.some(row => row.label === 'Gift re-investment allocated to campaign funding' && row.cents === 10000000)).toBe(true);
  expect(salaryObligationRows(s.config, goal, { ...expected, salaryExpectedCents: null }).at(-1).cents).toBeNull();
});
it.each([false, {}, [null], [{ key: 'bad' }]])('rejects malformed saved state %j', entries => {
  expect(() => validateForecastOverlaps(entries)).toThrow();
  const { sources: s } = revenueOverlapFixture();
  expect(applyForecastOverlaps({ ...s.config, overlaps: { entries } }, s.comparison, s.opportunityForecast).ready).toBe(false);
});
