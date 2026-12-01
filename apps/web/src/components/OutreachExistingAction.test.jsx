import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Panel from "./ProjectOutreachPanel";
import { report, saved, snapshot, result } from "../../test/fixtures/projectOutreach";
let state, requests, reply, readReply;
const checked = {fingerprint:"a".repeat(64),action:{id:"909",constituentId:"123",actionDate:"2026-11-19",completedDate:"2026-11-20",
  category:"Phone Call",type:"Solicitation",summary:"Fictional recorded call",description:"Existing fictional NXT notes"}};
function persist(body) {
  const task=state.tasks.find(t=>t.id===body.taskId);
  task.version++; task.stage=body.stage; if(body.nextDate) task.dueDate=body.nextDate;
  task.events.unshift({id:body.eventId,state:"confirmed",actorId:8,actionId:body.actionId,result:{...body,
    source:"nxt_existing",actionDate:checked.action.actionDate,notes:checked.action.description}});
}
beforeEach(()=>{
  state=structuredClone(saved); requests=[]; reply=null; readReply=null;
  vi.stubGlobal("fetch",vi.fn(async(_url,options={})=>{
    if(options.method!=="POST") return readReply ? readReply() : Response.json(state);
    const body=JSON.parse(options.body); requests.push(body);
    if(reply) return reply(body);
    if(body.operation==="checkExisting") return Response.json(checked);
    persist(body); return Response.json({state:"confirmed",id:body.eventId,actionId:body.actionId});
  }));
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});
async function open(guided=false) {
  render(<Panel report={report} snapshot={snapshot} callerMode={guided} />);
  fireEvent.click((await screen.findAllByRole("button",{name:guided?"Open call details":"Record outcome",exact:true}))[0]);
  fireEvent.click(screen.getByRole("button",{name:"Already recorded in NXT",exact:true}));
}
async function check() {
  fireEvent.change(screen.getByLabelText(/NXT action system record ID/),{target:{value:"909"}});
  fireEvent.click(screen.getByRole("button",{name:"Check existing action"}));
  await screen.findByRole("region",{name:"Verified action details"});
}
function confirm() {
  fireEvent.change(screen.getByLabelText("Recorded interaction outcome"),{target:{value:"reached"}});
  fireEvent.click(screen.getByLabelText(/I reviewed the action/));
}
it("checks without writing and requires explicit confirmation before linking",async()=>{
  await open();
  expect(screen.getByRole("button",{name:"Check existing action"})).toBeDisabled();
  await check();
  expect(requests.map(b=>b.operation)).toEqual(["checkExisting"]);
  expect(screen.getByText("Existing fictional NXT notes")).toBeInTheDocument();
  expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument();
  const link=screen.getByRole("button",{name:"Link existing action",exact:true});
  expect(link).toBeDisabled(); confirm(); fireEvent.click(link);
  await waitFor(()=>expect(screen.queryByRole("form",{name:/Link existing NXT/})).not.toBeInTheDocument());
  expect(requests.map(b=>b.operation)).toEqual(["checkExisting","linkExisting"]);
  expect(requests[1]).toMatchObject({actionId:"909",confirm:true,version:1,snapshotAt:state.snapshotAt,fingerprint:checked.fingerprint});
  expect(requests[1]).not.toHaveProperty("notes");
  fireEvent.change(screen.getByLabelText("Status"),{target:{value:"complete"}});
  expect(screen.getByText("Existing NXT action linked: 909")).toBeInTheDocument();
});
it("advances the guided queue only after the exact saved link is confirmed",async()=>{
  state.tasks.push({...state.tasks[0],events:[],id:"33333333-3333-4333-8333-333333333333",constituentId:"456",name:"Fictional Blake"});
  await open(true); await check(); confirm();
  fireEvent.click(screen.getByRole("button",{name:"Link existing action & next"}));
  await screen.findByRole("form",{name:"Record outcome for Fictional Blake"});
  expect(requests).toHaveLength(2);
});
it("requires an appropriate follow-up date and stores it only in the link request",async()=>{
  await open(); await check(); confirm();
  fireEvent.change(screen.getByLabelText("Assignment next step"),{target:{value:"follow_up"}});
  const link=screen.getByRole("button",{name:"Link existing action",exact:true});
  expect(link).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Follow-up date (app only)"),{target:{value:"2026-11-18"}}); expect(link).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Follow-up date (app only)"),{target:{value:"2026-12-01"}}); fireEvent.click(link);
  await waitFor(()=>expect(requests).toHaveLength(2));
  expect(requests[1]).toMatchObject({stage:"follow_up",nextDate:"2026-12-01"});
});
it("clears confirmation when the ID changes and preserves the original interaction draft",async()=>{
  await open(); fireEvent.click(screen.getByRole("button",{name:"Back to interaction"}));
  fireEvent.change(screen.getByLabelText("Notes"),{target:{value:"Unsaved original notes"}});
  fireEvent.click(screen.getByRole("button",{name:"Already recorded in NXT"}));
  await check(); confirm(); fireEvent.change(screen.getByLabelText(/NXT action system record ID/),{target:{value:"910"}});
  expect(screen.queryByRole("button",{name:"Link existing action",exact:true})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Back to interaction"}));
  expect(screen.getByLabelText("Notes")).toHaveValue("Unsaved original notes");
  expect(requests.map(b=>b.operation)).toEqual(["checkExisting"]);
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
  fireEvent.click(screen.getByRole("button",{name:"Link existing action & next"}));
  await screen.findByRole("region",{name:"Existing action link status"});
  expect(screen.getByRole("button",{name:"Continue to next person"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Reload saved outreach"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Continue to next person"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Continue to next person"}));
  await screen.findByRole("heading",{name:"No more people ready in this session"});
  expect(requests.map(b=>b.operation)).toEqual(["checkExisting","linkExisting"]);
});
it("does not trust an acknowledged link missing from saved status",async()=>{
  reply=body=>Response.json(body.operation==="checkExisting"?checked:{state:"confirmed",id:body.eventId,actionId:body.actionId});
  await open(true); await check(); confirm(); fireEvent.click(screen.getByRole("button",{name:"Link existing action & next"}));
  await screen.findByRole("region",{name:"Existing action link status"});
  await waitFor(()=>expect(screen.getByRole("button",{name:"Continue to next person"})).toBeDisabled());
  expect(requests).toHaveLength(2);
});
it("blocks duplicate link clicks while saving",async()=>{
  let finish; reply=body=>body.operation==="checkExisting"?Response.json(checked):new Promise(resolve=>{finish=resolve;});
  await open(); await check(); confirm(); const button=screen.getByRole("button",{name:"Link existing action",exact:true});
  fireEvent.click(button); fireEvent.click(button); expect(requests).toHaveLength(2);
  finish(Response.json({error:"Changed; reload"},{status:409}));
  await waitFor(()=>expect(screen.queryByRole("region",{name:"Existing action link status"})).not.toBeInTheDocument());
});
