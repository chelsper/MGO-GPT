import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ api: vi.fn(), fundraisers: vi.fn() }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: mocks.api }));
vi.mock("./actionFundraisers", () => ({ resolveActionFundraiserIds: mocks.fundraisers }));
import { checkedExistingAction, existingOutreachAction, recentOutreachActions } from "./projectOutreachExistingAction";
import { ids, report, snapshot } from "../../../../test/fixtures/projectOutreach";
const c = { user: { id: 8, role: "mgo", name: "Fictional Caller" }, origin: "https://app.test", report };
const target = { constituent_id: "123" };
const record = { id: "909", constituent_id: "123", completed: true, date: "2026-11-19T00:00:00Z",
  completed_date: "2026-11-20T00:00:00Z", category: "Phone Call", type: "Solicitation", summary: "Fictional year-end call",
  description: "Discussed fictional year-end support.", fundraisers: ["88"] };
const body = { taskId: ids.task, version: 1, actionId: "909", settingsVersion: 1, snapshotAt: snapshot.generatedAt };
const today = "2026-11-20";
let store;
beforeEach(() => {
  vi.clearAllMocks(); mocks.api.mockResolvedValue(record); mocks.fundraisers.mockResolvedValue(["88"]);
  store = { recentActionTarget: vi.fn().mockResolvedValue({...target,linked_action_ids:[]}),
    existingActionTarget: vi.fn().mockResolvedValue(target), linkExistingAction: vi.fn().mockResolvedValue({id:ids.event}) };
});
const check = patch => existingOutreachAction(c, {}, store, { ...body, ...patch }, today);
const link = patch => existingOutreachAction(c, {}, store, { ...body, eventId:ids.event, outcome:"reached", stage:"complete", nextDate:"", confirm:true,
  fingerprint:checkedExistingAction(record,target,"909",["88"],today).fingerprint, ...patch }, today, true);
it("checks only the specified action with the caller's own connection, rechecks access and writes nothing", async () => {
  const checked = await check();
  expect(checked.action).toMatchObject({id:"909",constituentId:"123",actionDate:"2026-11-19",completedDate:today});
  expect(checked.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  expect(mocks.api).toHaveBeenCalledExactlyOnceWith("/constituent/v1/actions/909", {
    userId:8,authUserId:8,origin:c.origin,method:"GET",maxRetries:0,timeoutMs:12000 });
  expect(mocks.fundraisers).toHaveBeenCalledWith(expect.objectContaining({currentUser:c.user,primaryFundraiserUser:c.user,requirePrimaryFundraiser:true,apiUserId:8}));
  expect(store.existingActionTarget).toHaveBeenCalledTimes(2);
  expect(store.linkExistingAction).not.toHaveBeenCalled();
});
it("rereads the action on explicit link and only persists an app link", async () => {
  expect(await link()).toMatchObject({state:"confirmed",actionId:"909",id:ids.event});
  expect(mocks.api.mock.calls.every(([,options]) => options.method === "GET")).toBe(true);
  expect(store.linkExistingAction).toHaveBeenCalledOnce();
});
it.each([
  {id:"910"},{constituent_id:"456"},{completed:false},{completed:"true"},{date:"2026-02-30"},{date:"2026-12-21"},{date:"2026-11-19Tinvalid"},
  {completed_date:null},{completed_date:"2026-11-18"},{completed_date:"2027-01-01"},{fundraisers:[]},{fundraisers:["89"]},
  {category:""},{type:""},{summary:{text:"Invalid"}},{description:"x".repeat(12001)},
  {description:"Outreach reference: JU-PO-123"},{summary:"",description:""},
])("refuses incomplete, conflicting or app-submitted NXT records: %j", async patch => {
  mocks.api.mockResolvedValue({...record,...patch});
  await expect(check()).rejects.toThrow();
  expect(store.linkExistingAction).not.toHaveBeenCalled();
});
it("accepts a value wrapper and shared fundraiser credit without guessing identities", () => {
  expect(checkedExistingAction({value:{...record,fundraisers:[{id:"89"},{fundraiser_id:"88"}]}},target,"909",["88"],today).action.fundraisers).toEqual(["88","89"]);
  expect(() => checkedExistingAction(record,target,"909",[],today)).toThrow();
});
it("rejects changed action details rather than saving a stale confirmation", async () => {
  mocks.api.mockResolvedValue({...record,description:"Changed since review"});
  await expect(link()).rejects.toMatchObject({status:409});
  expect(store.linkExistingAction).not.toHaveBeenCalled();
});
it.each([{confirm:false},{eventId:"bad"},{outcome:"invented"},{fingerprint:"bad"},{stage:"follow_up",nextDate:"2026-11-18"}])("requires explicit valid link intent %j",async patch=>{
  await expect(link(patch)).rejects.toThrow();
  expect(store.linkExistingAction).not.toHaveBeenCalled();
});
it("denies preflight access before making NXT requests",async()=>{
  store.existingActionTarget.mockRejectedValue(new Error("Access changed"));
  await expect(check()).rejects.toThrow("Access changed");
  expect(mocks.api).not.toHaveBeenCalled(); expect(mocks.fundraisers).not.toHaveBeenCalled();
});
it("rejects access changes during provider reads",async()=>{
  store.existingActionTarget.mockResolvedValueOnce(target).mockRejectedValueOnce(new Error("Access revoked"));
  await expect(link()).rejects.toThrow("Access revoked"); expect(store.linkExistingAction).not.toHaveBeenCalled();
});
it.each(["api","fundraisers"])("redacts %s failures and never falls back to shared credentials",async method=>{
  mocks[method].mockRejectedValue(new Error("secret credential"));
  await expect(link()).rejects.toMatchObject({status:503,message:expect.not.stringContaining("secret")});
  expect(store.linkExistingAction).not.toHaveBeenCalled();
});
it.each(["0","-123","../actions","9?x=1",123])( "rejects unsafe action IDs %s without provider calls",async actionId=>{
  await expect(check({actionId})).rejects.toThrow(); expect(mocks.api).not.toHaveBeenCalled();
});

const recentBody = { taskId:ids.task, version:1, settingsVersion:1, snapshotAt:snapshot.generatedAt };
const recent = (patch = {}) => recentOutreachActions(c, {}, store, { ...recentBody, ...patch }, today);
it("lists only this constituent's completed credited actions without writes or per-row reads",async()=>{
  mocks.api.mockResolvedValue({count:1,value:[record]});
  const value=await recent();
  expect(value).toEqual({constituentId:"123",limit:3,limited:false,actions:[{
    id:"909",actionDate:"2026-11-19",completedDate:today,category:"Phone Call",type:"Solicitation",
    summary:record.summary,creditedFundraiser:"Fictional Caller"}]});
  expect(mocks.api).toHaveBeenCalledExactlyOnceWith("/constituent/v1/constituents/123/actions",{
    userId:8,authUserId:8,origin:c.origin,method:"GET",maxRetries:0,timeoutMs:12000});
  expect(store.recentActionTarget).toHaveBeenCalledTimes(2);
  expect(store.recentActionTarget).toHaveBeenLastCalledWith(c,{},recentBody,["909"]);
  expect(store.linkExistingAction).not.toHaveBeenCalled();
  expect(JSON.stringify(value)).not.toContain("fingerprint");
  expect(JSON.stringify(value)).not.toContain(record.description);
});
it("excludes incomplete, future, wrong-person, wrong-fundraiser, already-linked and app-created actions",async()=>{
  const patches=[{completed:false},{fundraisers:["89"]},{constituent_id:"456"},{date:"2027-01-01"},
    {description:"Outreach reference: JU-PO-123"},{completed_date:null},{type:""}];
  mocks.api.mockResolvedValue({value:[...patches.map((p,i)=>({...record,id:String(100+i),...p})),record,{...record,id:"910"}]});
  store.recentActionTarget.mockResolvedValue({...target,linked_action_ids:["910"]});
  expect((await recent()).actions.map(a=>a.id)).toEqual(["909"]);
});
it("deduplicates identical rows but excludes contradictory rows sharing an ID",async()=>{
  mocks.api.mockResolvedValue([record,record,{...record,id:"910"},{...record,id:"910",description:"Conflicting"},
    {...record,id:"911"},{...record,id:"911",completed:false}]);
  expect((await recent()).actions.map(a=>a.id)).toEqual(["909"]);
});
it("sorts newest first and caps the picker without following next links",async()=>{
  const rows=Array.from({length:30},(_,i)=>({...record,id:String(900+i),date:`2026-10-${String(i+1).padStart(2,"0")}`}));
  mocks.api.mockResolvedValue({count:300,value:rows,next_link:"https://untrusted.test/other-actions"});
  const value=await recent();
  expect(value.actions).toHaveLength(3); expect(value.actions.map(a => a.id)).toEqual(["929", "928", "927"]); expect(value.limited).toBe(true);
  expect(mocks.api).toHaveBeenCalledOnce();
});
it.each([{value:[],count:2},{value:[],next_link:"/next"}])("signals a partial empty response honestly: %j",async payload=>{
  mocks.api.mockResolvedValue(payload); expect(await recent()).toMatchObject({actions:[],limited:true});
});
it.each([null,{}, {value:{}}, {value:Array(2001).fill(record)}])("rejects malformed or oversized collections",async payload=>{
  mocks.api.mockResolvedValue(payload); await expect(recent()).rejects.toMatchObject({status:503});
});
it("returns empty matching results without claiming an error",async()=>{
  mocks.api.mockResolvedValue({value:[],count:0}); expect(await recent()).toMatchObject({actions:[],limited:false});
});
it.each(["version","settingsVersion","taskId","snapshotAt"])("validates %s before any reads",async key=>{
  await expect(recent({[key]:null})).rejects.toThrow();
  expect(store.recentActionTarget).not.toHaveBeenCalled();expect(mocks.api).not.toHaveBeenCalled();
});
it("checks assignment access before NXT reads and again before returning results",async()=>{
  store.recentActionTarget.mockRejectedValue(new Error("Access revoked"));
  await expect(recent()).rejects.toThrow("Access revoked"); expect(mocks.api).not.toHaveBeenCalled();
  expect(mocks.fundraisers).not.toHaveBeenCalled();
  store.recentActionTarget.mockResolvedValueOnce(target);
  mocks.api.mockResolvedValue({value:[record]});
  await expect(recent()).rejects.toThrow("Access revoked"); expect(store.linkExistingAction).not.toHaveBeenCalled();
});
it.each(["api","fundraisers"])("redacts recent-action %s failure without using shared credentials",async method=>{
  mocks[method].mockRejectedValue(new Error("secret credential"));
  await expect(recent()).rejects.toMatchObject({status:503,message:expect.not.stringContaining("secret")});
  expect(store.linkExistingAction).not.toHaveBeenCalled();
});
