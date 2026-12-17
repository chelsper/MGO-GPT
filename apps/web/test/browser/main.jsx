import React from 'react';
import {createRoot} from 'react-dom/client';
import Panel from '@/components/ProjectOutreachPanel.jsx';
import TeamOutreach from '@/app/tasks/manage/page.jsx';
import PledgePayments from '@/app/pledge-payments/page.jsx';
import {mockPledgeRequests} from '../fixtures/pledgeReminder.js';
import {mockTeamRequests} from '../fixtures/teamOutreach.js';
import {report,snapshot,saved} from '../fixtures/projectOutreach.js';
import './fixture.css';
import Practice from '@/components/OutreachPractice.jsx';
import {revenueFixture} from './revenue.jsx';
import {pipelineFixture} from './pipeline.jsx';
const params=new URL(location.href).searchParams, scenario=params.get('scenario'), preview=params.has('preview');
const state=structuredClone(saved);
state.canManage=false;state.canManageAccounts=false;state.today='2026-12-03';
state.settings.instructions='Thank them for supporting JU and discuss year-end plans. Record what happened after your call.';
state.settings.restrictionColumn='';
state.tasks[0].guidance={objective:'Ask about year-end plans.',talkingPoints:'Confirm January scholarship payments.'};
state.tasks.push({...state.tasks[0],id:'33333333-3333-4333-8333-333333333333',constituentId:'456',name:'Fictional Blake',events:[],guidance:null});
if(preview){state.canRecord=false;state.workspace={id:8,name:'Fictional Caller',readOnly:true};}
if(scenario==='empty')state.tasks=[];
if(scenario==='history'){
  state.tasks[0].stage='follow_up';state.tasks[0].dueDate='2026-12-03';
  state.tasks[0].events=[
    {id:'history-old',actorId:8,actorName:'Fictional Caller',state:'review',createdAt:'2026-12-03T20:00:00Z',result:{actionDate:'2026-11-01',outcome:'contact_issue',notes:'Older saved correction requiring verification.'}},
    {id:'history-one',actorId:8,actorName:'Fictional Caller',state:'confirmed',createdAt:'2026-12-02T20:00:00Z',result:{actionDate:'2026-12-02',outcome:'voicemail',notes:'Fictional voicemail about year-end plans.'}},
    {id:'history-two',actorId:8,actorName:'Fictional Caller',state:'draft',createdAt:'2026-12-01T20:00:00Z',result:{actionDate:'2026-12-01',outcome:'no_answer',notes:'Fictional earlier unanswered call.'}},
    {id:'history-three',actorId:8,actorName:'Fictional Caller',state:'confirmed',createdAt:'2026-11-30T20:00:00Z',result:{actionDate:'2026-11-30',outcome:'reached',source:'nxt_existing',notes:'Fictional conversation already recorded.'}},
  ];
}
if(scenario==='many')state.tasks=Array.from({length:26},(_,i)=>({...state.tasks[0],id:`task-${i}`,constituentId:String(1000+i),name:i===0?'Fictional Avery':`Fictional Person ${i}`,events:[],dueDate:i===25?'2026-11-01':'2026-12-31'}));
if(scenario==='views'){
  const base=state.tasks[0], event=(id,status='confirmed')=>({id,actorId:8,actorName:'Fictional Caller',state:status,createdAt:'2026-12-02T18:00:00Z',result:{actionDate:'2026-12-02',outcome:'no_answer',notes:'Fictional prior call.'}});
  state.tasks=[base,
    {...base,id:'future',constituentId:'2',name:'Fictional Future',stage:'follow_up',dueDate:'2026-12-04',events:[event('future-call')]},
    {...base,id:'complete',constituentId:'3',name:'Fictional Complete',stage:'complete',events:[event('complete-call')]},
    {...base,id:'draft',constituentId:'4',name:'Fictional Draft',events:[event('draft-call','draft')]},
    {...base,id:'overdue',constituentId:'5',name:'Fictional Overdue',stage:'follow_up',dueDate:'2026-12-02',events:[]},
  ];
}
const extended={...snapshot,headers:[...snapshot.headers,'Last Gift Amount','Last Gift Date','Last Action Date','Last Action Summary'],
  tableRows:state.tasks.map(task=>[task.constituentId,task.name,'555-0100','','1500','11/1/2026','11/20/2026','Fictional query action'])};
if(['contact_types','card_layout'].includes(scenario)){
  state.settings.additionalContacts=[
    {column:'Business Phone 1 Phone Number',type:'phone',label:'Business phone'},
    {column:'Business Email 1 Phone Number',type:'email',label:'Business email'},
  ];
  state.settings.alternatePhoneColumn='Home Phone 1 Phone Number';
  state.settings.emailColumn='Primary Email 1 Phone Number';
  extended.headers.push('Home Phone 1 Phone Number','Business Phone 1 Phone Number','Primary Email 1 Phone Number','Business Email 1 Phone Number');
  extended.tableRows=extended.tableRows.map(row=>[...row,'904-555-0101','904-555-0102','avery@example.test','work@example.test']);
}
if(scenario==='card_layout'){
  state.tasks[0].guidance={objective:'Confirm the January scholarship installment and invite them back to campus.',
    talkingPoints:'Thank them for supporting students.\nAsk whether the January payment is still on track.\nOffer to arrange a campus visit with the scholarship team.',
    nextStep:'If they do not answer, leave a short message and choose a day to try again.'};
  state.tasks[1].name='Fictional Blake With A Longer Household Name';
  extended.tableRows[1][1]=state.tasks[1].name;
  extended.tableRows[0][extended.headers.indexOf('Business Email 1 Phone Number')]='avery.scholarship.supporter.with.a.long.address@example.test';
}
const action={id:'909',constituentId:'123',actionDate:'2026-11-19',completedDate:'2026-11-20',category:'Phone Call',type:'Solicitation',summary:'Fictional recorded call',description:'Existing fictional NXT notes'};
window.fixture={state,requests:[],denied:false};
const combined=scenario==='pool_calls';
const workspace={id:8,name:'Fictional Caller',readOnly:preview};
if(combined){
  Object.assign(state.tasks[0],{poolId:'45',phone:'555-0123',revision:state.revision,snapshotAt:state.snapshotAt});
  state.tasks[1].person={phones:['555-0124']};
}
window.fetch=async(url,options={})=>{
  if(typeof url!=='string'||!url.startsWith('/api/'))throw new Error('Unexpected request outside fictional API');
  const body=options.body?JSON.parse(options.body):null;
  window.fixture.requests.push({url,method:options.method||'GET',body});
  if(window.fixture.denied)return Response.json({error:'Fictional access changed'},{status:403});
  if(url.includes('/briefing?')){
    if(scenario==='briefing_failure')return Response.json({error:'Fictional saved summary unavailable'},{status:503});
    const q=new URL(url,location.origin).searchParams,t=state.tasks.find(t=>t.id===q.get('taskId'));
    return Response.json({taskId:t.id,version:t.version,constituentId:t.constituentId,workspaceUserId:8,revision:state.revision,
      settingsVersion:state.settingsVersion,snapshotAt:state.snapshotAt,incomplete:false,sections:[
        {key:'relationship',title:'Connection',text:`${t.name}: The saved business relationship is with Fictional Business.`,source:'NXT summary - Checked Dec 2, 2026'},
        {key:'giving',title:'Giving',text:'Recorded lifetime giving is $1,000,000.00.',source:'NXT giving summary - Checked Dec 3, 2026'},
        {key:'gift',title:'Last gift',text:'The latest saved gift was $1,500.00, dated Nov 1, 2026.',source:'NXT activity - Checked Dec 3, 2026'},
        {key:'action',title:'Last action',text:'The latest saved action is dated Nov 20, 2026: Lunch to discuss scholarship plans and a campus visit.',source:'NXT activity - Checked Dec 3, 2026'},
        {key:'pledges',title:'Pledges',text:'The saved pledge report lists 3 active pledges with $272,500.00 remaining. The next payment date listed is Jan 30, 2027.',source:'Pledge Payments report - Checked Nov 18, 2026'},
      ],activityCheckedAt:{gift:'2026-12-03T12:00:00Z',action:'2026-12-03T12:00:00Z'}});
  }
  if(combined&&!options.method){
    const isPool=url.includes('/prospect-pool/outreach');
    return Response.json({...state,workspace,settingsVersion:1,tasks:[state.tasks[isPool?0:1]]});
  }
  if(!options.method||options.method==='GET')return Response.json(state);
  if(preview)throw new Error('Preview attempted a write or NXT lookup');
  const task=state.tasks.find(t=>t.id===(body.taskId||body.result?.taskId));
  if(body.operation==='record'){
    if(scenario==='save_failure')return Response.json({error:'Fictional conflict: assignment changed. Reload saved outreach.'},{status:409});
    if(scenario!=='missing_receipt'){
      task.version++;task.stage=body.result.stage;
      if(body.result.nextDate)task.dueDate=body.result.nextDate;
      task.events.unshift({id:body.result.eventId,actorId:8,actorName:'Fictional Caller',state:'draft',createdAt:state.today+'T18:00:00Z',result:body.result});
    }
    return Response.json({id:body.result.eventId});
  }
  if(['submit','verify'].includes(body.operation)){
    const event=state.tasks.flatMap(t=>t.events).find(e=>e.id===body.eventId);
    if(scenario==='confirmation_failure'&&body.operation==='verify')return Response.json({error:'durable receipt ERROR 409 system record ID'},{status:409});
    event.state=['uncertain','confirmation_failure'].includes(scenario)&&body.operation==='submit'?'review':'confirmed';event.actionId='909';
    event.confirmedAt=event.state==='confirmed'?'2026-12-03T19:34:00Z':null;
    if(scenario==='lost_response'&&body.operation==='submit')throw new Error('Internal transport response lost');
    return Response.json({state:event.state});
  }
  if(['closeWithoutAction','reopen'].includes(body.operation)){
    task.version++;task.stage=body.operation==='reopen'?'not_started':'complete';
    task.noActionNeeded=body.operation==='reopen'?null:{reason:body.reason,actorId:8,actorName:'Fictional Caller',closedAt:'2026-12-03T19:00:00Z'};
    return Response.json({id:task.id});
  }
  if(body.operation==='recentActions')return Response.json({constituentId:'123',limit:3,limited:true,actions:[0,1,2].map(i=>({...action,id:String(909+i),summary:`Fictional recorded call ${i+1}`,creditedFundraiser:'Fictional Caller'}))});
  if(body.operation==='checkExisting')return Response.json({fingerprint:'a'.repeat(64),action:{...action,id:body.actionId}});
  if(body.operation==='linkExisting'){
    task.version++;task.stage=body.stage;if(body.nextDate)task.dueDate=body.nextDate;
    task.events.unshift({id:body.eventId,state:'confirmed',actorId:8,actorName:'Fictional Caller',actionId:body.actionId,result:{...body,source:'nxt_existing',actionDate:action.actionDate,notes:action.description}});
    return Response.json({state:'confirmed',id:body.eventId,actionId:body.actionId});
  }
  throw new Error(`Unsupported fictional operation: ${body.operation}`);
};
if (scenario === 'team') {
  window.fixture = mockTeamRequests();
  window.fetch = window.fixture.fetch;
}
if (scenario === 'pledges') {
  window.fixture = mockPledgeRequests();
  window.fetch = window.fixture.fetch;
}
createRoot(document.getElementById('root')).render(scenario === 'pledges' ? <PledgePayments /> : scenario === 'team' ? <TeamOutreach /> : params.has('pipeline') ? pipelineFixture() : params.has('revenue') ? revenueFixture() : <><header data-app-header className="fixtureHeader">Fictional app navigation</header>{params.has('practice') ? <Practice /> : <main><p className="fixture">Fictional data only / No NXT connection</p><h1>My Tasks</h1><Panel report={report} snapshot={combined?undefined:extended} assigned={combined?{workspace,projects:[report]}:null} callerMode previewUserId={preview?8:null}/></main>}</>);
