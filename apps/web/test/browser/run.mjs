import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {writeFile, mkdir, mkdtemp, readFile, rm, realpath} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {once} from 'node:events';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import WebSocket from 'ws';
import {PDFDocument} from 'pdf-lib';
import {createServer} from 'vite';
import {sourceFingerprint} from '../../scripts/release-build.mjs';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
assert.equal(process.env.WORKFLOW_OFFLINE,'1','Run through npm run test:browser with sanitized credentials');
const root=fileURLToPath(new URL('../../',import.meta.url)), output=path.join(root,'.vitest/browser');
await mkdir(output,{recursive:true});
await writeFile(path.join(output,'report.json'),JSON.stringify({status:'running',startedAt:new Date().toISOString()}));
const fingerprint=sourceFingerprint(root);
const commit=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'});
assert.equal(commit.status,0,'Cannot identify tested commit');
const commitSha=commit.stdout.trim();
const results=[], external=[], exceptions=[];
let ws, server, chrome, profile;
try{
  await writeFile(path.join(output,'report.json'),JSON.stringify({status:'running',commitSha}));
  const executable=['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert(executable,'Chrome/Chromium is required; browser checks cannot be skipped');
  const dependencies=await realpath(path.join(root,'node_modules'));
  server=await createServer({root:path.join(root,'test/browser'),configFile:false,envDir:false,publicDir:false,
    cacheDir:path.join(root,'.vitest/browser/vite'),esbuild:{jsx:'automatic'},
    optimizeDeps:{include:['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
    resolve:{alias:{'@':path.join(root,'src'),react:path.join(dependencies,'react'),'react-dom':path.join(dependencies,'react-dom')}},
    server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[root,dependencies]}}});
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  profile=await mkdtemp(path.join(tmpdir(),'ju-browser-'));
  chrome=spawn(executable,['--headless=new','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,
    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--disable-background-networking',
    '--disable-sync','--disable-extensions','--disable-component-update','about:blank'],{stdio:['ignore','ignore','pipe']});
  let chromeError='';
  chrome.stderr.on('data',chunk=>{chromeError=(chromeError+chunk.toString()).slice(-6000);});
  chrome.on('error',error=>{chromeError=error.message;});
  let debugPort;
  // A busy hosted runner can take more than ten seconds to start Chrome.
  for(let i=0;i<600;i++){debugPort=await readFile(path.join(profile,'DevToolsActivePort'),'utf8').then(v=>v.split('\n')[0]).catch(()=>null);if(debugPort||chrome.exitCode!==null||chrome.signalCode!==null)break;await pause(100);}
  assert(debugPort,`Chrome did not start (exit ${chrome.exitCode}): ${chromeError}`);
  const debugOrigin='http://127.0.0.1:'+debugPort;
  let targets;
  for(let i=0;i<100;i++){targets=await fetch(debugOrigin+'/json/list').then(r=>r.json()).catch(()=>null);if(targets?.some(t=>t.type==='page'))break;await pause(100);}
  const target=targets?.find(t=>t.type==='page');assert(target,'Chrome did not start');
  ws=new WebSocket(target.webSocketDebuggerUrl);await once(ws,'open');
  let id=0,acceptDialogs=true;const pending=new Map();
  const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;const timer=setTimeout(()=>{pending.delete(key);reject(new Error('Browser command timed out: '+method));},15000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));});
  ws.on('message',raw=>{
    const m=JSON.parse(String(raw));
    if(m.method==='Page.javascriptDialogOpening')void call('Page.handleJavaScriptDialog',{accept:acceptDialogs});
    if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if(m.method==='Fetch.requestPaused'){
      const url=m.params.request.url;
      if(url.startsWith(origin+'/'))void call('Fetch.continueRequest',{requestId:m.params.requestId});
      else {external.push(new URL(url).origin);void call('Fetch.failRequest',{requestId:m.params.requestId,errorReason:'BlockedByClient'});}
    }
    const request=pending.get(m.id);if(!request)return;pending.delete(m.id);clearTimeout(request.timer);m.error?request.reject(new Error(m.error.message)):request.resolve(m.result);
  });
  const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(`${r.exceptionDetails.text}: ${r.exceptionDetails.exception?.description}`);return r.result.value;};
  const check=async(expression,message)=>assert(await evaluate(expression),message||expression);
  async function waitFor(expression){for(let i=0;i<120;i++){if(await evaluate(expression))return;await pause(100);}throw new Error(`Timeout: ${expression}`);}
  let first=`document.querySelector('article[aria-label="Fictional Avery"]')`;
  const button=(label,scope=first)=>`[...${scope}.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}||b.getAttribute('aria-label')===${JSON.stringify(label)})`;
  async function clickNode(expression){
    await evaluate(`(()=>{const el=${expression};if(!el||el.disabled)throw new Error('Unavailable click target');el.scrollIntoView({block:'center'});})()`);
    // Match browser automation actionability checks while lazy briefings settle.
    await pause(180);
    const point=await evaluate(`(()=>{const el=${expression};el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);if(hit!==el&&!el.contains(hit))throw new Error('Click target covered');return {x,y};})()`);
    await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});await pause(30);
  }
  const click=(label,scope=first)=>clickNode(button(label,scope));
  async function field(selector,value){await evaluate(`(()=>{const el=${first}.querySelector(${JSON.stringify(selector)});const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);await pause(30);}
  async function shot(name){const image=await call('Page.captureScreenshot',{format:'png'});await writeFile(path.join(output,`${name}.png`),Buffer.from(image.data,'base64'));}
  async function load(width,scenario='',preview=false){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<360?640:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    first=`document.querySelector('article[aria-label="Fictional Avery"]')`;
    await call('Page.navigate',{url:`${origin}/?scenario=${scenario}${preview?'&preview=1':''}`});
    await waitFor(`!!window.fixture && !!document.querySelector('select')`);
    if(scenario!=='empty')await waitFor(`!!${first}`);
    acceptDialogs=true;
  }
  const ops=()=>evaluate(`window.fixture.requests.filter(r=>r.body).map(r=>r.body.operation)`);
  async function prepare(followUp=false){
    await click('Record outreach');await waitFor(`!!${first}.querySelector('form')`);
    await check(`${button('Save to NXT')}.disabled`,'Submit must require confirmation');
    await clickNode(`${first}.querySelector('input[value="reached"]')`);
    if(followUp)await click('Tomorrow');else await field('form select','complete');
    await field('form textarea','Fictional test call; no live record changed.');
    await clickNode(`${first}.querySelector('form input[type="checkbox"]')`);
    await waitFor(`!${button('Save draft (not sent to NXT)')}.disabled`);
  }
  async function confirmation(){await waitFor(`!!${first}.querySelector('[aria-label="Saved assignment confirmation"]')`);await check(`document.activeElement.getAttribute('aria-label')==='Saved assignment confirmation'`,'Saved confirmation focus');}
  async function finish(name,width){
    await check(`document.documentElement.scrollWidth<=innerWidth`,'Horizontal overflow');
    results.push({scenario:name,width,status:'passed'});console.log(JSON.stringify(results.at(-1)));
  }
  await call('Page.enable');await call('Runtime.enable');await call('Network.enable');
  await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:output});
  await call('Fetch.enable',{patterns:[{urlPattern:'http*',requestStage:'Request'}]});
  for(const width of [1280,390,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?pipeline=1'});
    await waitFor(`!!${button('Refresh from NXT','document')}`);
    await check(`window.fixture.requests.every(r=>r.method==='GET')`,'Pipeline must not pull NXT on page load');
    await click('Refresh from NXT','document');
    await waitFor(`document.body.innerText.includes('Refresh complete: 2')`);
    await check(`document.body.innerText.includes('Fictional updated opportunity')&&document.body.innerText.includes('Fictional newly discovered opportunity')&&document.body.innerText.includes('$5,000.00')`,'Pipeline did not show changes and discoveries');
    await check(`JSON.stringify(window.fixture.requests.filter(r=>r.body).map(r=>r.body.action))==='["start","continue"]'`,'Unexpected pipeline refresh calls');
    await click('Show details for Fictional newly discovered opportunity','document');
    await check(`!${button('Mark funded','document')}&&!${button('Annual installment / FY goal','document')}`,'Discovered source rows must not enable unlinked writes');
    await shot(`pipeline-nxt-${width}`);await finish('pipeline NXT refresh and new discoveries',width);
    await click('Refresh from NXT','document');
    await waitFor(`document.body.innerText.includes('no new or changed opportunities found')`);
    await check(`document.body.innerText.includes('Fictional updated opportunity')&&document.body.innerText.includes('Fictional newly discovered opportunity')&&document.body.innerText.includes('$5,000.00')`,'Empty incremental check changed the saved pipeline');
    await finish('pipeline incremental check preserves unchanged opportunities',width);
    await clickNode(`[...document.querySelectorAll('summary')].find(el=>el.textContent==='More refresh options')`);
    await click('Check all opportunities','document');
    await waitFor(`document.body.innerText.includes('Refresh complete: 2')`);
    await check(`JSON.stringify(window.fixture.requests.filter(r=>r.body).map(r=>r.body.action).slice(-2))==='["full","continue"]'`,'Explicit full check did not use the full action');
    await finish('pipeline explicit full recheck',width);
    await call('Page.navigate',{url:origin+'/?pipeline=1'});
    await waitFor(`!!${button('Refresh from NXT','document')}`);
    await click('Refresh from NXT','document');await click('Pause after this batch','document');
    await waitFor(`!!${button('Resume NXT refresh','document')}`);
    await check(`!document.body.innerText.includes('Fictional newly discovered opportunity')`,'Partial source replaced saved report');
    await click('Resume NXT refresh','document');await waitFor(`document.body.innerText.includes('Refresh complete: 2')`);
    await finish('pipeline pause, preserve saved report, resume',width);
    await call('Page.navigate',{url:origin+'/?pipeline=1&pipelineViewer=1'});
    await waitFor(`document.body.innerText.includes('Fictional saved opportunity')`);
    await check(`!${button('Refresh from NXT','document')}&&window.fixture.requests.every(r=>r.method==='GET')`,'Read-only viewer may not start NXT refresh');
    await finish('pipeline viewer remains read-only',width);
    await call('Page.navigate',{url:origin+'/?pipeline=1&pipelineAdmin=1'});
    await waitFor(`!!${button('Refresh from NXT','document')}`); await click('Refresh from NXT','document');
    await waitFor(`document.body.innerText.includes('Refresh complete: 2')`);
    await click('Show details for Fictional newly discovered opportunity','document');
    await click('Edit opportunity','document'); first=`document.querySelector('dialog[open]')`;
    await waitFor(`!!${first}?.querySelector('input')`);
    await field('input','Fictional administrator update'); await click('Save to NXT and app');
    await waitFor(`!document.querySelector('dialog[open]')&&document.body.innerText.includes('Fictional administrator update')`);
    await click('Mark funded','document'); await waitFor(`!!document.querySelector('dialog[open]')?.querySelector('[aria-label="Choose a funding gift"]')`);
    await click('Choose a gift');
    await waitFor(`!!${button('2026-12-08 | $1,000.00 | One-time gift | Fictional fund | Gift 500')}`);
    await click('2026-12-08 | $1,000.00 | One-time gift | Fictional fund | Gift 500');
    await waitFor(`${first}.innerText.includes('Selected gift')`);
    await check(`${button('Mark funded in NXT and app')}.disabled`,'Funding requires explicit confirmation');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`); await click('Mark funded in NXT and app');
    await waitFor(`!document.querySelector('dialog[open]')`);
    await check(`window.fixture.nativeEdits.length===2&&window.fixture.nativeEdits[1].fundingGift.id==='500'&&window.fixture.nativeEdits[1].confirmFunding===true`,'Native edit/funding gift selection did not persist');
    await clickNode(`[...document.querySelectorAll('button')].find(el=>el.textContent.startsWith('Closed & archived'))`);
    await check(`document.body.innerText.includes('Fictional administrator update')`,'Funded opportunity is missing from closed view');
    await shot('pipeline-native-admin-'+width); await finish('pipeline native administrator edit and confirmed gift selection',width);
    await call('Page.navigate',{url:origin+'/?pipeline=1&pipelineBackground=1'});
    await waitFor(`!!${button('Pause background refresh','document')}`);
    await check(`document.body.innerText.includes('Refresh will continue in the background')&&window.fixture.requests.every(r=>!r.body)`,'Opening background status started a new scan');
    await click('Pause background refresh','document');
    await waitFor(`!${button('Pause background refresh','document')}`);
    await check(`JSON.stringify(window.fixture.requests.filter(r=>r.body).map(r=>r.body.action))==='["pause"]'&&document.body.innerText.includes('Fictional saved opportunity')`,'Pause changed saved data or started a scan');
    await click('Resume NXT refresh','document');await waitFor(`document.body.innerText.includes('Refresh complete: 2')`);
    await finish('pipeline reopened background work pauses durably and resumes',width);
    await call('Page.navigate',{url:origin+'/?pipeline=1&pipelineMissingStatus=1'});
    await waitFor(`!!${button('Refresh from NXT','document')}`);
    await click('Refresh from NXT','document');
    await waitFor(`document.body.innerText.includes('Refresh complete: 2')`);
    await check(`document.body.innerText.includes('Fictional updated opportunity')&&!document.body.innerText.includes('Fictional newly discovered opportunity')&&document.body.innerText.includes('$2,000.00')`,'Missing status must not count as active');
    await clickNode(`[...document.querySelectorAll('button')].find(el=>el.textContent.startsWith('Needs FY / review'))`);
    await check(`document.body.innerText.includes('Fictional newly discovered opportunity')&&document.body.innerText.includes('NXT has no status for this opportunity')&&document.body.innerText.includes('Status not recorded')`,'Missing status record must remain available for review');
    await click('Show details for Fictional newly discovered opportunity','document');
    await check(`!${button('Mark funded','document')}&&!${button('Edit opportunity','document')}`,'Review-needed discovery must not enable writes');
    await finish('pipeline missing status completes and remains reviewable',width);
    await call('Page.navigate',{url:origin+'/?pipeline=1&pipelineNameChecks=1'});
    await waitFor(`!!${button('Refresh from NXT','document')}`);
    await click('Refresh from NXT','document');
    await waitFor(`document.body.innerText.includes('Opportunity updates are ready')`);
    await click('Pause after this batch','document');
    await waitFor(`!!${button('Resume NXT refresh','document')}`);
    await check(`document.body.innerText.includes('Fictional newly discovered opportunity')&&document.body.innerText.includes('$5,000.00')`,'Validated opportunity updates were blocked by name enrichment');
    await check(`document.body.innerText.includes('resume when ready')`,'Name-only pause did not explain saved opportunity progress');
    await click('Resume NXT refresh','document');
    await waitFor(`document.body.innerText.includes('Refresh complete: 2')`);
    await check(`document.body.innerText.includes('Fictional Fresh Donor Name')&&document.body.innerText.includes('$5,000.00')`,'Name enrichment changed financial totals or failed to update the name');
    await finish('pipeline publishes opportunities before resumable name checks',width);
    await call('Page.navigate',{url:origin+'/?pipeline=1&pipelineForecast=1'});
    await waitFor(`!!${button('Refresh from NXT','document')}`);
    await click('Refresh from NXT','document');
    await waitFor(`document.body.innerText.includes('Refresh complete: 2')`);
    await click('Set FY Revenue amount for Fictional newly discovered opportunity','document');
    first=`document.querySelector('dialog[open]')`;
    await waitFor(`!!${first}?.querySelector('input[inputmode="decimal"]')`);
    await field('input[inputmode="decimal"]','2500');
    await field('fieldset label:nth-of-type(2) input', '0');
    await field('fieldset label:nth-of-type(3) input', '4000');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`);
    await field('textarea','Fictional unpaid FY amount');
    await check(`${button('Save app-only installment')}.disabled`,'Forecast inclusion needs explicit overlap confirmation');
    await clickNode(`${first}.querySelectorAll('input[type="checkbox"]')[1]`);
    await click('Save app-only installment');
    await waitFor(`!document.querySelector('dialog[open]')`);
    await check(`window.fixture.installmentWrite?.opportunityId==='nxt:901'&&window.fixture.installmentWrite?.amount==='2500'&&window.fixture.installmentWrite?.include===true`,'Source-only FY Revenue amount was not saved under the correct opportunity');
    await check(`window.fixture.installmentWrite?.conservativeAmount==='0'&&window.fixture.installmentWrite?.highEndAmount==='4000'`,'Alternative forecasts were not saved with the expected installment');
    await check(`document.body.innerText.includes('$5,000.00')&&!${button('Mark funded','document')}`,'App-only planning changed opportunity amounts or enabled NXT funding');
    await click('Set FY Revenue amount for Fictional newly discovered opportunity','document');
    await waitFor(`document.querySelector('dialog[open] input[inputmode="decimal"]')?.value==='2500.00'`);
    await check(`document.querySelector('dialog[open] fieldset label:nth-of-type(2) input').value==='0.00'&&document.querySelector('dialog[open] fieldset label:nth-of-type(3) input').value==='4000.00'`,'Saved scenario amounts did not reopen correctly');
    await click('Cancel','document');
    await finish('pipeline discovered opportunity app-only FY Revenue planning',width);
    await clickNode(`[...document.querySelectorAll('summary')].find(el=>el.textContent==='More refresh options')`);
    await click('Refresh query prospects','document');
    await waitFor(`document.body.innerText.includes("Preparing your query's prospect list")`);
    await check(`document.body.innerText.includes('$5,000.00')`,'Query preparation hid the saved report');
    await waitFor(`document.body.innerText.includes('2 opportunities checked for 2 query prospects')`);
    await check(`document.body.innerText.includes('Other saved opportunities were not rechecked')&&document.body.innerText.includes('Last pipeline-wide check:')`,'Targeted check misrepresented pipeline-wide freshness');
    await check(`JSON.stringify(window.fixture.requests.filter(r=>r.url.endsWith('/refresh')).map(r=>r.body.action).slice(-2))==='["query","continue"]'`,'Targeted action did not remain explicit');
    await click('Set FY Revenue amount for Fictional newly discovered opportunity','document');
    await waitFor(`document.querySelector('dialog[open] input[inputmode="decimal"]')?.value==='2500.00'`);
    await check(`document.querySelector('dialog[open] fieldset label:nth-of-type(3) input').value==='4000.00'`,'Targeted refresh changed app-only forecasts');
    await click('Cancel','document');
    await shot(`pipeline-query-${width}`);await finish('pipeline targeted query refresh preserves FY planning and broader freshness',width);
    await evaluate(`window.fixture.removedNxtOpportunity=true`);
    await clickNode(`[...document.querySelectorAll('summary')].find(el=>el.textContent==='More refresh options')`);
    await click('Refresh query prospects','document');
    await waitFor(`document.body.innerText.includes('1 opportunities checked for 1 query prospects and 1 person from the previous query')`);
    await check(`!document.body.innerText.includes('Fictional newly discovered opportunity')&&document.body.innerText.includes('$2,000.00')`,'Reconciled missing opportunity remained in active totals');
    await check(`document.body.innerText.includes('outside active totals')&&window.fixture.installmentWrite.amount==='2500'&&window.fixture.installmentWrite.highEndAmount==='4000'`,'Missing opportunity review lost saved forecast amounts');
    await clickNode(`[...document.querySelectorAll('button')].find(el=>el.textContent.startsWith('Needs FY / review'))`);
    await check(`document.body.innerText.includes('Fictional newly discovered opportunity')&&document.body.innerText.includes('Not returned by the latest NXT refresh')`,'Reconciled opportunity history was lost');
    await click('Show details for Fictional newly discovered opportunity','document');
    await check(`!${button('Mark funded','document')}&&!${button('Edit opportunity','document')}`,'Missing opportunity enabled NXT writes');
    await shot(`pipeline-absence-${width}`);await finish('pipeline missing query member leaves active totals and retains review history',width);
  }
  const revenueNav=key=>`document.querySelector('nav[aria-label="FY Revenue Goals views"] a[href="#revenue-${key}"]')`;
  for(const width of [1280,390,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&pledgePlan=1'});
    const unrestricted=`document.querySelector('[aria-labelledby="unrestricted-goal-heading"]')`;
    const salary=`document.querySelector('[aria-labelledby="salary-goal-heading"]')`;
    const metric=(scope,label)=>`[...${scope}.querySelectorAll('dt')].find(el=>el.textContent===${JSON.stringify(label)}).nextElementSibling.textContent`;
    await waitFor(`!!${unrestricted}&&${unrestricted}.innerText.includes('$1,260,000.00')`);
    await clickNode(revenueNav('manage')); await clickNode(`document.querySelector('#revenue-pledge-adjustments summary')`);
    await click('Plan pledge payment: Fictional Split Donor','document');
    first=`document.querySelector('form[aria-label="Pledge payment plan"]')`;
    await waitFor(`!!${first}`);
    await check(`${button('Save pledge plan')}.disabled`,'Plan assumed a campaign-support split');
    for(const [name,total,campaign] of [['Conservative','80000','10000'],['Expected','100000','40000'],['High-end','200000','20000']]) {
      await field(`input[aria-label="${name} amount counted"]`,total);
      await field(`input[aria-label="${name} campaign support"]`,campaign);
    }
    await field('input[maxlength="500"]','Reviewed fictional pledge plan');
    const preview=`${first}.querySelector('[data-revenue-preview="pledge"]')`;
    for(const [goal,values] of [['Unrestricted revenue',['$1,170,000.00','$1,250,000.00','$1,420,000.00']],['Campaign funding',['$690,000.00','$760,000.00','$740,000.00']]]) {
      const expected=JSON.stringify(values);
      await check(`JSON.stringify([...${preview}.querySelectorAll('[aria-label="${goal} goal preview"] strong')].map(el=>el.textContent))===${JSON.stringify(expected)}`,'Scenario preview does not reconcile: '+goal);
    }
    await check(`${button('Refresh all dashboard sources','document')}.disabled&&${button('Download PDF','document')}.disabled`,'Plan draft did not block refresh/export');
    await field('input[aria-label="High-end amount counted"]','200001');
    await check(`${button('Save pledge plan')}.disabled`,'Plan allowed more than unpaid balance');
    await field('input[aria-label="High-end amount counted"]','200000');
    await shot('revenue-pledge-plan-'+width);
    await click('Cancel plan'); await check(`window.fixture.requests.every(r=>r.method==='GET')`,'Cancel wrote a plan');
    await click('Plan pledge payment: Fictional Split Donor','document');
    for(const [name,total,campaign] of [['Conservative','80000','10000'],['Expected','100000','40000'],['High-end','200000','20000']]) {
      await field(`input[aria-label="${name} amount counted"]`,total); await field(`input[aria-label="${name} campaign support"]`,campaign);
    }
    await field('input[maxlength="500"]','Reviewed fictional pledge plan'); await click('Save pledge plan');
    await waitFor(`!document.querySelector('form[aria-label="Pledge payment plan"]')`);
    await clickNode(revenueNav('overview'));
    await check(`${metric(unrestricted,'Counted + pledged')}==='$970,000.00'&&${metric(salary,'Counted + pledged')}==='$540,000.00'`,'Expected did not update both headlines');
    await check(`${metric(unrestricted,'Projected year-end total')}==='$1,250,000.00'&&${metric(salary,'Projected year-end total')}==='$760,000.00'`,'Saved plan does not match preview');
    await clickNode(revenueNav('manage')); await click('Plan pledge payment: Fictional Split Donor','document');
    await check(`${first}.querySelector('input[aria-label="Expected campaign support"]').value==='40000.00'`,'Saved split missing on reopen');
    await click('Preview previous settings'); await field('input[maxlength="500"]','Restore earlier settings'); await click('Restore previous settings');
    await waitFor(`!document.querySelector('form[aria-label="Pledge payment plan"]')`);
    await clickNode(revenueNav('overview'));
    await check(`${metric(unrestricted,'Projected year-end total')}==='$1,260,000.00'`,'Restoring settings failed');
    await check(`window.fixture.requests.filter(r=>r.method==='POST').length===2&&window.fixture.requests.filter(r=>r.method==='POST').every(r=>r.url==='/api/reports/fy-revenue-goals/budget-pledges')`,'Plan caused unexpected writes or NXT refresh');
    await finish('pledge-plan-three-scenario-preview-save-reset-and-cancel',width);
  }
  for (const width of [320,390,1440]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await evaluate(`if(window.fixture)window.fixture.leavingDocument=true`);
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&fundingSources=1'});
    const sources=`document.querySelector('[aria-label="Unrestricted revenue goal projected funding sources"]')`;
    await waitFor(`window.fixture&&!window.fixture.leavingDocument&&${sources}?.innerText.includes('$1,230,000.00')`);
    await check(`${sources}.checkVisibility()&&!${sources}.closest('details')`,'Projected sources must be visible without another click');
    await check(`${sources}.innerText.includes('Other Current-Year Revenue')&&${sources}.innerText.includes('$100,000.00')&&${sources}.innerText.includes('$200,000.00')`,'Current-year manual revenue was not separated');
    await check(`!${sources}.innerText.includes('Expected operating savings')`,'Zero categories must be hidden');
    await check(`(()=>{const cells=[...${sources}.querySelectorAll('tbody td')];return cells.reduce((sum,cell)=>sum+Math.round(Number(cell.textContent.replace(/[^0-9.-]/g,''))*100),0)===123000000})()`,'Visible sources do not reconcile');
    await evaluate(`${sources}.scrollIntoView({block:'start'})`); await shot('revenue-funding-sources-'+width);
    await clickNode(`${sources}.querySelector('a[href="#manual-cash-heading"]')`);
    await waitFor(`${revenueNav('funding')}.getAttribute('aria-current')==='page'`);
    await clickNode(revenueNav('manage')); await click('Edit Fictional received contribution','document');
    first=`document.querySelector('form[aria-label="Manual contribution"]')`;
    await field('select','prior_year'); await field('input[maxlength="500"]','Fictional classification correction');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`); await click('Save contribution');
    await waitFor(`document.querySelector('#manual-cash-heading').closest('section').innerText.includes('Saved. The goal')`);
    await clickNode(revenueNav('overview'));
    await check(`${sources}.innerText.includes('$1,230,000.00')&&${sources}.innerText.includes('$300,000.00')&&!${sources}.innerText.includes('Other Current-Year Revenue')`,'Classification changed the total or left a zero category');
    await check(`window.fixture.requests.filter(r=>r.method==='POST').every(r=>r.url==='/api/reports/fy-revenue-goals/manual-cash')`,'Classification triggered another write or NXT refresh');
    await finish('revenue-visible-source-breakdown-classification-and-zero-categories',width);
  }
  for (const width of [320,390,1440]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    // A repeated URL can still expose the previous document while navigation starts.
    await evaluate(`if(window.fixture)window.fixture.leavingDocument=true`);
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&contingency=1'});
    await waitFor(`window.fixture&&!window.fixture.leavingDocument&&document.querySelector('[aria-label="Funding scenarios"]')?.innerText.includes('$1,230,000.00')`);
    await waitFor(`[...document.querySelectorAll('[aria-labelledby="unrestricted-goal-heading"] dt')].find(el=>el.textContent==='Projected year-end total')?.nextElementSibling.textContent==='$1,230,000.00'`);
    const baseline = await evaluate(`document.querySelector('[aria-label="Fiscal year goals"]').textContent`);
    const fallback=`document.querySelector('[aria-label="Contingency funding comparison"]')`;
    await check(`!${fallback}.querySelector('input').checked&&!${fallback}.querySelector('table')`,'Contingency must be off by default');
    await clickNode(revenueNav('manage')); await click('Add contingency funding','document');
    first=`document.querySelector('form[aria-label="Contingency funding entry"]')`;
    await field('input[maxlength="150"]','Fictional backup reserve'); await field('select','unrestricted');
    await field('input[inputmode="decimal"]','1000'); await field('textarea','Finance approval required'); await field('input[maxlength="500"]','Fictional planning review');
    await check(`${button('Save contingency funding')}.disabled`,'Save must require confirmation');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`);
    await waitFor(`${first}.querySelector('input[type="checkbox"]').checked`);
    await check(`${first}.querySelector('[aria-label="Contingency before-save comparison"]').innerText.includes('$1,000.00')`,'Fallback preview missing');
    await check(`document.documentElement.scrollWidth<=innerWidth`,'Contingency form overflows mobile viewport');
    await shot('revenue-contingency-entry-'+width);
    await clickNode(revenueNav('overview'));
    await check(`${button('Download PDF','document')}.disabled&&${button('Reload saved totals','document')}.disabled`,'Open contingency draft must protect exports and reloads');
    await clickNode(revenueNav('manage')); await check(`${first}.querySelector('input[maxlength="150"]').value==='Fictional backup reserve'`,'Navigation lost contingency draft');
    await click('Save contingency funding'); await waitFor(`document.querySelector('#contingency-funding').innerText.includes('Contingency funding saved')`);
    await clickNode(revenueNav('overview')); await clickNode(`${fallback}.querySelector('input')`);
    await check(`${fallback}.innerText.includes('$1,231,000.00')`,'Fallback total failed to add exactly once');
    assert.equal(await evaluate(`document.querySelector('[aria-label="Fiscal year goals"]').textContent`),baseline,'Contingency changed main goal totals');
    await evaluate(`${fallback}.scrollIntoView({block:'start'})`); await shot('revenue-contingency-comparison-'+width);
    await clickNode(`${fallback}.querySelector('a[href="#contingency-funding"]')`);
    await waitFor(`document.activeElement.id==='contingency-funding'`); await check(`${revenueNav('funding')}.getAttribute('aria-current')==='page'`,'Contingency detail link opened the wrong view');
    await clickNode(revenueNav('manage')); await click('Archive contingency: Fictional backup reserve','document');
    await field('input[maxlength="500"]','No longer needed'); await click('Archive contingency funding');
    await waitFor(`document.querySelector('#contingency-funding').innerText.includes('No contingency funding entered yet')`);
    await clickNode(revenueNav('overview')); await check(`${fallback}.innerText.includes('$1,230,000.00')&&!${fallback}.innerText.includes('$1,231,000.00')`,'Archived contingency remained included');
    await check(`window.fixture.requests.filter(r=>r.method==='POST').every(r=>r.url==='/api/reports/fy-revenue-goals/contingency')`,'Contingency caused another write or NXT refresh');
    await finish('revenue-contingency-opt-in-save-archive-and-draft-safety',width);
  }
  await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&contingency=1&revenueViewer=1#contingency-funding'});
  await waitFor(`document.querySelector('#contingency-funding')?.checkVisibility()`);
  await check(`!${button('Add contingency funding','document')}`,'Viewer received contingency editing controls');
  await clickNode(revenueNav('overview')); await clickNode(`document.querySelector('[aria-label="Contingency funding comparison"] input')`);
  await check(`window.fixture.requests.every(r=>r.method==='GET')`,'Viewer comparison wrote data');
  await finish('revenue-contingency-read-only-viewer',1440);
  for (const width of [1280,390,320]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1'});
    first=`document.querySelector('[aria-label="Funding scenarios"]')`;
    await waitFor(`${first}?.innerText.includes('$1,230,000.00')`);
    const statement=`${first}.querySelector('article[aria-label="Unrestricted revenue goal statement"]')`;
    const amount=key=>`${statement}.querySelector('[data-statement-row="${key}"] td').textContent`;
    const reads=await evaluate('window.fixture.requests.length');
    await check(`${amount('counted-subtotal')}==='$810,000.00'&&${amount('covered')}==='$910,000.00'&&${amount('projected-subtotal')}==='$320,000.00'`,'Statement subtotals do not reconcile');
    await evaluate(`${first}.scrollIntoView({block:'start'})`); await shot('funding-statement-'+width);
    await field('select','conservative'); await check(`${amount('total')}==='$1,100,000.00'`,'Conservative statement is incorrect');
    await field('select','highEnd'); await check(`${amount('total')}==='$1,280,000.00'`,'High-end statement is incorrect');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`);
    await clickNode(`${statement}.querySelector('a[href="#manual-cash-heading"]')`);
    await waitFor(`!document.querySelector('#manual-cash-heading').closest('[hidden]')`);
    await clickNode(revenueNav('overview'));
    await check(`${first}.querySelector('select').value==='highEnd'&&${first}.querySelector('input[type="checkbox"]').checked`,'Statement options lost during source navigation');
    await field('select','expected');
    await evaluate(`${statement}.querySelector('[data-statement-row="total"]').scrollIntoView({block:'center'})`); await shot('funding-statement-totals-'+width);
    await check(`window.fixture.requests.length===${reads}&&window.fixture.requests.every(r=>r.method==='GET')`,'Statement viewing made a request or write');
    await finish('funding-statement-scenarios-subtotals-and-source-navigation',width);
  }
  for (const width of [1280,390,320]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&percentages=1'});
    await waitFor(`document.body.innerText.includes('$1,230,000.00')`);
    await clickNode(revenueNav('manage'));
    first=`document.querySelector('#comparison-percentages-heading')`;
    await click('Edit projection percentages');
    const changes={taxConservativePercent:'50',taxHighEndPercent:'120',cashConservativePercent:'60',cashHighEndPercent:'150'};
    for (const [fieldName,value] of Object.entries(changes)) await field(`input[name="${fieldName}"]`,value);
    await field('textarea','Fictional forecast review');
    const preview=`${first}.querySelector('[data-revenue-preview="percentages"]')`;
    await check(`${preview}.textContent.includes('$1,030,000.00')&&${preview}.textContent.includes('$1,450,000.00')&&${preview}.textContent.includes('$830,000.00')`,'Percentage preview does not reconcile both goals');
    await check(`window.fixture.requests.every(r=>r.method==='GET')`,'Preview performed a write');
    await evaluate(`${first}.scrollIntoView({block:'start'})`); await shot('percentage-editor-'+width);
    await evaluate(`${preview}.scrollIntoView({block:'start'})`); await shot('percentage-preview-'+width);
    await clickNode(revenueNav('overview'));
    await check(`${button('Download PDF','document')}.disabled&&${button('Download Excel','document')}.disabled`,'Open percentage edit did not block exports');
    await clickNode(revenueNav('manage'));
    await check(`${first}.querySelector('input[name="taxConservativePercent"]').value==='50'`,'Percentage draft lost during navigation');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`); await click('Save projection percentages');
    await waitFor(`${first}.textContent.includes('Projection percentages saved')`);
    await clickNode(revenueNav('overview'));
    await check(`document.querySelector('[aria-label="Funding scenarios"]').innerText.includes('$1,450,000.00')`,'Saved scenarios differ from preview');
    await clickNode(revenueNav('overview'));
    await check(`document.querySelector('[aria-labelledby="unrestricted-goal-heading"]').innerText.includes('$1,230,000.00')`,'Percentage save changed Expected');
    await check(`document.querySelector('[aria-label="FY26-based estimates"]').innerText.includes('150% of Expected')`,'Historical source display did not update');
    await clickNode(revenueNav('manage')); await click('Edit projection percentages'); await click('Use default percentages');
    await check(`${first}.querySelector('input[name="taxConservativePercent"]').value==='80'&&!${first}.querySelector('input[type="checkbox"]').checked`,'Default restoration was not draft-only');
    await click('Cancel');
    await check(`${first}.textContent.includes('Conservative 50%')`,'Cancel saved defaults');
    await click('Edit projection percentages'); await click('Use default percentages'); await field('textarea','Restore fictional defaults');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`); await click('Save projection percentages');
    await waitFor(`${first}.textContent.includes('Projection percentages saved')&&!${first}.querySelector('form')`);
    await clickNode(revenueNav('overview'));
    await check(`document.querySelector('[aria-label="Funding scenarios"]').innerText.includes('$1,100,000.00')`,'Default save did not restore original totals');
    await check(`window.fixture.requests.filter(r=>r.method==='POST').length===2&&window.fixture.requests.filter(r=>r.method==='POST').every(r=>r.url.endsWith('/comparison-percentages'))`,'Unexpected write or source refresh');
    await finish('projection-percentages-preview-save-cancel-restore-defaults',width);
  }
  for (const width of [1280,390,320]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&overlap=1'});
    await waitFor(`document.querySelector('[aria-label="Campaign funding obligation coverage"]')&&document.body.innerText.includes('$1,230,000.00')`);
    await check(`document.querySelector('[aria-label="Campaign funding obligation coverage"]').textContent.includes('operating-budget support')`,'Salary exposure missing');
    await evaluate(`document.querySelector('[aria-label="Campaign funding obligation coverage"]').scrollIntoView({block:'start'})`); await shot('salary-obligation-'+width);
    await clickNode(revenueNav('manage'));
    first=`document.querySelector('#forecast-overlap-heading')`;
    await click('Add reviewed overlap');
    await field('select:nth-of-type(1)','901');
    await field('label:nth-child(2) select',JSON.stringify(['2025-12-08','other']));
    await field('input[inputmode="decimal"]','40000');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`);
    await check(`${button('Save reviewed overlap')}.disabled&&${first}.innerText.includes('Add a reason for this change to enable saving.')`,'Missing overlap reason must be explained beside Save');
    await field('textarea','Reviewed fictional gift');
    await check(`!${first}.querySelector('input[type="checkbox"]').checked&&${first}.innerText.includes('Check the confirmation box after your final edit')`,'Editing must explain the cleared confirmation');
    const preview=`${first}.querySelector('[data-revenue-preview="overlap"]')`;
    await check(`${preview}.textContent.includes('$1,190,000.00')`,'Overlap preview does not reconcile');
    await clickNode(revenueNav('overview'));
    await check(`${button('Download PDF','document')}.disabled`,'Export is not blocked during an overlap edit');
    await clickNode(revenueNav('manage'));
    await check(`${first}.querySelector('input[inputmode="decimal"]').value==='40000'`,'Overlap draft lost during navigation');
    await evaluate(`${preview}.scrollIntoView({block:'start'})`); await shot('overlap-preview-'+width);
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`); await click('Save reviewed overlap');
    await waitFor(`${first}.textContent.includes('Reviewed overlap saved')`);
    await clickNode(revenueNav('overview'));
    await check(`document.querySelector('[aria-labelledby="unrestricted-goal-heading"]').innerText.includes('$1,190,000.00')`,'Saved overview differs from preview');
    await check(`document.querySelector('[aria-label="FY26-based estimates"]').innerText.includes('$260,000.00')`,'Comparison did not show net estimate');
    await clickNode(revenueNav('manage')); await click('Remove overlap'); await field('textarea','No longer overlaps');
    await clickNode(`${first}.querySelector('input[type="checkbox"]')`); await click('Confirm removal');
    await waitFor(`${first}.textContent.includes('Overlap removed')`);
    await clickNode(revenueNav('overview'));
    await check(`document.querySelector('[aria-labelledby="unrestricted-goal-heading"]').innerText.includes('$1,230,000.00')`,'Removal did not restore baseline');
    await check(`window.fixture.requests.filter(r=>r.method==='POST').length===2&&window.fixture.requests.filter(r=>r.method==='POST').every(r=>r.url.endsWith('/forecast-overlaps'))`,'Unexpected write or refresh');
    await finish('salary-obligation-and-reviewed-overlap-preview-save-remove',width);
  }
  for(const width of [1280,390,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&insights=1'});
    await waitFor(`document.querySelector('[aria-labelledby="revenue-changes-heading"]')&&!document.querySelector('[aria-labelledby="revenue-changes-heading"]').textContent.includes('Checking saved')`);
    const changes=`document.querySelector('[aria-labelledby="revenue-changes-heading"]')`, outlook=`document.querySelector('[aria-labelledby="revenue-monthly-heading"]')`;
    const reads=await evaluate('window.fixture.requests.length');
    await check(`!${changes}.open&&!${outlook}.open`,'Optional insights start expanded');
    await clickNode(`document.querySelector('#revenue-changes-heading')`);
    await check(`${changes}.innerText.includes('+$20,000.00')&&${changes}.innerText.includes('No saved comparison yet')`,'Source changes missing or zero substituted for no baseline');
    await evaluate(`${changes}.scrollIntoView({block:'start'})`);await shot('revenue-changes-'+width);
    await clickNode(`document.querySelector('#revenue-monthly-heading')`);
    await waitFor(`${outlook}.innerText.includes('January 2027')`);
    await check(`${outlook}.innerText.includes('Date not set')&&!${outlook}.innerText.includes('Partial outlook')`,'Dated and undated outlook not complete');
    await check(`${outlook}.innerText.includes('$500,000.00')&&${outlook}.innerText.includes('Expected savings (not cash)')`,'Monthly totals or cash/savings distinction wrong');
    await evaluate(`${outlook}.scrollIntoView({block:'start'})`);await shot('revenue-monthly-'+width);
    await check(`document.documentElement.scrollWidth<=innerWidth+1`,'Monthly outlook overflows mobile');
    await clickNode(`${outlook}.querySelector('a[href="#manual-cash-heading"]')`);
    await waitFor(`${revenueNav('funding')}.getAttribute('aria-current')==='page'`);
    await clickNode(revenueNav('overview'));
    await check(`${outlook}.open`,'Opening monthly source details lost expanded state');
    await evaluate(`window.fixture.setTime('2026-12-08T05:00:00Z')`);
    await waitFor(`!${outlook}.innerText.includes('December 2026')`);
    await check(`window.fixture.requests.length===${reads}`,'Insights or day rollover fetched data');
    await finish('revenue-source-changes-and-monthly-outlook',width);
  }
  for(const width of [1280,390,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&attention=1'});
    const attention=`document.querySelector('[aria-labelledby="revenue-attention-heading"]')`;
    await waitFor(`${attention}?.innerText.includes('6 items to review')`);
    const reads=await evaluate('window.fixture.requests.length');
    await check(`${attention}.querySelectorAll('li').length===5`,'Attention list not compact');
    await evaluate(`${attention}.scrollIntoView({block:'start'})`);await shot('revenue-attention-'+width);
    await click('Show all 6 items',attention);
    await check(`${attention}.querySelectorAll('li').length===6`,'Attention items unavailable');
    await clickNode(`${attention}.querySelector('a[href="#projection-overlap-review"]')`);
    await waitFor(`document.activeElement?.id==='projection-overlap-review'`);
    await check(`document.activeElement.closest('details').open`,'Overlap review stayed hidden');
    await clickNode(revenueNav('overview'));
    await clickNode(`${attention}.querySelector('a[href="#revenue-review-opportunity-901"]')`);
    await waitFor(`document.activeElement?.id==='revenue-review-opportunity-901'`);
    await check(`${revenueNav('manage')}.getAttribute('aria-current')==='page'`,'Review did not open management');
    await clickNode(revenueNav('overview'));
    await clickNode(`${attention}.querySelector('a[href="#revenue-pledge-adjustments"]')`);
    await waitFor(`document.querySelector('#revenue-pledge-adjustments').open`);
    await clickNode(revenueNav('overview'));
    await clickNode(`${attention}.querySelector('a[href="#revenue-review-cash-expected"]')`);
    await waitFor(`document.activeElement?.id==='revenue-review-cash-expected'`);
    await click('Edit Fictional counted contribution','document');
    first=`document.querySelector('form[aria-label="Manual contribution"]')`;
    await field('input[maxlength="150"]','Fictional unsaved attention draft');
    await clickNode(revenueNav('overview'));
    await clickNode(`${attention}.querySelector('a[href="#revenue-review-saving-salary"]')`);
    await waitFor(`document.activeElement?.id==='revenue-review-saving-salary'`);
    await check(`${first}.querySelector('input[maxlength="150"]').value==='Fictional unsaved attention draft'`,'Review navigation lost draft');
    await check(`window.fixture.requests.length===${reads} && window.fixture.requests.every(r=>r.method==='GET')`,'Review navigation made extra requests');
    await check(`document.documentElement.scrollWidth<=innerWidth+1`,'Attention review overflows mobile viewport');
    await finish('revenue-attention-review-navigation-and-drafts',width);
  }
  await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&attention=1&revenueViewer=1'});
  const viewerAttention=`document.querySelector('[aria-labelledby="revenue-attention-heading"]')`;
  await waitFor(`${viewerAttention}?.innerText.includes('6 items to review')`);
  await clickNode(`${viewerAttention}.querySelector('a[href="#revenue-review-cash-expected"]')`);
  await waitFor(`document.activeElement?.id==='revenue-review-cash-expected'`);
  await check(`!${revenueNav('manage')}&&${revenueNav('funding')}.getAttribute('aria-current')==='page'`,'Viewer gained management access');
  await check(`![...document.querySelectorAll('button')].some(b=>b.getAttribute('aria-label')==='Edit Fictional counted contribution')`,'Viewer has edit control');
  await check(`document.querySelector('#comparison-percentages-heading').textContent.includes('Conservative 80%')&&!${button('Edit projection percentages','document')}`,'Viewer cannot inspect percentages or gained editing');
  await finish('revenue-attention-read-only-review',320);
  for(const width of [1280,390,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1'});
    const unrestricted=`document.querySelector('[aria-labelledby="unrestricted-goal-heading"]')`;
    const salary=`document.querySelector('[aria-labelledby="salary-goal-heading"]')`;
    const comparison=`document.querySelector('[aria-label="FY26-based estimates"]')`;
    await waitFor(`!!${comparison} && ${unrestricted}.innerText.includes('$1,230,000.00')`);
    const pdfPath=path.join(output,'JU-FY27-Revenue-Goals-2026-12-07.pdf');
    await rm(pdfPath,{force:true});
    await waitFor(`!!${button('Download PDF','document')}&&!${button('Download PDF','document')}.disabled`);
    const exportReads=await evaluate('window.fixture.requests.length');
    await click('Download PDF','document');
    await waitFor(`document.querySelector('[aria-label="Export revenue report"]').innerText.includes('Check your browser downloads')`);
    let downloaded;
    for(let attempt=0;attempt<100;attempt++){
      downloaded=await readFile(pdfPath).catch(()=>null);
      if(downloaded?.subarray(0,5).toString()==='%PDF-'&&downloaded.subarray(-30).toString().includes('%%EOF'))break;
      await pause(100);
    }
    assert(downloaded?.subarray(0,5).toString()==='%PDF-','Revenue export did not download a real PDF');
    const revenuePdf=await PDFDocument.load(downloaded);
    assert(revenuePdf.getPageCount()>=4&&revenuePdf.getPageCount()<=8,'Unexpected revenue PDF layout');
    await check(`window.fixture.requests.length===${exportReads}`,'PDF export made a data request');
    await shot('revenue-pdf-export-'+width);
    await finish('revenue-pdf-download-without-refresh-or-writes',width);
    const workbookPath=path.join(output,'JU-FY27-Revenue-Goals-fixture.xlsx');
    await rm(workbookPath,{force:true});
    await click('Download Excel','document');
    await waitFor(`document.querySelector('[aria-label="Export revenue Excel workbook"]').innerText.includes('Excel prepared')`);
    let workbookBytes;
    for(let attempt=0;attempt<100;attempt++){workbookBytes=await readFile(workbookPath).catch(()=>null);if(workbookBytes?.length>=4)break;await pause(100);}
    assert(workbookBytes?.subarray(0,2).toString()==='PK','Excel download handoff failed');
    await clickNode(revenueNav('manage'));
    const goalSettings=`document.querySelector('[aria-label="Annual goal settings"]')`;
    await clickNode(button('Edit annual goals',goalSettings));
    await check(`${button('Save annual goals',goalSettings)}.disabled`,'Goal changes require confirmation');
    await clickNode(revenueNav('overview'));
    await check(`${button('Download Excel','document')}.disabled&&${button('Download PDF','document')}.disabled`,'Hidden goal draft did not block exports');
    await clickNode(revenueNav('manage'));
    await clickNode(button('Cancel',goalSettings));
    await clickNode(button('Edit','document.querySelector("#manual-cash-heading").closest("section")'));
    await check(`Array.from(document.querySelectorAll('label')).some(el=>el.innerText.includes('Conservative amount (optional)'))`,'Manual scenarios are missing');
    await clickNode(button('Cancel','document.querySelector("#manual-cash-heading").closest("section")'));
    await clickNode(revenueNav('overview'));
    await check(`window.fixture.requests.every(r=>r.method==='GET')`,'Editing or canceling made writes');
    await check(`document.documentElement.scrollWidth<=innerWidth`,'Scenario layout overflows the page');
    await finish('revenue-excel-handoff-goal-draft-and-manual-scenarios',width);
    const scenarios=`document.querySelector('[aria-label="Funding scenarios"]')`;
    await check(`${scenarios}.innerText.includes('$1,100,000.00')&&${scenarios}.innerText.includes('$1,230,000.00')&&${scenarios}.innerText.includes('$1,280,000.00')`,'Year-end scenarios must apply the historical 80% and opportunity amounts without double counting');
    await check(`${unrestricted}.innerText.includes('$810,000.00')&&${salary}.innerText.includes('$500,000.00')&&${salary}.innerText.includes('$850,000.00')`,'Historical estimates changed received totals or campaign funding allocation');
    await check(`${comparison}.innerText.includes('Dec 8, 2025 through Jun 30, 2026')&&${comparison}.innerText.includes('$100,000.00')&&${comparison}.innerText.includes('$300,000.00')`,'Comparison dates or amounts incorrect');
    const review=`document.querySelector('[aria-label="Unrestricted projection review"]')`;
    const salaryReview=`document.querySelector('[aria-label="Campaign funding projection review"]')`;
    const overlap=`${review}.querySelector('[aria-label="Review possible overlap"]')`;
    const reviewReads=await evaluate('window.fixture.requests.length');
    await clickNode(`${unrestricted}.querySelector('summary')`);
    await clickNode(`${salary}.querySelector('summary')`);
    await check(`${review}.innerText.includes('Starting total: $810,000.00')&&${review}.innerText.includes('Projected total: $1,230,000.00')&&${salaryReview}.innerText.includes('Projected total: $850,000.00')`,'Projection review changed goal totals');
    for(const heading of ['1. Already counted','2. Specific expected funding','3. Prior-year estimates']){
      await check(`${review}.innerText.includes(${JSON.stringify(heading)})&&${salaryReview}.innerText.includes(${JSON.stringify(heading)})`,'Missing projection group');
    }
    await check(`${overlap}.innerText.includes('Only saved, reviewed overlaps are deducted')&&!${overlap}.querySelector('button,input')`,'Overlap review implies an automatic adjustment or verification');
    await check(`document.documentElement.scrollWidth<=innerWidth`,'Expanded projection review overflows');
    await evaluate(`${review}.scrollIntoView({block:'start'})`);await shot('revenue-projection-review-'+width);
    await evaluate(`${overlap}.scrollIntoView({block:'center'})`);await shot('revenue-overlap-review-'+width);
    for(const target of ['manual-cash-heading','opportunity-installments-heading']){
      await clickNode(`${overlap}.querySelector('a[href="#${target}"]')`);
      await waitFor(`document.activeElement.id==='${target}'`);
      await check(`${revenueNav('funding')}.getAttribute('aria-current')==='page'`,'Review link opened management instead of readable details');
      await clickNode(revenueNav('overview'));
      await check(`${unrestricted}.querySelector('details').open`,'Review navigation collapsed breakdown');
    }
    await check(`window.fixture.requests.length===${reviewReads}`,'Projection review caused extra requests');
    await clickNode(`${comparison}.querySelector('a[href="#same-period-heading"]')`);
    await waitFor(`${revenueNav('funding')}.getAttribute('aria-current')==='page'`);
    const source=`document.querySelector('[aria-label="Gift tax comparison source"]')`;
    await clickNode(button('Edit comparison source',source));
    await check(`${source}.querySelector('select').value==='System Record ID'`,'Saved comparison mapping missing');
    await clickNode(`${source}.querySelector('input[type="checkbox"]')`);
    await clickNode(revenueNav('overview'));
    await check(`${button('Refresh all dashboard sources','document')}.disabled`,'Hidden comparison draft does not block refresh-all');
    await clickNode(revenueNav('funding'));
    await check(`!${source}.querySelector('input[type="checkbox"]').checked`,'Comparison draft was reset on navigation');
    await clickNode(button('Cancel source changes',source));
    await check(`window.fixture.requests.every(r=>r.method==='GET')`,'Opening comparison fetched live data or wrote changes');
    await shot('revenue-same-period-'+width);
    await clickNode(revenueNav('overview'));
    const readsBeforeRollover = await evaluate(`window.fixture.requests.length`);
    await evaluate(`window.fixture.setTime('2026-12-08T04:59:59Z')`);
    await check(`${comparison}.innerText.includes('Dec 8, 2025 through Jun 30, 2026')&&${unrestricted}.innerText.includes('$1,230,000.00')`,'Comparison advanced before Eastern midnight');
    await evaluate(`window.fixture.setTime('2026-12-08T05:00:00Z')`);
    await waitFor(`${comparison}.innerText.includes('Dec 9, 2025 through Jun 30, 2026')&&${unrestricted}.innerText.includes('$960,000.00')`);
    await check(`${review}.innerText.includes('Dec 9, 2025 through Jun 30, 2026')&&${review}.innerText.includes('Projected total: $960,000.00')&&${salaryReview}.innerText.includes('Projected total: $720,000.00')`,'Expanded review did not follow the daily rollover');
    await check(`${unrestricted}.innerText.includes('$810,000.00')&&${salary}.innerText.includes('$500,000.00')&&${salary}.innerText.includes('$720,000.00')`,'Daily rollover changed counted funding or used the prior projection');
    await check(`window.fixture.requests.length===${readsBeforeRollover}`,'Daily rollover made additional requests');
    await shot('revenue-same-period-next-day-'+width);
    await finish('revenue-same-period-projections-drafts-and-midnight',width);
  }
  for(const width of [1280,390,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&pledgeAllocation=1'});
    const unrestricted=`document.querySelector('[aria-labelledby="unrestricted-goal-heading"]')`;
    const salary=`document.querySelector('[aria-labelledby="salary-goal-heading"]')`;
    const metric=(scope,label)=>`[...${scope}.querySelectorAll('dt')].find(el=>el.textContent===${JSON.stringify(label)}).nextElementSibling.textContent`;
    await waitFor(`!!${unrestricted}&&${unrestricted}.innerText.includes('$990,000.00')`);
    await check(`${unrestricted}.querySelector('[role="progressbar"]').getAttribute('aria-valuetext').includes('Expected Operating Savings: $30,000.00')`,'Expected operating savings missing from the bar');
    await check(`${salary}.querySelector('[role="progressbar"]').getAttribute('aria-valuetext').includes('$20,000.00 expected salary savings')`,'Expected salary savings missing from the bar');
    await clickNode(revenueNav('manage'));
    await clickNode(`document.querySelector('#revenue-pledge-adjustments summary')`);
    await click('Split between goals: Fictional Split Donor','document');
    first=`document.querySelector('form[aria-label="Pledge goal allocation"]')`;
    await waitFor(`!!${first}`);
    await field('input[inputmode="decimal"]','40000'); await field('input[maxlength="500"]','Approved fictional split');
    await check(`${first}.querySelector('output').textContent==='$160,000.00'`,'Salary/revenue remainder does not reconcile');
    const preview=`${first}.querySelector('[data-revenue-preview="pledge"]')`;
    await check(`${preview}.querySelector('[aria-label="Unrestricted revenue goal preview"] [data-preview-metric="coveredCents"] strong').textContent==='$1,070,000.00'&&${preview}.querySelector('[aria-label="Campaign funding goal preview"] [data-preview-metric="coveredCents"] strong').textContent==='$540,000.00'`,'Pledge preview does not match both proposed goals');
    await check(`${metric(unrestricted,'Counted + pledged')}==='$910,000.00'&&window.fixture.requests.every(r=>r.method==='GET')`,'Unsaved preview changed the report or made a write');
    await check(`${button('Refresh all dashboard sources','document')}.disabled&&${button('Download PDF','document')}.disabled`,'Allocation draft did not block refresh/export');
    await shot('revenue-pledge-split-form-'+width);
    await click('Save goal split');
    await waitFor(`!document.querySelector('form[aria-label="Pledge goal allocation"]')`);
    await clickNode(revenueNav('overview'));
    await waitFor(`${metric(unrestricted,'Counted + pledged')}==='$1,070,000.00'`);
    await check(`${metric(salary,'Counted + pledged')}==='$540,000.00'&&${metric(unrestricted,'Projected year-end total')}==='$1,150,000.00'`,'Saved split did not update both goals without double counting');
    await check(`${unrestricted}.querySelector('[role="progressbar"]').getAttribute('aria-valuetext').includes('$1,100,000.00')&&${salary}.querySelector('[role="progressbar"]').getAttribute('aria-valuetext').includes('$20,000.00 expected salary savings')`,'Savings bar totals did not follow the saved split');
    await check(`window.fixture.requests.filter(r=>r.method==='POST').length===1`,'Unexpected write or refresh in allocation workflow');
    await evaluate(`document.querySelector('[aria-label="Fiscal year goals"]').scrollIntoView({block:'start'})`);
    await shot('revenue-pledge-split-savings-'+width);
    await finish('revenue-pledge-split-and-expected-savings',width);
  }
  for(const width of [1280,390,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1'});
    await waitFor(`!!${button('Refresh all dashboard sources','document')}&&!${button('Refresh all dashboard sources','document')}.disabled`);
    const readCount=await evaluate('window.fixture.requests.length');
    await clickNode(revenueNav('manage')); await click('Edit annual goals','document');
    first=`document.querySelector('[aria-label="Annual goal settings"] form')`;
    await evaluate(`(()=>{const el=[...${first}.querySelectorAll('input[inputmode="decimal"]')][1];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'300000');el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    const preview=`document.querySelector('form [data-revenue-preview]')`;
    await waitFor(`${preview}.querySelector('[aria-label="Campaign funding goal preview"] [data-preview-metric="targetCents"] strong').textContent==='$300,000.00'`);
    await evaluate(`${preview}.scrollIntoView({block:'start'})`);await shot('revenue-change-preview-'+width);
    await click('Cancel');
    await click('Add savings','document');first=`document.querySelector('form[aria-label="Savings entry"]')`;
    await field('select','operating');await field('input[inputmode="decimal"]','10000');
    await evaluate(`(()=>{const el=[...${first}.querySelectorAll('select')][1];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,'expected');el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await waitFor(`${preview}.textContent.includes('Increase of $10,000.00')`);
    await check(`${preview}.querySelector('[aria-label="Unrestricted revenue goal preview"] [data-preview-metric="coveredCents"]').textContent.includes('No change')`,'Expected savings changed counted/pledged headline');
    await click('Cancel');
    await click('Edit Fictional counted contribution','document');first=`document.querySelector('form[aria-label="Manual contribution"]')`;
    await field('input[inputmode="decimal"]','250000');
    await waitFor(`${preview}.textContent.includes('Increase of $50,000.00')`);
    await field('input[inputmode="decimal"]','-1');
    await check(`!${preview}.querySelector('article')&&${preview}.textContent.includes('Enter an amount')`,'Invalid draft still shows numeric comparison');
    await click('Cancel');
    await check(`window.fixture.requests.length===${readCount}&&window.fixture.requests.every(r=>r.method==='GET')`,'Typing or cancelling a preview made a request');
    await finish('revenue-before-save-preview-and-cancel',width);
  }
  for(const width of [1280,390,320]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:width<500?844:1250,deviceScaleFactor:1,mobile:width<500});
    await call('Page.navigate',{url:origin+'/?revenue=1'});
    const unrestricted=`document.querySelector('[aria-labelledby="unrestricted-goal-heading"]')`;
    const salary=`document.querySelector('[aria-labelledby="salary-goal-heading"]')`;
    const overview=`document.querySelector('[aria-label="Fiscal year goals"]')`;
    await waitFor(`!!${unrestricted} && ${unrestricted}.innerText.includes('$960,000.00')`);
    await check(`${unrestricted}.innerText.includes('$810,000.00')&&${salary}.innerText.includes('$500,000.00')&&${salary}.innerText.includes('$720,000.00')`,'Revenue headline/projection allocations changed');
    await check(`${unrestricted}.querySelector('dl dd').textContent==='$6,500,000.00'`,'Annual goal changed unexpectedly');
    await check(`[...${unrestricted}.querySelectorAll('dt')].find(el=>el.textContent==='Counted + pledged').nextElementSibling.textContent==='$910,000.00'&&[...${salary}.querySelectorAll('dt')].find(el=>el.textContent==='Counted + pledged').nextElementSibling.textContent==='$700,000.00'`,'Headline does not include allocated pledges');
    await check(`${overview}.compareDocumentPosition(document.querySelector('[aria-label="Refresh dashboard sources"]')) & Node.DOCUMENT_POSITION_FOLLOWING`,'Goals are below maintenance controls');
    await check(`${overview}.querySelectorAll('details[open]').length===0`,'Goal breakdowns start expanded');
    const sources=`${unrestricted}.querySelector('[aria-label="Goal progress sources"]')`;
    await check(`JSON.stringify([...${sources}.querySelectorAll('dt')].map(el=>el.textContent))===JSON.stringify(['This-Year Cash Received','Prior-Year Funds','Operating Savings','Pledged','Remaining'])`,'Source legend is incomplete or still uses receipt status');
    await check(`JSON.stringify([...${sources}.querySelectorAll('dd > span')].map(el=>el.textContent))===JSON.stringify(['$500,000.00','$300,000.00','$10,000.00','$100,000.00','$5,590,000.00'])`,'Pledged or prior-year amounts were counted incorrectly');
    await check(`${unrestricted}.querySelector('[role="progressbar"]').getAttribute('aria-valuetext').includes('Prior-Year Funds: $300,000.00')`,'Accessible progress description differs from the legend');
    await check(`(()=>{const amounts=[...${overview}.querySelectorAll('dd')].filter(el=>el.checkVisibility());return amounts.every(el=>{const node=el.firstChild;if(node?.nodeType!==Node.TEXT_NODE&&!el.querySelector('span'))return true;const range=document.createRange();range.selectNodeContents(node.nodeType===Node.TEXT_NODE?node:el.querySelector('span'));return range.getClientRects().length===1;});})()`,'A goal amount wraps across lines');
    await check(`(()=>{const a=${unrestricted}.getBoundingClientRect(),b=${salary}.getBoundingClientRect();return ${width>900?'Math.abs(a.top-b.top)<1&&b.left>=a.right':'b.top>=a.bottom&&Math.abs(a.left-b.left)<1'}})()`,'Goal cards are not correctly arranged');
    for(const label of ['Counted + pledged','Remaining after pledges','Projected year-end total']){
      await check(`${unrestricted}.innerText.includes(${JSON.stringify(label)})&&${salary}.innerText.includes(${JSON.stringify(label)})`,'Inconsistent goal labels');
    }
    await evaluate(`${overview}.scrollIntoView({block:'start'})`);
    await check(`(()=>{const nav=${revenueNav('overview')}.closest('nav').getBoundingClientRect();return nav.top>=0&&nav.bottom<innerHeight;})()`,'View navigation is not visible while scrolling');
    await shot('revenue-overview-'+width);
    const summary=`${unrestricted}.querySelector('summary')`;
    await evaluate(`${summary}.focus()`);
    await check(`document.activeElement===${summary}`,'Breakdown summary cannot receive keyboard focus');
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',unmodifiedText:'\r',windowsVirtualKeyCode:13});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await waitFor(`${unrestricted}.querySelector('details').open`);
    await check(`${unrestricted}.innerText.includes('Fictional counted contribution')&&${unrestricted}.innerText.includes('Opportunity forecasts')`,'Goal details missing');
    await finish('revenue-goal-overview-and-labels',width);
    await clickNode(summary);
    await clickNode(`${salary}.querySelector('summary')`);
    await check(`${salary}.innerText.includes('Gift re-investment allocated to campaign funding')`,'Campaign funding allocation details inaccessible');
    await check(`document.documentElement.scrollWidth<=innerWidth`,'Expanded salary details overflow');
    await waitFor(`!${button('Refresh all dashboard sources','document')}.disabled`);
    const initialReads=await evaluate('window.fixture.requests.length');
    await clickNode(`${salary}.querySelector('a[href="#manual-savings"]')`);
    await waitFor(`${revenueNav('funding')}.getAttribute('aria-current')==='page'`);
    await waitFor(`document.activeElement.id==='manual-savings'`);
    await check(`!${overview}.checkVisibility()`,'Overview was not hidden');
    await check(`![...document.querySelectorAll('button')].some(b=>b.textContent==='Add contribution'&&b.checkVisibility())`,'Funding Details exposes entry edits');
    await shot('revenue-funding-'+width);
    await evaluate(`${revenueNav('manage')}.focus()`);
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',unmodifiedText:'\r',windowsVirtualKeyCode:13});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await waitFor(`${revenueNav('manage')}.getAttribute('aria-current')==='page'`);
    await shot('revenue-manage-'+width);
    const manual=`document.querySelector('[aria-labelledby="manual-cash-heading"]')`;
    await check(`${manual}.querySelector('h2').textContent==='Finance-Approved Funding'`,'Manual group name incorrect');
    await click('Add contribution',manual);
    await check(`!!${manual}.querySelector('form select option[value="received"]')&&!!${manual}.querySelector('form select option[value="expected"]')`,'Receipt status controls removed');
    await check(`${button('Refresh all dashboard sources','document')}.disabled`,'Manual edit does not block source refresh');
    await evaluate(`(()=>{const input=${manual}.querySelector('form input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Fictional draft kept');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await clickNode(revenueNav('overview'));
    await check(`${unrestricted}.innerText.includes('$810,000.00')`,'Draft changed counted total');
    await clickNode(`[...document.querySelectorAll('a[href="#revenue-manage"]:not(nav a)')].find(link=>link.checkVisibility())`);
    await check(`${manual}.querySelector('form input').value==='Fictional draft kept'`,'Navigation lost manual draft');
    await evaluate('history.back()');
    await waitFor(`${revenueNav('overview')}.getAttribute('aria-current')==='page'`);
    await evaluate('history.forward()');
    await waitFor(`${revenueNav('manage')}.getAttribute('aria-current')==='page'`);
    await check(`${manual}.querySelector('form input').value==='Fictional draft kept'`,'Back/forward lost manual draft');
    await click('Cancel',manual);
    await check(`!${manual}.querySelector('form')`,'Cannot cancel manual entry');
    await check(`document.documentElement.scrollWidth<=innerWidth`,'Manual section overflows mobile viewport');
    await check(`window.fixture.requests.every(r=>r.method==='GET')`,'Overview interaction caused write or refresh');
    await check(`window.fixture.requests.length===${initialReads}`,'View changes caused extra saved reads');
    await clickNode(revenueNav('overview'));
    await check(`${salary}.querySelector('details').open`,'View changes collapsed goal details');
    await finish('revenue-navigation-drafts-and-history',width);
    await clickNode(revenueNav('manage'));
    await click('Add contribution',manual);
    await evaluate(`(()=>{const input=${manual}.querySelector('form input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Keep my unfinished note');input.dispatchEvent(new Event('input',{bubbles:true}));window.fixture.updateSavedGoals();window.dispatchEvent(new Event('focus'));})()`);
    await check(`${manual}.querySelector('form input').value==='Keep my unfinished note'&&window.fixture.requests.length===${initialReads}`,'Saved reload discarded a draft or read while editing');
    await click('Cancel',manual);
    await waitFor(`document.body.innerText.includes('Saved totals are up to date.')`);
    await clickNode(revenueNav('overview'));
    const metric=(scope,label)=>`[...${scope}.querySelectorAll('dt')].find(el=>el.textContent===${JSON.stringify(label)}).nextElementSibling.textContent`;
    await check(`${metric(unrestricted,'Annual goal')}==='$7,000,000.00'&&${metric(unrestricted,'Counted + pledged')}==='$1,130,000.00'&&${metric(unrestricted,'Remaining after pledges')}==='$5,870,000.00'`,'Saved target/manual changes did not update the overview');
    await check(`${metric(salary,'Annual goal')}==='$600,000.00'&&${metric(salary,'Counted + pledged')}==='$580,000.00'&&${metric(unrestricted,'Projected year-end total')}==='$1,230,000.00'`,'Campaign funding allocation or pipeline forecast remained stale after reload');
    await check(`window.fixture.requests.length===${initialReads+4}&&window.fixture.requests.every(r=>r.method==='GET')`,'Saved changes triggered live refreshes or duplicate reads');
    await shot('revenue-saved-updates-'+width);
    await finish('revenue-saved-sync-and-draft-protection',width);
  }
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await call('Page.navigate',{url:origin+'/?revenue=1#manual-savings'});
  await waitFor(`document.querySelector('#manual-savings')?.checkVisibility()`);
  await waitFor(`document.activeElement.id==='manual-savings'`);
  await check(`${revenueNav('funding')}.getAttribute('aria-current')==='page'`,'Saved section link opened wrong view');
  await finish('revenue-direct-section-link',390);
  await call('Page.navigate',{url:origin+'/?revenue=1&samePeriod=1&revenueViewer=1#revenue-manage'});
  await waitFor(`document.querySelector('#manual-savings')?.checkVisibility()`);
  await check(`!${revenueNav('manage')}`,'Shared viewer sees Manage Entries');
  await check(`${revenueNav('funding')}.getAttribute('aria-current')==='page'`,'Viewer management link not redirected to readable details');
  await check(`![...document.querySelectorAll('button')].some(b=>b.checkVisibility()&&/^(Add |Edit |Archive|Restore|Manage |Refresh )/.test(b.textContent.trim()))`,'Shared viewer has management controls');
  await check(`document.querySelector('[aria-labelledby="manual-cash-heading"]').innerText.includes('Fictional counted contribution')`,'Shared viewer lost readable manual entries');
  await clickNode(revenueNav('overview'));
  await clickNode(`document.querySelector('[aria-labelledby="unrestricted-goal-heading"] summary')`);
  const viewerOverlap=`document.querySelector('[aria-label="Review possible overlap"]')`;
  await check(`${viewerOverlap}.checkVisibility()`,'Read-only viewer cannot inspect overlap review');
  await clickNode(`${viewerOverlap}.querySelector('a[href="#manual-cash-heading"]')`);
  await waitFor(`document.activeElement.id==='manual-cash-heading'`);
  await check(`![...document.querySelectorAll('button')].some(b=>b.checkVisibility()&&/^(Add |Edit |Archive|Restore|Manage |Refresh )/.test(b.textContent.trim()))&&window.fixture.requests.every(r=>r.method==='GET')`,'Read-only review exposed writes or refreshes');
  await finish('revenue-shared-viewer-navigation',390);
  for(const width of [1280,390]){
    for(const preview of [false,true]){
      await load(width,'contact_types',preview);
      const contacts=`${first}.querySelector('[aria-label="Saved contact details"]')`;
      await waitFor(`!!${contacts}`);
      for(const text of ['Home phone','Business phone','Primary email','Business email','904-555-0102','work@example.test'])
        await check(`${contacts}.innerText.includes(${JSON.stringify(text)})`,`Missing typed contact: ${text}`);
      await check(`${contacts}.querySelectorAll('a[href^="tel:"]').length===${preview?0:3}`,'Wrong dialing controls for contact types');
      await check(`!${contacts}.querySelector('a[href^="mailto:"]')`,'Contact display must not send email');
      await evaluate(`${contacts}.scrollIntoView({block:'center'})`);
      await check(`document.documentElement.scrollWidth<=innerWidth`,'Typed contact rows overflow');
      assert.deepEqual(await ops(),[],'Reading contact types triggered a write or lookup');
    }
    await finish('labeled-phone-and-email-types-with-readonly-preview',width);
    await load(width);await evaluate(`${first}.querySelector('[aria-label="Donor briefing"]').scrollIntoView({block:'center'})`);
    await waitFor(`${first}.innerText.includes('Recorded lifetime giving')`);
    for(const text of ['Fictional Business','$1,000,000.00','Lunch to discuss scholarship plans','3 active pledges','Confirm January scholarship payments.'])await check(`${first}.innerText.includes(${JSON.stringify(text)})`,`Missing detail ${text}`);
    await check(`!document.body.innerText.includes('Open call details')`,'Old work screen still required');
    await check(`!!${first}.querySelector('a[href="tel:5550100"]')`,'Clickable phone missing');
    assert.deepEqual(await ops(),[]);
    await shot(`cards-${width}`);
    await prepare();
    await check(`document.querySelector('input[type="search"]').disabled && [...document.querySelectorAll('select')].some(s=>s.disabled)`,'Filtering should be locked during draft');
    await check(`${button('Record outreach',`document.querySelector('article[aria-label="Fictional Blake"]')`)}.disabled`,'Other card must not replace draft');
    acceptDialogs=false;await click('Cancel');await check(`${first}.querySelector('textarea').value.includes('Fictional test call')`,'Canceled discard lost notes');
    acceptDialogs=true;await click('Cancel');await check(`document.activeElement.textContent==='Record outreach'`,'Cancel focus');
    assert.deepEqual(await ops(),[]);
    await finish('briefing-contacts-draft-cancel',width);

    for(const preview of [false,true]){
      await load(width,'history',preview);
      const history=`${first}.querySelector('[aria-label="Recent outreach"]')`;
      await check(`${history}.querySelectorAll('li').length===3`,'Recent history must show at most three activities');
      await check(`${history}.querySelector('li').innerText.includes('Dec 2, 2026 / Left voicemail')`,'Backdated entry sorted before actual latest interaction');
      for(const text of ['4 saved activities in this project','Next follow-up: Dec 3, 2026','Due today','Draft saved - not sent to NXT','Already in NXT','An earlier NXT save still needs checking'])await check(`${history}.innerText.includes(${JSON.stringify(text)})`,`Missing history context: ${text}`);
      await check(`!document.querySelector('article[aria-label="Fictional Blake"] [aria-label="Recent outreach"]')`,'Mixed different people\'s histories');
      await evaluate(`${history}.scrollIntoView({block:'center'})`);await shot(`history-${preview?'preview-':''}${width}`);
      await click('View notes & full history');
      await check(`${first}.querySelector('[data-outreach-history]').open&&document.activeElement===${first}.querySelector('[data-outreach-history] summary')`,'History jump did not expand/focus this person\'s notes');
      await check(`${first}.querySelector('[data-outreach-history]').innerText.includes('Fictional voicemail about year-end plans.')`,'Saved notes missing');
      assert.deepEqual(await ops(),[],'Reading history performed a lookup or write');
    }
    await finish('visible-outreach-history-and-readonly-preview',width);

    await load(width);await prepare(true);await click('Save draft (not sent to NXT)');await confirmation();
    assert.deepEqual(await ops(),['record']);
    await check(`window.fixture.state.tasks[0].stage==='follow_up'&&window.fixture.state.tasks[0].dueDate==='2026-12-04'&&window.fixture.state.tasks[0].events[0].state==='draft'`,'Local follow-up not saved');
    await click('Go to next person');await check(`document.activeElement.textContent==='Fictional Blake'`,'Next-person focus');
    await finish('local-follow-up-next-person',width);

    for(const outcome of ['no_answer','voicemail']){
      await load(width);await click('Record outreach');
      await clickNode(`${first}.querySelector('input[value="${outcome}"]')`);
      const note=outcome==='no_answer'?'Called; no answer.':'Called; left voicemail.';
      await check(`${first}.querySelector('form textarea').value===${JSON.stringify(note)}`,'Retry note not filled');
      await check(`${first}.querySelector('form select').value==='follow_up'&&!${first}.querySelector('form select').checkVisibility()`,'Retry completion options not tucked away');
      await check(`${first}.innerText.includes('This person will stay on your follow-up list')`,'Retry status unclear');
      await check(`${button('Save draft (not sent to NXT)')}.disabled`,'Retry saved without date and confirmation');
      assert.deepEqual(await ops(),[]);
      await click('Tomorrow');
      await check(`${button('Save draft (not sent to NXT)')}.disabled`,'Retry saved without confirmation');
      await clickNode(`${first}.querySelector('form input[type="checkbox"]')`);
      await shot(`quick-retry-${outcome}-${width}`);
      await click(outcome==='no_answer'?'Save draft (not sent to NXT)':'Save to NXT');await confirmation();
      assert.deepEqual(await ops(),outcome==='no_answer'?['record']:['record','submit']);
      await check(`window.fixture.state.tasks[0].stage==='follow_up'&&window.fixture.state.tasks[0].dueDate==='2026-12-04'&&window.fixture.state.tasks[0].events.length===1`,'Missed call did not stay open or recorded twice');
      await check(`window.fixture.state.tasks[0].events[0].result.outcome===${JSON.stringify(outcome)}&&window.fixture.state.tasks[0].events[0].result.notes===${JSON.stringify(note)}`,'Saved retry differs from reviewed outcome');
      await check(`${first}.innerText.includes('Due 2026-12-04')&&${first}.innerText.includes('Follow-up needed')`,'Saved card does not show the next follow-up');
      await check(`${first}.querySelector('[aria-label="Recent outreach"]').innerText.includes(${JSON.stringify(outcome==='no_answer'?'No answer':'Left voicemail')})`,'New attempt missing from visible history');
      await click('Go to next person');await check(`document.activeElement.textContent==='Fictional Blake'`,'Retry next-person focus');
      await finish('quick-retry-'+outcome,width);
    }

    await load(width);await prepare();
    await evaluate(`(()=>{const b=${button('Save to NXT')};b.click();b.click();})()`);await confirmation();
    assert.deepEqual(await ops(),['record','submit']);
    await check(`window.fixture.state.tasks[0].events.length===1&&window.fixture.state.tasks[0].events[0].state==='confirmed'`,'Duplicate submission');
    await check(`document.querySelectorAll('article').length===2 && !${first}.querySelector('form')`,'Save left assignment card');
    await finish('confirmed-submit-double-click',width);

    await load(width);await click('No action needed');await waitFor(`!!${first}.querySelector('form')`);
    await check(`${button('Save no action needed (app only)')}.disabled`,'Reason must be required');
    await clickNode(`[...${first}.querySelectorAll('label')].find(l=>l.textContent.trim()==='Other').querySelector('input')`);
    await check(`${button('Save no action needed (app only)')}.disabled`,'Other must require explanation');
    await field('form textarea','Handled by a fictional project team.');await click('Save no action needed (app only)');await confirmation();
    assert.deepEqual(await ops(),['closeWithoutAction']);
    await check(`window.fixture.state.tasks[0].events.length===0 && window.fixture.state.tasks[0].noActionNeeded.reason.includes('fictional project team')`,'Disposition created an action');
    await click('Reopen assignment');await waitFor(`!window.fixture.state.tasks[0].noActionNeeded&&!!${button('Record outreach')}`);
    assert.deepEqual(await ops(),['closeWithoutAction','reopen']);
    await finish('no-action-reason-reopen-app-only',width);

    await load(width);await click('Already recorded in NXT');await click('Show my recent NXT actions');
    await waitFor(`${first}.querySelectorAll('[aria-label="Recent completed actions"] li').length===3`);
    await check(`!${first}.innerText.includes('system record ID')`,'Manual ID option');
    await click('Review action: Fictional recorded call 1');await waitFor(`!!${first}.querySelector('[aria-label="Verified action details"]')`);
    await check(`${button('Link existing action')}.disabled`,'Link requires explicit confirmation');
    await field('form select','reached');await clickNode(`${first}.querySelector('form input[type="checkbox"]')`);
    await click('Link existing action');await confirmation();
    assert.deepEqual(await ops(),['recentActions','checkExisting','linkExisting']);
    await check(`window.fixture.state.tasks[0].events[0].result.source==='nxt_existing'`,'Existing action not linked');
    await finish('last-three-review-link-existing',width);

    await load(width,'uncertain');await prepare();await click('Save to NXT');await confirmation();
    await check(`${first}.querySelector('[aria-label="NXT save status"]').innerText.includes('Saved to NXT')`,'Verified save not clearly shown');
    assert.deepEqual(await ops(),['record','submit','verify']);
    await finish('uncertain-submit-verify-without-duplicate',width);

    await load(width,'confirmation_failure');await prepare();await click('Save to NXT');await waitFor(`!!document.querySelector('[role="alert"]')`);
    await check(`!${first}.innerText.includes('system record ID')&&!document.body.innerText.includes('durable receipt')`,'Technical recovery message exposed');
    await click('Check saved work','document');await waitFor(`!document.querySelector('[role="alert"]')`);
    await check(`${button('Continue')}.disabled`,'Unconfirmed save offered continue');
    await check(`${first}.querySelector('[aria-label="NXT save status"]').innerText.includes('NXT save not yet confirmed')`,'Uncertain save claimed success');
    assert.deepEqual(await ops(),['record','submit','verify']);
    await evaluate(`${first}.scrollIntoView({block:'start'})`);await shot(`outreach-unconfirmed-${width}`);
    await finish('plain-language-unconfirmed-save-no-repeat',width);

    await load(width,'lost_response');await prepare();await click('Save to NXT');await confirmation();
    await check(`${first}.querySelector('[aria-label="Saved assignment confirmation"]').innerText.includes('Saved to NXT')`,'Lost response did not recover saved success');
    assert.deepEqual(await ops(),['record','submit']);
    await finish('lost-response-recovers-without-new-action',width);

    await load(width);await prepare();await click('Save to NXT');await confirmation();
    await click('Reload saved outreach','document');await waitFor(`!document.querySelector('[aria-busy="true"]')`);
    await check(`${first}.querySelector('[aria-label="NXT save status"]').innerText.includes('Saved to NXT')`,'Reload lost NXT confirmation');
    await check(`${first}.innerText.includes('Person 1 of 2')&&document.querySelector('article[aria-label="Fictional Blake"]').innerText.includes('Person 2 of 2')`,'Card numbering unclear');
    assert.deepEqual(await ops(),['record','submit']);
    await evaluate(`${first}.scrollIntoView({block:'start'})`);await shot(`outreach-confirmed-${width}`);
    await finish('numbered-cards-persist-confirmed-nxt-status',width);

    await load(width,'save_failure');await prepare();await click('Save draft (not sent to NXT)');await waitFor(`!!document.querySelector('[role="alert"]')`);
    await check(`${first}.querySelector('textarea').value.includes('Fictional test call')`,'Failure discarded notes');
    await check(`!${first}.querySelector('[aria-label="Saved assignment confirmation"]')`,'False save confirmation');
    assert.deepEqual(await ops(),['record']);await finish('rejected-save-keeps-draft',width);

    await load(width,'missing_receipt');await prepare();await click('Save draft (not sent to NXT)');await waitFor(`!!${first}.querySelector('[aria-label="Saved outcome verification"]')`);
    await click('Check saved work');await waitFor(`!document.querySelector('[role="alert"]')`);
    await check(`${button('Continue')}.disabled`,'Missing receipt accepted');
    assert.deepEqual(await ops(),['record']);await finish('missing-receipt-no-replacement',width);

    await load(width);await prepare();await evaluate(`window.fixture.state.tasks[0].removed={reason:'Fictional concurrent removal'}`);
    await click('Reload saved outreach','document');await waitFor(`${first}.innerText.includes('This assignment or its saved status changed')`);
    await check(`${first}.querySelector('textarea').value.includes('Fictional test call')&&${button('Save draft (not sent to NXT)')}.disabled`,'Removed assignment writable or draft lost');
    assert.deepEqual(await ops(),[]);await finish('concurrent-removal-stops-save',width);

    await load(width,'',true);await click('Record outreach');await waitFor(`!!${first}.querySelector('form')`);
    await check(`[...${first}.querySelectorAll('form input,form select,form textarea')].every(el=>el.disabled||el.closest('fieldset')?.disabled)`,'Writable manager preview');
    await check(`!document.querySelector('a[href^="tel:"]')`,'Manager preview can call');
    await click('Close activity preview');await click('Already recorded in NXT');
    await check(`${first}.innerText.includes('Recent actions are not loaded in this preview')`,'Preview lookup misleading');
    await check(`!${button('Show my recent NXT actions')}`,'Preview lookup enabled');
    await click('Close activity preview');await click('No action needed');
    await check(`${button('Save no action needed (app only)')}.disabled`,'Preview can close assignment');
    assert.deepEqual(await ops(),[]);
    await evaluate(`window.fixture.denied=true`);await click('Reload saved outreach','document');await waitFor(`!!document.querySelector('[role="alert"]')`);
    await check(`getComputedStyle(${first}.parentElement).display==='none'`,'Lost preview access leaves donor cards visible');
    await finish('manager-preview-and-access-revocation',width);

    await load(width,'briefing_failure');await waitFor(`${first}.innerText.includes('Fictional query action')`);
    await click('Record outreach');await check(`!!${first}.querySelector('form')`,'Saved briefing failure blocks outreach');
    assert.deepEqual(await ops(),[]);await finish('briefing-failure-query-fallback',width);

    await call('Page.navigate',{url:origin+'/?practice=1'});
    first=`document.querySelector('article[aria-label="Practice Avery"]')`;
    await waitFor(`!!${first}`);
    await evaluate(`${first}.querySelector('[aria-label="Donor briefing"]').scrollIntoView({block:'center'})`);
    await waitFor(`${first}.innerText.includes('Example lifetime giving')`);
    await shot('practice-'+width);
    await check(`!document.querySelector('a[href^="tel:"],a[href*="blackbaud"]')`,'Practice has live call/profile link');
    await click('Record outreach');
    await clickNode(`${first}.querySelector('input[value="reached"]')`);
    await field('form select','complete');await field('form textarea','Fictional practice call');
    await clickNode(`${first}.querySelector('form input[type="checkbox"]')`);
    await click('Save practice action');await confirmation();
    await check(`${first}.innerText.includes('No real NXT action is created in practice.')`,'Practice save misleading');
    assert.deepEqual(await evaluate('window.fixture.requests'),[],'Practice used live client transport');
    await click('Restart practice','document');
    await waitFor(`!!${button('Record outreach')} && !${first}.querySelector('[aria-label="Saved assignment confirmation"]')`);
    await click('Already recorded in NXT');await click('Show example actions');
    await waitFor(`${first}.querySelectorAll('[aria-label="Recent completed actions"] li').length===3`);
    await click('Review action: Example conversation 1');await waitFor(`!!${first}.querySelector('[aria-label="Verified action details"]')`);
    await field('form select','reached');await clickNode(`${first}.querySelector('form input[type="checkbox"]')`);
    await click('Link example action');await confirmation();
    assert.deepEqual(await evaluate('window.fixture.requests'),[]);
    await finish('practice-submit-link-reset-zero-network',width);
    await click('Restart practice','document');
    await waitFor(`!!${button('No action needed')}`);
    await click('No action needed');
    await check(`${button('Save practice decision')}.disabled`,'Practice reason optional');
    await clickNode(`[...${first}.querySelectorAll('label')].find(l=>l.textContent.trim()==='Other').querySelector('input')`);
    await field('form textarea','Fictional reason');await click('Save practice decision');await confirmation();
    assert.deepEqual(await evaluate('window.fixture.requests'),[]);
    await check(`!document.querySelector('article').innerText.includes('1 recorded outcome(s)')`,'Practice decision created action');
    await finish('practice-no-action-zero-network',width);
    for(const outcome of ['no_answer','voicemail']){
      await click('Restart practice','document');await waitFor(`!!${button('Record outreach')}`);
      await click('Record outreach');await clickNode(`${first}.querySelector('input[value="${outcome}"]')`);
      await check(`${first}.querySelector('form textarea').value.includes(${JSON.stringify(outcome==='no_answer'?'no answer':'left voicemail')})`,'Practice retry note missing');
      await click('Tomorrow');await clickNode(`${first}.querySelector('form input[type="checkbox"]')`);
      const retryDate=await evaluate(`${button('Tomorrow')}.title`);
      await click(outcome==='no_answer'?'Save practice draft':'Save practice action');await confirmation();
      await check(`${first}.innerText.includes('Follow-up needed')&&${first}.innerText.includes(${JSON.stringify('Due ' + retryDate)})`,'Practice missed call completed the assignment');
      await check(`${first}.querySelector('[aria-label="Recent outreach"]').innerText.includes(${JSON.stringify(outcome==='no_answer'?'Saved in practice only':'Practice submission simulated')})`,'Practice history implied a real NXT save');
      assert.deepEqual(await evaluate('window.fixture.requests'),[],'Practice retry used live transport');
      await finish('practice-quick-retry-'+outcome+'-zero-network',width);
    }
  }

  for(const width of [390,320]){
    await load(width);
    await evaluate(`${first}.querySelector('[aria-label="Donor briefing"]').scrollIntoView({block:'center'})`);
    await waitFor(`${first}.innerText.includes('Recorded lifetime giving')`);
    const toolbar=`${first}.querySelector('[data-outreach-toolbar]')`;
    await evaluate(`window.scrollTo(0,scrollY+${toolbar}.getBoundingClientRect().top+250)`);
    await check(`(()=>{const r=${toolbar}.getBoundingClientRect(),h=document.querySelector('[data-app-header]').getBoundingClientRect();return r.top>=h.bottom&&r.top<h.bottom+12&&r.bottom<innerHeight})()`,'Mobile action bar is not below app navigation');
    await evaluate(`document.querySelector('[data-app-header]').style.height='148px'`);
    await waitFor(`${toolbar}.getBoundingClientRect().top>=148`);
    await check(`${toolbar}.innerText.includes('Fictional Avery')`,'Sticky toolbar has no person context');
    await shot('sticky-'+width);
    await click('Record outreach');await waitFor(`!!${first}.querySelector('form')`);
    await click('Go to my notes');
    await check(`document.activeElement.hasAttribute('data-outreach-editor')`,'Jump did not focus editor');
    await check(`${first}.querySelector('form').getBoundingClientRect().top>=${toolbar}.getBoundingClientRect().bottom`,'Sticky bar covers editor');
    await click('Cancel');
    const second=`document.querySelector('article[aria-label="Fictional Blake"]')`;
    await evaluate(`${second}.scrollIntoView({block:'start'})`);
    await check(`${toolbar}.getBoundingClientRect().bottom<=${first}.getBoundingClientRect().bottom`,'Toolbar escaped its own card');
    await finish('mobile-sticky-context-and-editor-focus',width);
  }
  await load(390,'many');await pause(300);
  await check(`window.fixture.requests.filter(r=>r.url.includes('/briefing?')).length<25`,'Loaded all offscreen briefings');
  await click('Go to next person','document');await waitFor(`document.body.innerText.includes('Page 2 of 2')`);
  await waitFor(`document.activeElement.textContent==='Fictional Person 25'`);
  assert.deepEqual(await ops(),[]);await finish('pagination-next-person-lazy-briefings',390);
  await load(390,'empty');await check(`document.querySelectorAll('article').length===0`,'Empty list has stale cards');await finish('empty-list',390);
  assert.deepEqual(external,[],'Unexpected external browser requests');assert.deepEqual(exceptions,[],'Uncaught browser exception');
  assert.equal(results.length,136,'Incomplete browser scenario suite');
  assert.equal(sourceFingerprint(root),fingerprint,'Source changed during browser checks');
  const report={schemaVersion:1,status:'passed',commitSha,sourceSha256:fingerprint,completedAt:new Date().toISOString(),scenarios:results.length,results,externalRequests:0,uncaughtExceptions:0,liveWrites:0};
  await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({status:'passed',scenarios:results.length,externalRequests:0,uncaughtExceptions:0,liveWrites:0}));
 }catch(error){
  await writeFile(path.join(output,'report.json'),JSON.stringify({status:'failed',commitSha,results,externalRequests:external.length,uncaughtExceptions:exceptions.length,exceptions,error:String(error.message)},null,2));
  console.error(error);process.exitCode=1;
}finally{
  ws?.close();await server?.close();
  if(chrome&&chrome.exitCode===null){const done=once(chrome,'exit');chrome.kill('SIGTERM');await Promise.race([done,pause(3000)]);if(chrome.exitCode===null)chrome.kill('SIGKILL');}
  if(profile)await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
