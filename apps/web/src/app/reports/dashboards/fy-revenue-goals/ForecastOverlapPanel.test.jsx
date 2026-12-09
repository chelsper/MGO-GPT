import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ForecastOverlapPanel from './ForecastOverlapPanel';
import { RevenuePreviewContext } from './RevenueChangePreview';
import { revenueOverlapFixture } from '../../../../../test/fixtures/revenueOverlap.mjs';
import { editForecastOverlap, overlapBucketKey } from '@/utils/revenueForecastOverlaps';
beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function fixture(overrides = {}) {
  const f = revenueOverlapFixture(), props = { config: f.sources.config, comparison: f.sources.comparison,
    opportunityForecast: f.sources.opportunityForecast, canEdit: true, managementMode: true, onChange: vi.fn(), onBlocked: vi.fn(), ...overrides };
  const wrap = next => <RevenuePreviewContext.Provider value={f.sources}><ForecastOverlapPanel {...next} /></RevenuePreviewContext.Provider>;
  const view = render(wrap(props));
  return { ...f, props, view, wrap };
}
function complete(input) {
  fireEvent.click(screen.getByRole('button', { name: 'Add reviewed overlap' }));
  fireEvent.change(screen.getByLabelText('Included opportunity'), { target: { value: input.nxtOpportunityId } });
  fireEvent.change(screen.getByLabelText('Historical date and fund'), { target: { value: overlapBucketKey(input) } });
  fireEvent.change(screen.getByLabelText('Overlap amount ($)'), { target: { value: input.amount } });
  fireEvent.change(screen.getByLabelText('Reason for this change'), { target: { value: input.reason } });
  fireEvent.click(screen.getByRole('checkbox'));
}
it('previews both goals without requests, cancels without writes and protects open work', () => {
  const f = fixture(); complete(f.input);
  expect(screen.getByRole('region', { name: 'Before you save' })).toHaveTextContent('$1,190,000.00');
  expect(f.props.onBlocked).toHaveBeenLastCalledWith(true); expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('region', { name: 'Before you save' })).toBeNull();
  expect(f.props.onBlocked).toHaveBeenLastCalledWith(false); expect(f.props.onChange).not.toHaveBeenCalled();
});
it('saves once with the current revision and retains the draft on an uncertain response', async () => {
  const f = fixture(); complete(f.input);
  fetch.mockResolvedValue({ ok: false, json: async () => ({ error: 'Save not confirmed' }) });
  fireEvent.click(screen.getByRole('button', { name: 'Save reviewed overlap' }));
  await screen.findByRole('alert');
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, options] = fetch.mock.calls[0]; expect(url).toBe('/api/reports/fy-revenue-goals/forecast-overlaps');
  expect(JSON.parse(options.body)).toEqual({ operation: 'save', revision: 'cash-one', input: f.input });
  expect(screen.getByLabelText('Overlap amount ($)')).toHaveValue('40000');
  expect(screen.getByRole('button', { name: 'Save reviewed overlap' })).toBeDisabled();
  expect(within(screen.getByRole('region', { name: 'Before you save' })).queryByRole('article')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save reviewed overlap' })); expect(fetch).toHaveBeenCalledTimes(1);
});
it('publishes the server result only after success and blocks stale shared revisions', async () => {
  const f = fixture(); complete(f.input);
  const result = { ...f.props.config, manual: { ...f.props.config.manual, revision: 'cash-two' } };
  f.view.rerender(f.wrap({ ...f.props, config: result }));
  expect(screen.getByRole('button', { name: 'Save reviewed overlap' })).toBeDisabled(); expect(fetch).not.toHaveBeenCalled();
  f.view.rerender(f.wrap(f.props));
  fetch.mockResolvedValue({ ok: true, json: async () => ({ goal: result }) });
  fireEvent.click(screen.getByRole('button', { name: 'Save reviewed overlap' }));
  await waitFor(() => expect(f.props.onChange).toHaveBeenCalledWith(result));
  expect(screen.queryByLabelText('Overlap amount ($)')).toBeNull();
});
it('allows archive recovery with missing source data but hides editing from viewers', () => {
  const { sources, input } = revenueOverlapFixture();
  const row = editForecastOverlap([], 'save', input, sources.comparison, sources.opportunityForecast);
  const config = { ...sources.config, overlaps: { entries: [row] } };
  const f = fixture({ config, comparison: null, opportunityForecast: null });
  fireEvent.click(screen.getByRole('button', { name: 'Remove overlap' }));
  expect(screen.queryByLabelText('Included opportunity')).toBeNull();
  fireEvent.change(screen.getByLabelText('Reason for this change'), { target: { value: 'Remove old review' } });
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByRole('button', { name: 'Confirm removal' })).toBeEnabled();
  f.view.rerender(f.wrap({ ...f.props, canEdit: false }));
  expect(screen.queryByRole('button', { name: 'Confirm removal' })).toBeNull(); expect(fetch).not.toHaveBeenCalled();
});
