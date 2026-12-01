import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ api: vi.fn(), fundraisers: vi.fn() }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: mocks.api }));
vi.mock("./actionFundraisers", () => ({ resolveActionFundraiserIds: mocks.fundraisers }));
import { checkedExistingAction, existingOutreachAction } from "./projectOutreachExistingAction";
import { ids, report, snapshot } from "../../../../test/fixtures/projectOutreach";
const c = { user: { id: 8, role: "mgo" }, origin: "https://app.test", report };
const target = { constituent_id: "123" };
const record = { id: "909", constituent_id: "123", completed: true, date: "2026-11-19T00:00:00Z",
  completed_date: "2026-11-20T00:00:00Z", category: "Phone Call", type: "Solicitation", summary: "Fictional year-end call",
  description: "Discussed fictional year-end support.", fundraisers: ["88"] };
const body = { taskId: ids.task, version: 1, actionId: "909", settingsVersion: 1, snapshotAt: snapshot.generatedAt };
const today = "2026-11-20";
let store;
beforeEach(() => {
  vi.clearAllMocks(); mocks.api.mockResolvedValue(record); mocks.fundraisers.mockResolvedValue(["88"]);
  store = { existingActionTarget: vi.fn().mockResolvedValue(target), linkExistingAction: vi.fn().mockResolvedValue({id:ids.event}) };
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
