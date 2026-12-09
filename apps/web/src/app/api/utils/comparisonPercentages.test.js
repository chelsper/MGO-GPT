// @vitest-environment node
import { expect, it, vi } from 'vitest';
vi.mock('./sql', () => ({ default: vi.fn(() => { throw new Error('Live database forbidden'); }) }));
import { saveComparisonPercentages } from './comparisonPercentages';
import { manualGoalConfig, saveRevenueGoalTargets } from './fyRevenueAdjustments';
const input = { taxConservativePercent: '75.25', taxHighEndPercent: '125', cashConservativePercent: '60', cashHighEndPercent: '140', confirmed: true, reason: 'Fictional forecast review' };
function fixture() {
  let stored = { revision: null, unrelated: 'preserved' };
  const db = vi.fn(async (strings, ...args) => {
    if (strings[0].startsWith('SELECT')) return [{ payload: structuredClone(stored) }];
    stored = JSON.parse(strings[0].startsWith('INSERT') ? args[1] : args[0]); return [{ report_key: 'saved' }];
  });
  return { db, input, revision: null, operation: 'save', user: { id: 7, name: 'Fictional Admin' }, now: new Date('2026-12-09T15:00:00Z'), state: () => stored };
}
it('saves an audited shared setting, preserves other state and survives subsequent goal edits', async () => {
  const f = fixture(), result = await saveComparisonPercentages(f);
  expect(result.comparisonPercentages.rates).toEqual({ tax: { conservativeBps: 7525, highEndBps: 12500 }, cash: { conservativeBps: 6000, highEndBps: 14000 } });
  expect(result.comparisonPercentages.history[0]).toMatchObject({ userId: 7, reason: input.reason, before: { rates: { tax: { conservativeBps: 8000 } } } });
  expect(result.manual.history).toEqual([]); expect(f.state().unrelated).toBe('preserved');
  expect(f.db).toHaveBeenCalledTimes(2);
  const next = await saveRevenueGoalTargets({ ...f, revision: result.manual.revision, input: { unrestrictedAmount: '7000000', salaryAmount: '900000', reason: 'Fictional budget', confirmed: true } });
  expect(next.comparisonPercentages).toEqual(result.comparisonPercentages);
  await expect(saveComparisonPercentages(f)).rejects.toMatchObject({ status: 409 });
});
it.each([{ confirmed: false }, { reason: '' }, { taxConservativePercent: '101' }, { cashHighEndPercent: '99' }, { userId: 99 }, { taxHighEndPercent: undefined }])('rejects invalid input %j without writes', async patch => {
  const f = fixture(); await expect(saveComparisonPercentages({ ...f, input: { ...input, ...patch } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it('rejects unsupported operations, fiscal rollover, and simultaneous writes', async () => {
  const f = fixture();
  await expect(saveComparisonPercentages({ ...f, operation: 'reset' })).rejects.toThrow();
  await expect(saveComparisonPercentages({ ...f, now: new Date('2027-07-02T12:00:00Z') })).rejects.toThrow('fiscal-year');
  f.db.mockImplementationOnce(async () => [{ payload: { revision: null } }]).mockImplementationOnce(async () => []);
  await expect(saveComparisonPercentages(f)).rejects.toMatchObject({ status: 409 });
});
it('rejects malformed and wrong-year stored settings instead of replacing them', () => {
  expect(() => manualGoalConfig({ comparisonPercentages: null })).toThrow();
  const rates = manualGoalConfig({}).comparisonPercentages.rates;
  expect(() => manualGoalConfig({ period: '2025-07-01', comparisonPercentages: { rates } })).toThrow();
});
