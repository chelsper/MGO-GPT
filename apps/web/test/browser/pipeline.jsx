import React, { useState } from 'react';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router';
import {PipelineReport} from '@/app/reports/opportunity-pipeline/page.jsx';
import {buildPipelineReport} from '@/utils/pipelineReport';
import {mergePipelineNxtSnapshot} from '@/utils/pipelineNxtSnapshot';
import styles from '@/app/reports/opportunity-pipeline/pipeline.module.css';

export function pipelineFixture() {
  const viewer = new URLSearchParams(location.search).has('pipelineViewer');
  const missingStatus = new URLSearchParams(location.search).has('pipelineMissingStatus');
  const nameChecks = new URLSearchParams(location.search).has('pipelineNameChecks');
  const forecastEditing = new URLSearchParams(location.search).has('pipelineForecast') && !viewer;
  const year = new Date().getUTCFullYear() + (new Date().getUTCMonth() >= 6 ? 1 : 0);
  const users = [{id: 1, name: 'Fictional Fundraiser', blackbaud_constituent_id: '200'}];
  const raw = {id: '1', user_id: 1, title: 'Fictional saved opportunity', prospect_name: 'Fictional Avery',
    blackbaud_constituent_id: '100', blackbaud_opportunity_id: '900', estimated_amount: 1000,
    current_stage: 'Cultivation', opportunity_status: 'Active', expected_date: `${year}-04-01`, updated_at: '2020-01-01'};
  const original = buildPipelineReport([raw], users);
  let source = {status: 'idle', publishedAt: null}, snapshot = null, nameStage = 0;
  if (new URLSearchParams(location.search).has('pipelineBackground')) source = {status:'running', mode:'full', canResume:true, backgroundEnabled:true, fetched:0};
  window.fixture = {requests: []};
  let forecastEntry = null;
  window.fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    window.fixture.requests.push({url, method: options.method || 'GET', body});
    if (url === '/api/reports/configurations') return Response.json({configurations: []});
    if (url.startsWith('/api/reports/fy-revenue-goals/opportunity-installments?')) {
      if (!forecastEditing || new URL(url, location.origin).searchParams.get('opportunityId') !== 'nxt:901') throw new Error('Unauthorized fictional planning request');
      if (options.method === 'POST') {
        if (body.operation !== 'save' || body.input?.opportunityId !== 'nxt:901') throw new Error('Incorrect fictional planning identity');
        forecastEntry = {cents:Math.round(Number(body.input.amount)*100),include:body.input.include,
          conservativeCents:body.input.conservativeAmount === '' ? null : Math.round(Number(body.input.conservativeAmount)*100),
          highEndCents:body.input.highEndAmount === '' ? null : Math.round(Number(body.input.highEndAmount)*100)};
        window.fixture.installmentWrite = body.input;
      }
      return Response.json({canManage:true, forecast:{revision:forecastEntry?'saved':null, activeFiscalYear:true,
        period:{label:`FY${String(year).slice(-2)}`,startsOn:`${year-1}-07-01`,endsOn:`${year}-06-30`},
        editor:{opportunityId:'nxt:901',version:'fixture-version',title:'Fictional newly discovered opportunity',
          constituentName:'Fictional Blake',issue:'',entry:forecastEntry}}});
    }
    if (viewer || url !== '/api/reports/opportunity-pipeline/refresh' || options.method !== 'POST' || !['start','continue','full','query','pause'].includes(body?.action)) throw new Error('Unsupported fictional pipeline request');
    if (body.action === 'pause') { source = {...source, accepted:true, backgroundEnabled:false}; return Response.json(source); }
    await new Promise(resolve => setTimeout(resolve, 400));
    if (body.action === 'query') source = {status:'running',accepted:true,canResume:true,phase:'query',mode:'query',fetched:0,publishedAt:snapshot?.published_at};
    else if (body.action === 'start' || body.action === 'full') source = {status: 'running', accepted: true, canResume: true,
      mode: snapshot && body.action !== 'full' ? 'incremental' : 'full', fetched: 0, publishedAt: snapshot?.published_at};
    else if (nameChecks && nameStage === 1) {
      source = {...source, status:'complete', canResume:false, namesRemaining:0, namesUpdated:1};
      snapshot = {...snapshot, rows:snapshot.rows.map(row => row.blackbaud_opportunity_id === '901'
        ? {...row, constituent_name:'Fictional Fresh Donor Name'} : row)};
      nameStage = 2;
    } else {
      const checked = new Date().toISOString();
      const missingOpportunity = source.mode === 'query' && window.fixture.removedNxtOpportunity;
      source = {status: 'complete', accepted: true, canResume: false, mode: source.mode,
        fetched: source.mode === 'incremental' ? 0 : missingOpportunity ? 1 : 2, publishedAt: checked,
        ...(source.mode === 'query' ? {publicationScope:'query',queryConstituentCount:missingOpportunity?1:2,
          queryRecheckedCount:missingOpportunity?1:0,missingOpportunities:missingOpportunity?1:0,globalCheckedAt:snapshot?.published_at} : {})};
      snapshot = source.mode === 'incremental' ? {...snapshot, published_at: checked} : {published_at: checked, rows: [
        {...raw, id: 'nxt:900', title: 'Fictional updated opportunity', estimated_amount: 2000, nxt_checked_at: checked,
          fundraiser_ids: ['200'], available: {ask_amount:true,expected_date:true}},
        {...raw, id: 'nxt:901', title: 'Fictional newly discovered opportunity', blackbaud_opportunity_id: '901',
          blackbaud_constituent_id: '101', prospect_name: null, constituent_name: 'Fictional Blake', estimated_amount: 3000, nxt_checked_at: checked,
          fundraiser_ids: [], available: {ask_amount:true,expected_date:true},
          ...(missingOpportunity ? {not_seen:true,not_seen_checked_at:checked} : {}),
          ...(missingStatus ? {status_missing:true, opportunity_status:'Needs review', current_stage:'Status not recorded'} : {})},
      ]};
      if (nameChecks && nameStage === 0) {
        nameStage = 1;
        source = {...source, status:'running', phase:'names', canResume:true, opportunitiesPublished:true, namesRemaining:1, namesUpdated:0};
      }
    }
    return Response.json(source);
  };
  function Fixture() {
    const [report, setReport] = useState({...original, nxtSource:source, canRefreshNxt:!viewer,canManageForecast:forecastEditing});
    const reload = () => setReport({...mergePipelineNxtSnapshot(original, snapshot, users), nxtSource:source, canRefreshNxt:!viewer,canManageForecast:forecastEditing});
    return <main className={styles.page}><p>Fictional QA data. No NXT connection.</p><PipelineReport report={report} reload={reload} /></main>;
  }
  return <QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><Fixture /></MemoryRouter></QueryClientProvider>;
}
