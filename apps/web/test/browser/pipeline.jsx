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
  const year = new Date().getUTCFullYear() + (new Date().getUTCMonth() >= 6 ? 1 : 0);
  const users = [{id: 1, name: 'Fictional Fundraiser', blackbaud_constituent_id: '200'}];
  const raw = {id: '1', user_id: 1, title: 'Fictional saved opportunity', prospect_name: 'Fictional Avery',
    blackbaud_constituent_id: '100', blackbaud_opportunity_id: '900', estimated_amount: 1000,
    current_stage: 'Cultivation', opportunity_status: 'Active', expected_date: `${year}-04-01`, updated_at: '2020-01-01'};
  const original = buildPipelineReport([raw], users);
  let source = {status: 'idle', publishedAt: null}, snapshot = null;
  window.fixture = {requests: []};
  window.fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    window.fixture.requests.push({url, method: options.method || 'GET', body});
    if (url === '/api/reports/configurations') return Response.json({configurations: []});
    if (viewer || url !== '/api/reports/opportunity-pipeline/refresh' || options.method !== 'POST' || !['start','continue','full'].includes(body?.action)) throw new Error('Unsupported fictional pipeline request');
    await new Promise(resolve => setTimeout(resolve, 400));
    if (body.action === 'start' || body.action === 'full') source = {status: 'running', accepted: true, canResume: true,
      mode: snapshot && body.action !== 'full' ? 'incremental' : 'full', fetched: 0, publishedAt: snapshot?.published_at};
    else {
      const checked = new Date().toISOString();
      source = {status: 'complete', accepted: true, canResume: false, mode: source.mode,
        fetched: source.mode === 'incremental' ? 0 : 2, publishedAt: checked};
      snapshot = source.mode === 'incremental' ? {...snapshot, published_at: checked} : {published_at: checked, rows: [
        {...raw, id: 'nxt:900', title: 'Fictional updated opportunity', estimated_amount: 2000, nxt_checked_at: checked,
          fundraiser_ids: ['200'], available: {ask_amount:true,expected_date:true}},
        {...raw, id: 'nxt:901', title: 'Fictional newly discovered opportunity', blackbaud_opportunity_id: '901',
          blackbaud_constituent_id: '101', prospect_name: 'Fictional Blake', estimated_amount: 3000, nxt_checked_at: checked,
          fundraiser_ids: [], available: {ask_amount:true,expected_date:true},
          ...(missingStatus ? {status_missing:true, opportunity_status:'Needs review', current_stage:'Status not recorded'} : {})},
      ]};
    }
    return Response.json(source);
  };
  function Fixture() {
    const [report, setReport] = useState({...original, nxtSource:source, canRefreshNxt:!viewer});
    const reload = () => setReport({...mergePipelineNxtSnapshot(original, snapshot, users), nxtSource:source, canRefreshNxt:!viewer});
    return <main className={styles.page}><p>Fictional QA data. No NXT connection.</p><PipelineReport report={report} reload={reload} /></main>;
  }
  return <QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><Fixture /></MemoryRouter></QueryClientProvider>;
}
