import { revenuePreviewFixture } from './revenuePreview.mjs';
import { overlapOpportunityBasis } from '../../src/utils/revenueForecastOverlaps';

export function revenueOverlapFixture() {
  const sources = revenuePreviewFixture();
  const opportunity = { nxtOpportunityId: '901', constituentId: '101', opportunityVersion: 'version-one',
    constituentName: 'Fictional Donor', title: 'Scholarship forecast', include: true, issue: '',
    cents: 5000000, conservativeCents: 0, highEndCents: 10000000, countedCents: 5000000,
    countedConservativeCents: 0, countedHighEndCents: 10000000 };
  sources.opportunityForecast.entries = [opportunity];
  const input = { nxtOpportunityId: '901', date: '2025-12-08', fundName: 'Other', bucketCents: 20000000,
    opportunityBasis: overlapOpportunityBasis(opportunity), amount: '40000', reason: 'Reviewed fictional gift', confirmed: true };
  sources.config.overlaps = { entries: [], history: [], historyCount: 0 };
  return { sources, input, opportunity };
}
