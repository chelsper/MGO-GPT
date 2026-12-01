import { expect, it } from "vitest";
import { validateExistingActionRequest, verifiedExistingLink } from "./outreachExistingAction";
import { ids, saved } from "../../test/fixtures/projectOutreach";
const body = {taskId:ids.task,version:1,settingsVersion:1,snapshotAt:saved.snapshotAt,actionId:"909",eventId:ids.event,
  fingerprint:"a".repeat(64),outcome:"reached",stage:"complete",nextDate:"",confirm:true};
const linked = () => ({...saved,tasks:[{...saved.tasks[0],version:2,stage:"complete",events:[{id:ids.event,actorId:8,state:"confirmed",actionId:"909",
  result:{...body,source:"nxt_existing"}}]}]});
it("requires exact stable IDs, next step and explicit confirmation",()=>{
  expect(validateExistingActionRequest(body,true)).toBeNull();
  for(const patch of [{taskId:"x"},{version:-1},{settingsVersion:null},{snapshotAt:null},{actionId:"0"},{confirm:false},{outcome:""},
    {stage:"unknown"},{stage:"follow_up",nextDate:""},{stage:"complete",nextDate:"2026-12-01"}])
    expect(validateExistingActionRequest({...body,...patch},true)).toBeTruthy();
});
it("confirms persisted identity and intent, not just HTTP success",()=>{
  expect(verifiedExistingLink(linked(),body)).toBe(true);
  expect(verifiedExistingLink(saved,body)).toBe(false);
  expect(verifiedExistingLink(null,body)).toBe(false);
  for(const patch of [{actorId:9},{state:"draft"},{actionId:"910"}]){
    const state=linked(); Object.assign(state.tasks[0].events[0],patch);
    expect(verifiedExistingLink(state,body)).toBe(false);
  }
  for(const patch of [{source:"app"},{fingerprint:"b".repeat(64)},{outcome:"no_answer"},{version:2},{nextDate:"2026-12-01"}]){
    const state=linked(); Object.assign(state.tasks[0].events[0].result,patch);
    expect(verifiedExistingLink(state,body)).toBe(false);
  }
  const state=linked(); state.tasks[0].version=3;
  expect(verifiedExistingLink(state,body)).toBe(false);
});
