import React from 'react';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router';
import Page from '@/app/reports/dashboards/fy-revenue-goals/page.jsx';
import {BUDGET_CASH_GROUPS, defaultBudgetFundNames} from '@/utils/fyBudgetCash';
import {manualSavingsTotals} from '@/utils/manualRevenueSavings';
import {setImpactSplit} from '@/utils/impactGiftAllocations';
import { samePeriodEstimates } from '@/utils/fySamePeriod';
import { editForecastOverlap } from '@/utils/revenueForecastOverlaps';
import { comparisonPercentages, parseComparisonPercentages } from '@/utils/comparisonPercentages';
import { contingencyDraftValues, contingencyFundingTotals } from '@/utils/contingencyFunding';
import { createPledgePlan, plannedInstallment, pledgePlanningTotals, restorePledgeSettings, PLEDGE_SCENARIOS } from '@/utils/pledgePlanning';

export function revenueFixture() {
  const comparisonMode = new URLSearchParams(window.location.search).has('samePeriod');
  const attentionMode = new URLSearchParams(window.location.search).has('attention');
  const allocationMode = new URLSearchParams(window.location.search).has('pledgeAllocation');
  const pledgePlanMode = new URLSearchParams(window.location.search).has('pledgePlan');
  const overlapMode = new URLSearchParams(window.location.search).has('overlap');
  const percentageMode = new URLSearchParams(window.location.search).has('percentages');
  const contingencyMode = new URLSearchParams(window.location.search).has('contingency');
  const fundingSourcesMode = new URLSearchParams(window.location.search).has('fundingSources');
  const impactMode = new URLSearchParams(window.location.search).has('impactGifts');
  const RealDate = Date;
  let fixtureTime = RealDate.parse('2026-12-07T15:00:00Z');
  if (comparisonMode || attentionMode) {
    window.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [fixtureTime])); } static now() { return fixtureTime; } };
  }
  // No live configuration or donor records are used by this browser fixture.
  const year = new Date().getUTCFullYear() + (new Date().getUTCMonth() >= 6 ? 1 : 0);
  const period = {label: `FY${String(year).slice(-2)}`, startsOn: `${year - 1}-07-01`, endsOn: `${year}-06-30`};
  const refreshedAt = `${year - 1}-12-01T12:00:00Z`;
  const entries = [
    {key: 'received', label: 'Fictional received contribution', cents: 10000000, status: 'received', origin: 'manual', reason: 'Fictional separate receipt'},
    {key: 'expected', label: 'Fictional counted contribution', cents: 20000000, status: 'expected', origin: 'manual', reason: 'Fictional planned receipt'},
  ];
  const savingsEntries = [
    {key: 'operating', label: 'Fictional operating saving', cents: 1000000, category: 'operating', status: 'realized', reason: 'Fictional expense saving'},
    {key: 'salary', label: 'Fictional salary saving', cents: 2000000, category: 'salary', status: 'expected', reason: 'Fictional expense forecast'},
  ];
  if (fundingSourcesMode) Object.assign(entries[0], { fundingSource: 'other_current_year', receivedDate: '2026-12-01' });
  const base = '/api/reports/fy-revenue-goals';
  const responses = {
    '/api/reports/configurations': {canManage: false, configurations: [{key: 'fy-revenue-goals', title: 'FY Revenue Goals', canView: true}]},
    [base]: {title: 'FY Revenue Goals', revision: 'revenue-one', canManage: true, canEditGoals: true,
      source: {queryId: '31074', queryName: 'Fictional eligible gifts', projection: 'set_aside', columns: {}, confirmed: true},
      goal: {...period, cents: 650000000, salaryGoal: {cents: 85000000, fundGroup: 'impact', fundName: 'Future. Made. Impact Fund', includeReinvestment: true},
        fixedContributions: entries, manual: {revision: 'manual-one', entries, history: [], historyCount: 0}},
      savings: {revision: 'savings-one', period, activeFiscalYear: true, entries: savingsEntries, totals: manualSavingsTotals(savingsEntries), history: [], historyCount: 0},
      contingency: {revision: null, period, activeFiscalYear: true, entries: [], totals: contingencyFundingTotals([]), history: [], historyCount: 0},
      snapshot: {receivedCents: 100000000, projectedCents: 10000000, giftCount: 10, rawRows: 10, duplicateRows: 0, refreshedAt}},
    [`${base}/budget-cash`]: {revision: 'cash-one', canManage: true, source: {mode: 'gift', columns: {}, confirmed: true, fundNames: defaultBudgetFundNames()},
      snapshot: {receivedCents: 90000000, giftCount: 9, rawRows: 9, duplicateRows: 0, funds: [], refreshedAt,
        groups: BUDGET_CASH_GROUPS.map(group => ({...group, receivedCents: group.key === 'impact' ? 40000000 : group.key === 'other' ? 50000000 : 0, fundCount: 1}))}},
    [`${base}/budget-pledges`]: {revision: 'pledge-one', canManage: true, source: {queryName: 'Fictional pledge installments', columns: {}},
      rows: [], page: 1, pages: 1, matchedCount: 0, job: null, snapshot: {period, refreshedAt, outstandingCents: 30000000, countableCents: 30000000,
        fundTotals: [{fundName: 'Future. Made. Impact Fund', countableCents: 20000000}, {fundName: 'Other Scholarship', countableCents: 10000000}],
        installmentCount: 3, pledgeCount: 3, checkedPledges: 3, settledCount: 0, duplicateRows: 0, outsidePeriodRows: 0}},
    [`${base}/opportunity-installments`]: {canManage: true, forecast: {revision: 'forecast-one', period, activeFiscalYear: true, totalCents: 5000000,
      conservativeTotalCents: 0, highEndTotalCents: 10000000,
      pledgeRefreshedAt: refreshedAt, entries: [], history: []}},
  };
  responses[`${base}/budget-pledges`].snapshot.monthlyTotals = [{month:`${year}-01`,countableCents:30000000}];
  if (new URLSearchParams(window.location.search).has('campaignCap')) {
    responses[base].goal.salaryGoal.cents = 82000000;
    Object.assign(responses[`${base}/opportunity-installments`].forecast, {
      campaignTotalCents: 5000000, conservativeCampaignTotalCents: 0, highEndCampaignTotalCents: 10000000,
    });
  }
  if (allocationMode || pledgePlanMode) {
    savingsEntries.push({key:'expected-operating',label:'Fictional planned savings',cents:3000000,category:'operating',status:'expected',reason:'Planned reduction'});
    const list = responses[`${base}/budget-pledges`];
    list.rows = [{key:'1:11',giftId:'1',name:'Fictional Split Donor',fundName:'Future. Made. Impact Fund',dueDate:`${year}-01-01`,
      outstandingCents:20000000,countableCents:20000000,scheduledCents:20000000}];
    list.matchedCount = 1;
    if (pledgePlanMode) {
      list.rows.push({key:'2:22',giftId:'2',name:'Fictional Scholarship Donor',fundName:'Other Scholarship',dueDate:`${year}-01-01`,
        outstandingCents:10000000,countableCents:10000000,scheduledCents:10000000});
      list.matchedCount = 2;
    }
  }
  if (impactMode) {
    Object.assign(responses[`${base}/budget-cash`].snapshot, {impactPeriod:period.startsOn,impactGifts:[
      {key:'52',giftId:'52',fundId:'105',donor:'Fictional donor',type:'Pledge Payment',date:`${year-1}-12-01`,cents:40000000},
    ]});
    if (new URLSearchParams(window.location.search).has('fromPledge')) {
      const cash = responses[`${base}/budget-cash`];
      cash.snapshot = setImpactSplit(cash.snapshot, '52', {source:'pledge',reason:'Expected pledge plan',dueDate:`${year}-01-01`,
        campaignCents:30000000,revenueCents:7500000,excludedCents:2500000});
    }
  }
  if (new URLSearchParams(window.location.search).has('insights')) {
    entries[1].expectedDate = '2027-01-15'; savingsEntries[1].date = '2027-02-01';
    responses[base].lastRefreshChange = {from:'2026-11-24T12:00:00Z',to:refreshedAt,beforeCents:8000000,afterCents:10000000,deltaCents:2000000};
  }
  if (comparisonMode) {
    const snapshot = {period: {startsOn:'2025-07-01',endsOn:'2026-06-30'},coverageStartsOn:'2025-07-01',refreshedAt};
    const states = {
      tax: {canManage:true,revision:'tax-one',source:{queryId:'31162',queryName:'Fictional tax comparison',projection:'set_aside',confirmed:true,
        columns:{giftId:'System Record ID',amount:'Gift Amount',giftDate:'Gift Date',giftType:'Gift Type'}},snapshot:{...snapshot,days:[{date:'2025-12-08',cents:100000000}]}},
      cash: {canManage:true,revision:'cash-comparison-one',source:{queryId:'31163',queryName:'Fictional cash comparison',mode:'gift',confirmed:true,
        columns:{giftId:'System Record ID',amount:'Gift Amount',giftDate:'Gift Date',giftType:'Gift Type',fundId:'Fund System Record ID',fundName:'Fund Description'}},
        snapshot:{...snapshot,days:[{date:'2025-12-08',cents:30000000,funds:[{name:'Future. Made. Impact Fund',cents:10000000},{name:'Other',cents:20000000}]}]}},
    };
    responses[base].samePeriod = states;
    responses[`${base}/same-period/tax`] = states.tax; responses[`${base}/same-period/cash`] = states.cash;
  }
  if (attentionMode) {
    entries[1].expectedDate = '2026-12-01';
    savingsEntries[1].date = '2026-12-02';
    responses[`${base}/budget-cash`].snapshot.refreshedAt = '2026-11-01T12:00:00Z';
    responses[`${base}/budget-pledges`].snapshot.adjustmentsNeedingReview = 2;
    responses[`${base}/opportunity-installments`].forecast.entries = [{nxtOpportunityId:'901',opportunityId:'nxt:901',
      title:'Fictional forecast review',constituentName:'Fictional donor',cents:7000000,countedCents:0,include:true,
      issue:'The linked pledge is already included in this fiscal year.',fundraisers:[]}];
  }
  if (new URLSearchParams(window.location.search).has('revenueViewer')) {
    for (const value of Object.values(responses)) { value.canManage = false; value.canEditGoals = false; }
  }
  if (overlapMode) {
    responses[base].goal.overlaps = { entries: [], history: [], historyCount: 0 };
    responses[`${base}/opportunity-installments`].forecast.entries = [{nxtOpportunityId:'901',constituentId:'101',opportunityVersion:'version-one',
      constituentName:'Fictional Donor',title:'Scholarship forecast',include:true,issue:'',cents:5000000,conservativeCents:0,highEndCents:10000000,
      countedCents:5000000,countedConservativeCents:0,countedHighEndCents:10000000,fundraisers:[]}];
  }
  window.fixture = {requests: [], updateSavedGoals() {
    responses[base].goal.cents = 700000000;
    responses[base].goal.salaryGoal.cents = 60000000;
    responses[base].goal.fixedContributions[1].cents = 30000000;
    responses[`${base}/opportunity-installments`].forecast.totalCents = 10000000;
  }, ...(comparisonMode ? {setTime(value) {
    fixtureTime = RealDate.parse(value);
    document.dispatchEvent(new Event('visibilitychange'));
  }} : {})};
  window.fetch = async (url, options = {}) => {
    window.fixture.requests.push({url, method: options.method || 'GET'});
    if (impactMode && url === `${base}/budget-cash` && options.method === 'POST') {
      const command = JSON.parse(options.body), cash = responses[url];
      if (!cash.canManage || command.revision !== cash.revision || !['allocate-impact','reset-impact'].includes(command.operation) ||
        command.input.key !== '52' || !command.input.reason) throw new Error('Unexpected fictional cash split');
      cash.snapshot = setImpactSplit(cash.snapshot, command.input.key, command.operation === 'reset-impact' ? null :
        {campaignCents: Number(command.input.campaignAmount)*100, revenueCents: Number(command.input.revenueAmount)*100,
          excludedCents: Number(command.input.excludedAmount)*100, reason: command.input.reason, updatedBy: 'Fictional Admin'});
      cash.revision += '-saved';
      return Response.json(cash);
    }
    if (fundingSourcesMode && url === `${base}/manual-cash` && options.method === 'POST') {
      const command = JSON.parse(options.body), goal = responses[base].goal;
      if (!responses[base].canManage || command.operation !== 'save' || command.revision !== goal.manual.revision ||
          command.input.key !== 'received' || command.input.amount !== '100000.00' || !command.input.confirmed || !command.input.reason ||
          !['prior_year', 'other_current_year'].includes(command.input.fundingSource)) throw new Error('Unexpected fictional source classification');
      entries[0].fundingSource = command.input.fundingSource;
      goal.manual.revision = 'manual-two';
      return Response.json({ goal });
    }
    if (contingencyMode && url === `${base}/contingency`) {
      const current = responses[base].contingency;
      if (options.method === 'POST') {
        const command = JSON.parse(options.body);
        if (!responses[base].canManage || !['save','archive','restore'].includes(command.operation) || command.revision !== current.revision ||
          !command.input.reason || (command.operation !== 'archive' && !command.input.confirmed)) throw new Error('Unexpected fictional contingency command');
        const before = current.entries.find(item => item.key === command.input.key);
        const after = command.operation === 'save' ? {...contingencyDraftValues(command.input),key:before?.key||'fictional-fallback',archived:false}
          : {...before,archived:command.operation === 'archive'};
        current.entries = [...current.entries.filter(item => item.key !== after.key),after]; current.totals = contingencyFundingTotals(current.entries);
        current.revision = current.revision ? '00000000-0000-0000-0000-000000000002' : '00000000-0000-0000-0000-000000000001';
        current.history.unshift({operation:command.operation,before,after,by:'Fictional Admin',at:new Date().toISOString(),reason:command.input.reason}); current.historyCount++;
      }
      return Response.json({contingency:current,canManage:responses[base].canManage});
    }
    if (percentageMode && url === `${base}/comparison-percentages` && options.method === 'POST') {
      const command = JSON.parse(options.body), goal = responses[base].goal;
      if (!responses[base].canEditGoals || command.operation !== 'save' || command.revision !== goal.manual.revision || !command.input.confirmed || !command.input.reason)
        throw new Error('Unexpected fictional percentage command');
      const before = { rates: comparisonPercentages(goal) }, rates = parseComparisonPercentages(command.input);
      const after = { rates, reason: command.input.reason, updatedAt: new Date().toISOString(), updatedBy: 'Fictional Admin' };
      goal.comparisonPercentages = { ...after, history: [{ before, after, reason: command.input.reason, at: after.updatedAt, by: after.updatedBy }] };
      goal.manual.revision += '-next';
      return Response.json({goal});
    }
    if (overlapMode && url === `${base}/forecast-overlaps` && options.method === 'POST') {
      const command = JSON.parse(options.body), goal = responses[base].goal;
      if (!['save','archive'].includes(command.operation) || command.revision !== goal.manual.revision || !command.input.confirmed)
        throw new Error('Unexpected fictional overlap command');
      const entries = goal.overlaps.entries;
      const after = editForecastOverlap(entries, command.operation, command.input,
        samePeriodEstimates(responses[base].samePeriod,new Date(),goal.salaryGoal.fundName),responses[`${base}/opportunity-installments`].forecast);
      Object.assign(after,{key:command.input.key||'fixture-overlap',reason:command.input.reason});
      goal.overlaps.entries = command.input.key ? entries.map(row=>row.key===after.key?after:row) : [...entries,after];
      goal.manual.revision += '-next';
      return Response.json({goal});
    }
    if (pledgePlanMode && url === `${base}/budget-pledges` && options.method === 'POST') {
      const command = JSON.parse(options.body), list = responses[url], row = list.rows[0];
      if (!list.canManage || !['plan','reset-plan'].includes(command.operation) || command.revision !== list.revision ||
        command.input?.key !== row.key || !command.input.reason) throw new Error('Unexpected fictional pledge plan command');
      list.rows[0] = command.operation === 'plan' ? plannedInstallment(row, {...createPledgePlan(row, command.input.scenarios),
        reason:command.input.reason,updatedAt:refreshedAt,updatedBy:'Fictional Admin'}) : restorePledgeSettings(row);
      const scenarios = Object.fromEntries(PLEDGE_SCENARIOS.map(key => [key,pledgePlanningTotals(list.rows,key)]));
      Object.assign(list.snapshot,scenarios.expected,{scenarios});
      list.revision += '-next'; return Response.json(list);
    }
    if (allocationMode && url === `${base}/budget-pledges` && options.method === 'POST') {
      const command = JSON.parse(options.body), list = responses[url], row = list.rows[0];
      if (command.operation !== 'allocate' || command.revision !== list.revision || command.input?.key !== row.key ||
        command.input.salaryAmount !== '40000' || command.input.reason !== 'Approved fictional split') throw new Error('Unexpected fictional allocation command');
      list.revision = 'pledge-two';
      row.salaryAllocationCents = 4000000; row.revenueAllocationCents = 16000000;
      row.allocation = {reason:command.input.reason,updatedBy:'Fictional Admin',updatedAt:refreshedAt};
      list.snapshot.fundTotals[0] = {fundName:row.fundName,countableCents:20000000,manualSalaryCents:4000000,manualRevenueCents:16000000,automaticCents:0};
      return Response.json(list);
    }
    if (options.method && options.method !== 'GET') throw new Error('Revenue fixture blocks all writes and refreshes');
    // Workbook contents are independently tested with ExcelJS; this fixture tests the browser handoff only.
    if (url === `${base}/export`) return new Response(new Uint8Array([80,75,3,4]), { headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': 'attachment; filename="JU-FY27-Revenue-Goals-fixture.xlsx"' } });
    if (!Object.hasOwn(responses, url)) throw new Error('Unexpected revenue fixture request');
    return Response.json(responses[url]);
  };
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  return <QueryClientProvider client={client}><MemoryRouter><Page /></MemoryRouter></QueryClientProvider>;
}
