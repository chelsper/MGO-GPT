import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ComparisonPercentageSettings from './ComparisonPercentageSettings';
import { RevenuePreviewContext } from './RevenueChangePreview';
import { revenuePreviewFixture } from '../../../../../test/fixtures/revenuePreview.mjs';
import { parseComparisonPercentages } from '@/utils/comparisonPercentages';
beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function fixture(overrides = {}) {
  const sources = revenuePreviewFixture(), props = { config: sources.config, canEdit: true, managementMode: true, onChange: vi.fn(), onBlocked: vi.fn(), ...overrides };
  const wrap = next => <RevenuePreviewContext.Provider value={sources}><ComparisonPercentageSettings {...next} /></RevenuePreviewContext.Provider>;
  const view = render(wrap(props)); return { sources, props, wrap, view };
}
function complete() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit projection percentages' }));
  fireEvent.change(screen.getByLabelText(/^Gift tax: Conservative/), { target: { value: '50' } });
  fireEvent.change(screen.getByLabelText(/^Gift tax: High-end/), { target: { value: '120' } });
  fireEvent.change(screen.getByLabelText(/^Budget-relieving cash: Conservative/), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText(/^Budget-relieving cash: High-end/), { target: { value: '150' } });
  fireEvent.change(screen.getByLabelText('Reason for percentage change'), { target: { value: 'Fictional review' } });
  fireEvent.click(screen.getByRole('checkbox'));
}
it('previews all scenarios for both goals without requests, cancels without writes, and protects open work', () => {
  const f = fixture(); complete();
  const preview = screen.getByRole('region', { name: 'Before you save' });
  expect(preview).toHaveTextContent('$1,030,000.00'); expect(preview).toHaveTextContent('$1,450,000.00'); expect(preview).toHaveTextContent('$830,000.00');
  expect(within(preview).getAllByText('Conservative year-end').length).toBe(2);
  expect(f.props.onBlocked).toHaveBeenLastCalledWith(true); expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('region', { name: 'Before you save' })).toBeNull();
  expect(f.props.onBlocked).toHaveBeenLastCalledWith(false); expect(f.props.onChange).not.toHaveBeenCalled();
});
it('restores defaults only in the draft and requires reconfirmation after every edit', () => {
  fixture(); complete();
  fireEvent.click(screen.getByRole('button', { name: 'Use default percentages' }));
  expect(screen.getByLabelText(/^Gift tax: Conservative/)).toHaveValue('80');
  expect(screen.getByLabelText(/^Budget-relieving cash: High-end/)).toHaveValue('100');
  expect(screen.getByRole('checkbox')).not.toBeChecked(); expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(/^Gift tax: Conservative/), { target: { value: '101' } });
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByRole('button', { name: 'Save projection percentages' })).toBeDisabled();
});
it('blocks duplicate saves and retains drafts on uncertain responses without a retry write', async () => {
  const f = fixture(); complete();
  fetch.mockResolvedValue({ ok: false, json: async () => ({ error: 'Save not confirmed' }) });
  const button = screen.getByRole('button', { name: 'Save projection percentages' });
  fireEvent.click(button); fireEvent.click(button);
  await screen.findByRole('alert'); expect(fetch).toHaveBeenCalledTimes(1);
  const [url, options] = fetch.mock.calls[0]; expect(url).toBe('/api/reports/fy-revenue-goals/comparison-percentages');
  expect(JSON.parse(options.body)).toMatchObject({ operation: 'save', revision: 'cash-one', input: { taxConservativePercent: '50', confirmed: true } });
  expect(screen.getByLabelText(/^Gift tax: Conservative/)).toHaveValue('50');
  expect(button).toBeDisabled(); expect(f.props.onChange).not.toHaveBeenCalled();
  expect(within(screen.getByRole('region', { name: 'Before you save' })).queryByRole('article')).toBeNull();
});
it('publishes only the server result after success and blocks stale shared revisions', async () => {
  const f = fixture(); complete();
  const result = { ...f.props.config, manual: { ...f.props.config.manual, revision: 'cash-two' }, comparisonPercentages: { rates: parseComparisonPercentages({ taxConservativePercent: '50', taxHighEndPercent: '120', cashConservativePercent: '60', cashHighEndPercent: '150' }) } };
  f.view.rerender(f.wrap({ ...f.props, config: result }));
  expect(screen.getByRole('button', { name: 'Save projection percentages' })).toBeDisabled(); expect(fetch).not.toHaveBeenCalled();
  f.view.rerender(f.wrap(f.props)); fetch.mockResolvedValue({ ok: true, json: async () => ({ goal: result }) });
  fireEvent.click(screen.getByRole('button', { name: 'Save projection percentages' }));
  await waitFor(() => expect(f.props.onChange).toHaveBeenCalledWith(result));
  expect(screen.queryByLabelText(/^Gift tax: Conservative/)).toBeNull();
});
it('keeps percentages visible to readers but hides editing outside management or without permission', () => {
  const f = fixture({ canEdit: false });
  expect(screen.getByRole('region', { name: 'Projection percentages' })).toHaveTextContent('Conservative 80%');
  expect(screen.queryByRole('button', { name: 'Edit projection percentages' })).toBeNull();
  f.view.rerender(f.wrap({ ...f.props, canEdit: true, managementMode: false }));
  expect(screen.queryByRole('button', { name: 'Edit projection percentages' })).toBeNull(); expect(fetch).not.toHaveBeenCalled();
});
