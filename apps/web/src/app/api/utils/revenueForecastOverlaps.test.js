// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ cash: vi.fn(), comparisons: vi.fn(), opportunities: vi.fn() }));
vi.mock('./sql', () => ({ default: vi.fn(() => { throw new Error('Live database forbidden'); }) }));
vi.mock('./fyBudgetCash', () => ({ readBudgetCashState: m.cash }));
vi.mock('./fySamePeriod', () => ({ readSamePeriodStates: m.comparisons }));
vi.mock('./opportunityInstallments', () => ({ readOpportunityInstallments: m.opportunities }));
import { saveForecastOverlap } from './revenueForecastOverlaps';
import { saveRevenueGoalTargets } from './fyRevenueAdjustments';
import { revenueOverlapFixture } from '../../../../test/fixtures/revenueOverlap.mjs';
import { revenueExportFixture, exportTime } from '../../../../test/fixtures/revenueExport.mjs';
const user = { id: 7, name: 'Fictional Admin' };
function fixture() {
  const { input, sources } = revenueOverlapFixture();
  let stored = { revision: null };
  const db = vi.fn(async (strings, ...args) => {
    if (strings[0].startsWith('SELECT')) return [{ payload: structuredClone(stored) }];
    stored = JSON.parse(strings[0].startsWith('INSERT') ? args[1] : args[0]); return [{ report_key: 'saved' }];
  });
  m.cash.mockResolvedValue({ source: { fundNames: { impact: 'Impact' } } });
  m.comparisons.mockResolvedValue(revenueExportFixture().samePeriodData);
  m.opportunities.mockResolvedValue(sources.opportunityForecast);
  return { db, user, now: exportTime, revision: null, operation: 'save', input, state: () => stored };
}
beforeEach(() => vi.clearAllMocks());
it('saves one audited adjustment, preserves it through goal edits and rejects a stale revision', async () => {
  const f = fixture(), saved = await saveForecastOverlap(f), row = saved.overlaps.entries[0];
  expect(row).toMatchObject({ cents: 4000000, reason: f.input.reason, updatedBy: user.name });
  expect(row.key).not.toBe('preview-only');
  expect(saved.overlaps.history[0]).toMatchObject({ userId: user.id, before: null, operation: 'save' });
  expect(saved.manual.history).toEqual([]);
  const next = await saveRevenueGoalTargets({ ...f, revision: saved.manual.revision, input: { unrestrictedAmount: '7000000', salaryAmount: '900000', reason: 'Fictional budget', confirmed: true } });
  expect(next.overlaps).toEqual(saved.overlaps);
  await expect(saveForecastOverlap(f)).rejects.toMatchObject({ status: 409 });
});
it('archives without reading unavailable sources and retains audit history', async () => {
  const f = fixture(), saved = await saveForecastOverlap(f);
  vi.clearAllMocks(); m.cash.mockRejectedValue(new Error('Unavailable'));
  const result = await saveForecastOverlap({ ...f, revision: saved.manual.revision, operation: 'archive', input: { key: saved.overlaps.entries[0].key, confirmed: true, reason: 'No longer overlaps' } });
  expect(result.overlaps.entries[0].archived).toBe(true); expect(result.overlaps.historyCount).toBe(2);
  expect(m.cash).not.toHaveBeenCalled(); expect(m.opportunities).not.toHaveBeenCalled();
});
it.each([{ confirmed: false }, { reason: '' }, { bucketCents: 1 }, { opportunityBasis: 'changed' }, { amount: '50000.01' }, { userId: 99 }])('rejects unsafe or stale input %j without writing', async patch => {
  const f = fixture();
  await expect(saveForecastOverlap({ ...f, input: { ...f.input, ...patch } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it('does not write after fiscal rollover or a concurrent save', async () => {
  const f = fixture();
  await expect(saveForecastOverlap({ ...f, now: new Date('2027-07-02T12:00:00Z') })).rejects.toThrow('fiscal-year');
  f.db.mockImplementationOnce(async () => [{ payload: { revision: null } }]).mockImplementationOnce(async () => []);
  await expect(saveForecastOverlap(f)).rejects.toMatchObject({ status: 409 });
});
