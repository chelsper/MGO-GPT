import { beforeEach, it, expect, vi } from "vitest";
import { GET, POST } from "./route";
import { teamFixture } from "../../../../../test/fixtures/teamOutreach";
const mocks = vi.hoisted(() => ({ read:vi.fn(), workspace:vi.fn(), list:vi.fn(), assign:vi.fn() }));
vi.mock("@/app/api/utils/poolCallAssignments", () => ({poolWorkspace:mocks.workspace}));
vi.mock("@/app/api/utils/outreachManagement", () => ({readOutreachManagement:mocks.read}));
vi.mock("@/app/api/utils/projectOutreachStore", () => ({createProjectOutreachStore:()=>({assign:mocks.assign})}));
vi.mock("@/app/api/utils/projectProspectingTags", () => ({projectTagSnapshot:async()=>({})}));
vi.mock("@/app/api/utils/constituentListContext",async original=>({...await original(), listContext:mocks.list}));
const manager = {user:{id:7,role:"advancement_services"},origin:"https://app.test"};
const data = teamFixture();
const req = () => new Request(manager.origin+"/api/project-outreach/manager");
const post = (extra={},origin=manager.origin) => POST(new Request(req().url,{method:"POST",
  headers:{"content-type":"application/json",origin},body:JSON.stringify({
    confirm:true, project:data.lists[1].key, revision:"v1", dueDate:"2099-04-01",
    assigneeId:8, people:[{constituentId:"123",version:0}], settingsVersion:1,
    snapshotAt:data.lists[1].snapshotAt, ...extra,
  })}));
beforeEach(()=>{
  vi.clearAllMocks();
  mocks.workspace.mockResolvedValue(manager);
  mocks.read.mockResolvedValue(data);
  mocks.list.mockResolvedValue({...manager,report:data.lists[1]});
  mocks.assign.mockResolvedValue({changed:1});
});
it("reads only for a manager in their own workspace and rechecks before returning names",async()=>{
  const response=await GET(req());
  expect(await response.json()).toEqual(data);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(mocks.workspace).toHaveBeenCalledWith(expect.any(Request),true);
  mocks.workspace.mockResolvedValueOnce(manager).mockResolvedValueOnce({user:{id:9,role:"admin"}});
  expect((await GET(req())).status).toBe(403);
});
it.each(["mgo","executive","inactive"])("refuses %s accounts before loading the roster or assigning calls",async role=>{
  mocks.workspace.mockResolvedValue({user:{id:7,role}});
  expect((await GET(req())).status).toBe(403);
  expect((await post()).status).toBe(403);
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.assign).not.toHaveBeenCalled();
});
it("requires explicit same-origin confirmation for an accessible project with current settings",async()=>{
  for (const extra of [{project:"prospect-pool"},{revision:"old"},{confirm:false},{dueDate:"2000-01-02"},{operation:"submit"}])
    expect((await post(extra)).status).toBeGreaterThanOrEqual(400);
  expect((await post({},"https://other.test")).status).toBe(403);
  expect(mocks.assign).not.toHaveBeenCalled();
  expect(await (await post()).json()).toEqual({changed:1});
  expect(mocks.assign).toHaveBeenCalledWith(expect.objectContaining({teamAssignment:true}),{},expect.objectContaining({assigneeId:8}));
});
