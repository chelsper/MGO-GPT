import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Panel from "./ProjectOutreachPanel";
import ExistingAction from "./OutreachExistingAction";
import { report, saved, snapshot, result } from "../../test/fixtures/projectOutreach";
let state, requests, reply, readReply, recentReply;
const checked = {fingerprint:"a".repeat(64),action:{id:"909",constituentId:"123",actionDate:"2026-11-19",completedDate:"2026-11-20",
  category:"Phone Call",type:"Solicitation",summary:"Fictional recorded call",description:"Existing fictional NXT notes"}};
const recent = {constituentId:"123",limit:3,limited:false,actions:[{...checked.action,creditedFundraiser:"Fictional Caller"}]};
function persist(body) {
  const task=state.tasks.find(t=>t.id===body.taskId);
  task.version++; task.stage=body.stage; if(body.nextDate) task.dueDate=body.nextDate;
  task.events.unshift({id:body.eventId,state:"confirmed",actorId:8,actionId:body.actionId,result:{...body,
    source:"nxt_existing",actionDate:checked.action.actionDate,notes:checked.action.description}});
}
beforeEach(()=>{
  state=structuredClone(saved); requests=[]; reply=null; readReply=null; recentReply=null;
  vi.stubGlobal("fetch",vi.fn(async(_url,options={})=>{
    if(options.method!=="POST") return readReply ? readReply() : Response.json(state);
    const body=JSON.parse(options.body); requests.push(body);
    if(body.operation==="recentActions") return recentReply ? recentReply(body) : Response.json(recent);
    if(reply) return reply(body);
    if(body.operation==="checkExisting") return Response.json(checked);
    persist(body); return Response.json({state:"confirmed",id:body.eventId,actionId:body.actionId});
  }));
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});
async function open(guided=false) {
  render(<Panel report={report} snapshot={snapshot} callerMode={guided} />);
  if (!guided) fireEvent.click((await screen.findAllByRole("button",{name:"Record outcome",exact:true}))[0]);
  fireEvent.click((await screen.findAllByRole("button",{name:"Already recorded in NXT",exact:true}))[0]);
}
async function check() {
  await loadRecent();
  fireEvent.click(screen.getByRole("button",{name:/Review action: Fictional recorded call/}));
  await screen.findByRole("region",{name:"Verified action details"});
}
function confirm() {
  fireEvent.change(screen.getByLabelText("Recorded interaction outcome"),{target:{value:"reached"}});
  fireEvent.click(screen.getByLabelText(/I reviewed the action/));
}
it("checks without writing and requires explicit confirmation before linking",async()=>{
  await open();
  expect(screen.getByRole("button",{name:"Show my recent NXT actions"})).toBeEnabled();
  expect(requests).toEqual([]);
  await check();
  expect(requests.map(b=>b.operation)).toEqual(["recentActions","checkExisting"]);
  expect(screen.getByText("Existing fictional NXT notes")).toBeInTheDocument();
  expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument();
  const link=screen.getByRole("button",{name:"Link existing action",exact:true});
  expect(link).toBeDisabled(); confirm(); fireEvent.click(link);
  await waitFor(()=>expect(screen.queryByRole("form",{name:/Link existing NXT/})).not.toBeInTheDocument());
  expect(requests.map(b=>b.operation)).toEqual(["recentActions","checkExisting","linkExisting"]);
  expect(requests[2]).toMatchObject({actionId:"909",confirm:true,version:1,snapshotAt:state.snapshotAt,fingerprint:checked.fingerprint});
  expect(requests[2]).not.toHaveProperty("notes");
  fireEvent.change(screen.getByLabelText("Status"),{target:{value:"complete"}});
  expect(screen.getByRole("status")).toHaveTextContent("Already in NXT.");
});
it("offers the next card only after the exact saved link is confirmed",async()=>{
  state.tasks.push({...state.tasks[0],events:[],id:"33333333-3333-4333-8333-333333333333",constituentId:"456",name:"Fictional Blake"});
  await open(true); await check(); confirm();
  fireEvent.click(screen.getByRole("button",{name:"Link existing action",exact:true}));
  const confirmation = await screen.findByRole("region",{name:"Saved assignment confirmation"});
  fireEvent.click(within(confirmation).getByRole("button",{name:"Go to next person"}));
  expect(screen.getByRole("heading",{name:"Fictional Blake"})).toHaveFocus();
  expect(requests).toHaveLength(3);
});
it("requires an appropriate follow-up date and stores it only in the link request",async()=>{
  await open(); await check(); confirm();
  fireEvent.change(screen.getByLabelText("Assignment next step"),{target:{value:"follow_up"}});
  const link=screen.getByRole("button",{name:"Link existing action",exact:true});
  expect(link).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Follow-up date (app only)"),{target:{value:"2026-11-18"}}); expect(link).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Follow-up date (app only)"),{target:{value:"2026-12-01"}}); fireEvent.click(link);
  await waitFor(()=>expect(requests).toHaveLength(3));
  expect(requests[2]).toMatchObject({stage:"follow_up",nextDate:"2026-12-01"});
});
it("clears confirmation when the ID changes and preserves the original interaction draft",async()=>{
  await open(); fireEvent.click(screen.getByRole("button",{name:"Change activity"}));
  fireEvent.click(screen.getByRole("button",{name:"Record outreach"}));
  fireEvent.change(screen.getByLabelText("Notes"),{target:{value:"Unsaved original notes"}});
  fireEvent.click(screen.getByRole("button",{name:"Change activity"}));
  fireEvent.click(screen.getByRole("button",{name:"Already recorded in NXT"}));
  await check(); confirm(); fireEvent.click(screen.getByRole("button",{name:"Choose a different action"}));
  expect(screen.queryByRole("button",{name:"Link existing action",exact:true})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Change activity"}));
  fireEvent.click(screen.getByRole("button",{name:"Record outreach"}));
  expect(screen.getByLabelText("Notes")).toHaveValue("Unsaved original notes");
  expect(requests.map(b=>b.operation)).toEqual(["recentActions","checkExisting"]);
});
it.each(["draft","processing","review"])("does not allow linking around pending %s work",async pending=>{
  state.tasks[0].events=[{id:result.eventId,actorId:8,state:pending,result}];
  render(<Panel report={report} snapshot={snapshot} />);
  fireEvent.click(await screen.findByRole("button",{name:"Record outcome",exact:true}));
  expect(screen.getByRole("button",{name:"Already recorded in NXT"})).toBeDisabled();
  expect(requests).toEqual([]);
});
it("does not advance or automatically retry an uncertain link; recovers from saved status",async()=>{
  reply=body=>{if(body.operation==="checkExisting")return Response.json(checked);persist(body);throw new Error("Network interrupted");};
  await open(true); await check(); confirm();
  fireEvent.click(screen.getByRole("button",{name:"Link existing action"}));
  await screen.findByRole("region",{name:"Existing action link status"});
  expect(screen.getByRole("button",{name:"Return to assignments"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Reload saved outreach"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Return to assignments"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Return to assignments"}));
  await screen.findByRole("region",{name:"Saved assignment confirmation"});
  expect(requests.map(b=>b.operation)).toEqual(["recentActions","checkExisting","linkExisting"]);
});
it("does not trust an acknowledged link missing from saved status",async()=>{
  reply=body=>Response.json(body.operation==="checkExisting"?checked:{state:"confirmed",id:body.eventId,actionId:body.actionId});
  await open(true); await check(); confirm(); fireEvent.click(screen.getByRole("button",{name:"Link existing action"}));
  await screen.findByRole("region",{name:"Existing action link status"});
  await waitFor(()=>expect(screen.getByRole("button",{name:"Return to assignments"})).toBeDisabled());
  expect(requests).toHaveLength(3);
});
it("blocks duplicate link clicks while saving",async()=>{
  let finish; reply=body=>body.operation==="checkExisting"?Response.json(checked):new Promise(resolve=>{finish=resolve;});
  await open(); await check(); confirm(); const button=screen.getByRole("button",{name:"Link existing action",exact:true});
  fireEvent.click(button); fireEvent.click(button); expect(requests).toHaveLength(3);
  finish(Response.json({error:"Changed; reload"},{status:409}));
  await waitFor(()=>expect(screen.queryByRole("region",{name:"Existing action link status"})).not.toBeInTheDocument());
});

async function loadRecent() {
  fireEvent.click(screen.getByRole("button",{name:"Show my recent NXT actions"}));
  return screen.findByRole("list",{name:"Recent completed actions"});
}
it("loads on demand, reviews the selected action, and only links with explicit confirmation",async()=>{
  await open(true); expect(requests).toEqual([]);
  await loadRecent();
  expect(requests[0]).toMatchObject({operation:"recentActions",taskId:state.tasks[0].id,version:1,settingsVersion:1});
  expect(requests[0]).not.toHaveProperty("actionId");expect(requests[0]).not.toHaveProperty("constituentId");
  expect(screen.getByText(/Credited to: Fictional Caller/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/Review action: Fictional recorded call/}));
  await screen.findByRole("region",{name:"Verified action details"});
  await waitFor(()=>expect(screen.getByRole("heading",{name:"Fictional recorded call"})).toHaveFocus());
  expect(requests.map(b=>b.operation)).toEqual(["recentActions","checkExisting"]);
  const link=screen.getByRole("button",{name:"Link existing action"});expect(link).toBeDisabled();
  confirm();fireEvent.click(link);await screen.findByRole("region",{name:"Saved assignment confirmation"});
  expect(requests.map(b=>b.operation)).toEqual(["recentActions","checkExisting","linkExisting"]);
});
it("removes old confirmation when choosing another action and does not refetch unnecessarily",async()=>{
  await open();await loadRecent();fireEvent.click(screen.getByRole("button",{name:/Review action: Fictional recorded call/}));
  await screen.findByRole("region",{name:"Verified action details"});confirm();
  fireEvent.click(screen.getByRole("button",{name:"Choose a different action"}));
  expect(screen.queryByRole("button",{name:"Link existing action",exact:true})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/Review action: Fictional recorded call/}));
  await screen.findByRole("region",{name:"Verified action details"});
  expect(screen.getByLabelText(/I reviewed the action/)).not.toBeChecked();
  expect(requests.map(b=>b.operation)).toEqual(["recentActions","checkExisting","checkExisting"]);
});
it("explains empty or limited results without asking for record IDs",async()=>{
  recentReply=()=>Response.json({...recent,actions:[],limited:true});
  await open();await loadRecent();
  expect(screen.getByText(/No matching completed actions/)).toBeInTheDocument();
  expect(screen.getByText(/Only the latest three matching actions/)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(within(screen.getByRole("form", {name:/Link existing NXT action/})).queryByText(/system record ID/)).not.toBeInTheDocument();
  expect(requests.map(b=>b.operation)).toEqual(["recentActions"]);
});
it("allows an explicit retry after a list failure, without manual IDs or automatic retries",async()=>{
  recentReply=()=>Response.json({error:"NXT connection unavailable"},{status:503});
  await open();fireEvent.click(screen.getByRole("button",{name:"Show my recent NXT actions"}));
  await screen.findByText("We could not load your recent NXT actions. Please try again. Nothing was changed.");expect(requests).toHaveLength(1);
  expect(screen.queryByLabelText(/system record ID/)).not.toBeInTheDocument();
  recentReply=null; await check();expect(requests).toHaveLength(3);
});
it("blocks repeat list clicks while loading",async()=>{
  let finish;recentReply=()=>new Promise(resolve=>{finish=resolve;});
  await open();const button=screen.getByRole("button",{name:"Show my recent NXT actions"});
  fireEvent.click(button);fireEvent.click(button);expect(requests).toHaveLength(1);
  finish(Response.json(recent));await screen.findByRole("list",{name:"Recent completed actions"});
});
it("does not show a response that arrives after assignment context changes",async()=>{
  let finish;const onRecent=vi.fn(()=>new Promise(resolve=>{finish=resolve;}));
  const props={task:saved.tasks[0],saved,busy:false,onRecent,onCheck:vi.fn()};
  const view=render(<ExistingAction {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:"Show my recent NXT actions"}));
  view.rerender(<ExistingAction {...props} task={{...props.task,version:2}}/>);
  finish(recent);
  await waitFor(()=>expect(screen.getByRole("button",{name:"Show my recent NXT actions"})).toBeEnabled());
  expect(screen.queryByRole("button",{name:/Review action: Fictional recorded call/})).not.toBeInTheDocument();
});
it.each([{constituentId:"456"},{actions:null},{actions:[recent.actions[0],recent.actions[0]]},
  {actions:Array.from({length:4},(_,index)=>({...recent.actions[0],id:String(900+index)}))}])("rejects an invalid recent-action response %j",async patch=>{
  recentReply=()=>Response.json({...recent,...patch});await open();
  fireEvent.click(screen.getByRole("button",{name:"Show my recent NXT actions"}));
  await screen.findByText(/We could not load your recent NXT actions/);
  expect(screen.queryByRole("button",{name:/Review action: Fictional recorded call/})).not.toBeInTheDocument();
});
it("keeps a manager's read-only MGO preview unable to fetch or link NXT actions",async()=>{
  state.canRecord=false;state.canManage=false;state.canManageAccounts=false;
  state.workspace={id:8,name:"Fictional Caller",readOnly:true};
  render(<Panel report={report} snapshot={snapshot} callerMode previewUserId={8}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Already recorded in NXT"}));
  expect(screen.queryByRole("button",{name:"Show my recent NXT actions"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Link existing action",exact:true})).not.toBeInTheDocument();
  expect(requests).toEqual([]);
});
it("refuses a selected action that became unavailable instead of linking stale details",async()=>{
  reply=body=>body.operation==="recentActions"?Response.json(recent):Response.json({error:"Action is already linked. Reload saved outreach."},{status:409});
  await open();await loadRecent();fireEvent.click(screen.getByRole("button",{name:/Review action: Fictional recorded call/}));
  await screen.findByText(/We could not check this NXT action/);
  expect(screen.queryByRole("region",{name:"Verified action details"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:/Review action: Fictional recorded call/})).not.toBeInTheDocument();
  expect(requests.map(b=>b.operation)).toEqual(["recentActions","checkExisting"]);
});
