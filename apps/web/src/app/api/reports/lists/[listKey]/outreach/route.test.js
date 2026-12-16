import { beforeEach, describe, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  state: vi.fn(),
  submit: vi.fn(),
  existing: vi.fn(),
  recent: vi.fn(),
  pool: vi.fn(), readPool: vi.fn(), openPool: vi.fn(),
  searchPeople: vi.fn(), checkPerson: vi.fn(),
  store: { read: vi.fn(), settings: vi.fn(), assign: vi.fn(), record: vi.fn(), closeWithoutAction: vi.fn(), reopen: vi.fn(), instructions: vi.fn(), guidance: vi.fn(), addPerson:vi.fn(),removePerson:vi.fn(),restorePerson:vi.fn() },
}));
vi.mock("@/app/api/utils/constituentListContext", async (original) => ({
  ...(await original()),
  listContext: mocks.context,
}));
vi.mock("@/app/api/utils/projectProspectingTags", () => ({
  projectTagSnapshot: mocks.state,
}));
vi.mock("@/app/api/utils/projectOutreachStore", () => ({
  createProjectOutreachStore: () => mocks.store,
}));
vi.mock("@/app/api/utils/projectOutreachActions", () => ({
  submitOutreachAction: mocks.submit,
}));
vi.mock("@/app/api/utils/projectOutreachPeople",()=>({searchOutreachPeople:mocks.searchPeople,checkOutreachPerson:mocks.checkPerson}));
import { GET, POST } from "./route";
vi.mock("@/app/api/utils/poolCallAssignments", async original => ({
  ...await original(), poolWorkspace: mocks.pool, poolCalls: mocks.readPool, openPoolCall: mocks.openPool,
}));
vi.mock("@/app/api/utils/projectOutreachExistingAction", () => ({ existingOutreachAction: mocks.existing, recentOutreachActions: mocks.recent }));
const params = { params: { listKey: "list-fictional-outreach" } };
const request = (body, origin = "https://app.test") =>
  new Request(
    "https://app.test/api/reports/lists/list-fictional-outreach/outreach",
    {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ revision: "r1", ...body }),
    },
  );
beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({
    user: { id: 8, role: "mgo" },
    report: { revision: "r1" },
  });
  mocks.state.mockResolvedValue({});
  mocks.store.read.mockResolvedValue({ tasks: [] });
  mocks.submit.mockResolvedValue({ state: "confirmed" });
  mocks.existing.mockResolvedValue({ action: { id: "909" } });
  mocks.recent.mockResolvedValue({actions:[]});
});
describe("outreach endpoint boundaries", () => {
  it("binds pool outcomes to the exact current card, rejecting roster changes, stale versions and unassigned records", async () => {
    const task = { id:"11111111-1111-4111-8111-111111111111", version:3, revision:"pool3", snapshotAt:"2026-12-01T00:00:00Z",
      assigneeId:8, constituentId:"123", inCurrentQuery:true, assigneeAvailable:true };
    const context = { user:{id:8,role:"mgo"},origin:"https://app.test" };
    mocks.pool.mockResolvedValue(context);
    mocks.readPool.mockResolvedValue({tasks:[task]});
    mocks.store.closeWithoutAction.mockResolvedValue({id:task.id});
    const body = { operation:"closeWithoutAction", taskId:task.id,version:3,settingsVersion:1,revision:"pool3",snapshotAt:task.snapshotAt,reason:"Duplicate outreach" };
    const poolPost = patch => POST(new Request("https://app.test/api/reports/lists/prospect-pool/outreach?assignment="+task.id,
      { method:"POST",headers:{origin:"https://app.test","content-type":"application/json"},body:JSON.stringify({...body,...patch}) }),
      {params:{listKey:"prospect-pool"}});
    for (const patch of [{version:1},{revision:"stale"},{taskId:"other"},{operation:"assign"},{assigneeId:9}])
      expect((await poolPost(patch)).status).toBeGreaterThanOrEqual(400);
    mocks.readPool.mockResolvedValueOnce({tasks:[]});
    expect((await poolPost({})).status).toBe(409);
    expect(mocks.openPool).not.toHaveBeenCalled();
    expect((await poolPost({})).status).toBe(200);
    expect(mocks.store.closeWithoutAction).toHaveBeenCalledTimes(1);
    expect(mocks.store.closeWithoutAction).toHaveBeenCalledWith(expect.objectContaining({pool:task}),
      expect.objectContaining({identity:{ids:["123"]}}),body,expect.any(String));
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it.each(["searchPeople","checkPerson","addPerson","removePerson","restorePerson"])("restricts %s to managers before any lookup or mutation",async operation=>{
    expect((await POST(request({operation}),params)).status).toBe(403);
    expect(mocks.searchPeople).not.toHaveBeenCalled();expect(mocks.checkPerson).not.toHaveBeenCalled();
    expect(mocks.store.addPerson).not.toHaveBeenCalled();expect(mocks.store.removePerson).not.toHaveBeenCalled();expect(mocks.store.restorePerson).not.toHaveBeenCalled();
  });
  it("rechecks access after search and refuses adding if it was revoked",async()=>{
    const manager={user:{id:7,role:"admin"},report:{revision:"r1"}};
    mocks.context.mockResolvedValue(manager);mocks.searchPeople.mockResolvedValue({people:[]});
    expect((await POST(request({operation:"searchPeople",query:"Avery"}),params)).status).toBe(200);
    mocks.context.mockResolvedValueOnce(manager).mockRejectedValueOnce(Object.assign(new Error("Access revoked"),{status:403}));
    mocks.checkPerson.mockResolvedValue({person:{constituentId:"123"},fingerprint:"a".repeat(64)});
    expect((await POST(request({operation:"addPerson",constituentId:"123",confirm:true}),params)).status).toBe(403);
    expect(mocks.store.addPerson).not.toHaveBeenCalled();
  });
  it("adds only server-verified identity with explicit confirmation, without creating NXT actions",async()=>{
    mocks.context.mockResolvedValue({user:{id:7,role:"admin"},report:{revision:"r1"}});
    const checked={person:{constituentId:"123"},fingerprint:"a".repeat(64)};
    mocks.checkPerson.mockResolvedValue(checked);mocks.store.addPerson.mockResolvedValue({id:"task"});
    expect((await POST(request({operation:"addPerson",constituentId:"123"}),params)).status).toBe(400);
    expect(mocks.checkPerson).not.toHaveBeenCalled();
    expect((await POST(request({operation:"addPerson",constituentId:"123",confirm:true,name:"forged"}),params)).status).toBe(400);
    expect((await POST(request({operation:"addPerson",constituentId:"123",confirm:true}),params)).status).toBe(200);
    expect(mocks.store.addPerson).toHaveBeenCalledWith(expect.anything(),{},expect.objectContaining({constituentId:"123"}),checked);
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("requires an authorized, same-origin, revision-checked request for the recent picker",async()=>{
    const response=await POST(request({operation:"recentActions"}),params);
    expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.recent).toHaveBeenCalledWith(expect.anything(),{},mocks.store,expect.objectContaining({operation:"recentActions"}),expect.any(String));
    mocks.recent.mockClear();
    for(const patch of [{constituentId:"456"},{userId:9},{actionId:"909"},{limit:500},{revision:"stale"}])
      expect((await POST(request({operation:"recentActions",...patch}),params)).status).toBeGreaterThanOrEqual(400);
    expect((await POST(request({operation:"recentActions"},"https://other.test"),params)).status).toBe(403);
    mocks.context.mockResolvedValue({user:{id:8,role:"executive"},report:{revision:"r1"}});
    expect((await POST(request({operation:"recentActions"}),params)).status).toBe(403);
    expect(mocks.recent).not.toHaveBeenCalled();expect(mocks.existing).not.toHaveBeenCalled();expect(mocks.submit).not.toHaveBeenCalled();
  });
  it.each(["checkExisting", "linkExisting"])("routes %s separately with strict access and input boundaries",async operation=>{
    expect((await POST(request({operation}),params)).status).toBe(200);
    expect(mocks.existing).toHaveBeenCalledWith(expect.anything(),{},mocks.store,expect.objectContaining({operation}),expect.any(String),operation==="linkExisting");
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.recent).not.toHaveBeenCalled();
    mocks.existing.mockClear();
    for(const patch of [{actorId:99},{notes:"forged"},{revision:"stale"},{payload:{}}])
      expect((await POST(request({operation,...patch}),params)).status).toBeGreaterThanOrEqual(400);
    expect((await POST(request({operation},"https://other.test"),params)).status).toBe(403);
    mocks.context.mockResolvedValue({user:{id:8,role:"executive"},report:{revision:"r1"}});
    expect((await POST(request({operation}),params)).status).toBe(403);
    expect(mocks.existing).not.toHaveBeenCalled();
  });
  it("reads saved results without NXT and rechecks authorization", async () => {
    const response = await GET(new Request("https://app.test"), params);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.context).toHaveBeenCalledTimes(2);
    expect(mocks.submit).not.toHaveBeenCalled();
    mocks.context
      .mockResolvedValueOnce({ report: { revision: "r1" } })
      .mockResolvedValueOnce({ report: { revision: "r2" } });
    expect((await GET(new Request("https://app.test"), params)).status).toBe(
      409,
    );
  });
  it.each([401, 403, 404])("preserves access refusal %s", async (status) => {
    mocks.context.mockRejectedValue(
      Object.assign(new Error("Denied"), { status }),
    );
    expect((await GET(new Request("https://app.test"), params)).status).toBe(
      status,
    );
    expect((await POST(request({ operation: "assign" }), params)).status).toBe(
      status,
    );
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("rejects cross-origin, missing origin, bad content type, roles and oversized requests", async () => {
    for (const origin of ["", "https://other.test"])
      expect((await POST(request({}, origin), params)).status).toBe(403);
    expect(
      (
        await POST(
          new Request("https://app.test", {
            method: "POST",
            headers: { origin: "https://app.test" },
            body: "{}",
          }),
          params,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await POST(
          request({ operation: "record", result: "x".repeat(20001) }),
          params,
        )
      ).status,
    ).toBe(413);
    mocks.context.mockResolvedValue({
      user: { role: "executive" },
      report: { revision: "r1" },
    });
    expect((await POST(request({ operation: "record" }), params)).status).toBe(
      403,
    );
  });
  it("requires exact operation keys, revision and explicit NXT submission", async () => {
    expect(
      (await POST(request({ operation: "submit", eventId: "e" }), params))
        .status,
    ).toBe(400);
    expect(
      (
        await POST(
          request({ operation: "submit", confirm: true, extra: true }),
          params,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await POST(
          request({ operation: "submit", confirm: true, revision: "old" }),
          params,
        )
      ).status,
    ).toBe(409);
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(
      (
        await POST(
          request({ operation: "submit", confirm: true, eventId: "e" }),
          params,
        )
      ).status,
    ).toBe(200);
    mocks.submit.mockResolvedValue({ state: "review" });
    expect(
      (await POST(request({ operation: "verify", eventId: "e" }), params))
        .status,
    ).toBe(202);
  });
  it.each(["settings", "assign", "record", "closeWithoutAction", "reopen"])(
    "never calls NXT for local %s",
    async (operation) => {
      mocks.store[operation].mockResolvedValue({ id: "saved" });
      expect((await POST(request({ operation }), params)).status).toBe(200);
      expect(mocks.store[operation]).toHaveBeenCalled();
      expect(mocks.submit).not.toHaveBeenCalled();
    },
  );
  it("redacts unexpected provider and database error details", async () => {
    mocks.store.read.mockRejectedValue(new Error("secret connection"));
    const response = await GET(new Request("https://app.test"), params);
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("secret");
  });
  it.each(["instructions", "guidance"])("limits %s to managers and never dispatches NXT", async operation => {
    expect((await POST(request({operation}),params)).status).toBe(403);
    expect(mocks.store[operation]).not.toHaveBeenCalled();
    mocks.context.mockResolvedValue({user:{id:7,role:"advancement_services"},report:{revision:"r1"}});
    mocks.store[operation].mockResolvedValue({id:"saved"});
    expect((await POST(request({operation}),params)).status).toBe(200);
    expect(mocks.submit).not.toHaveBeenCalled();
    expect((await POST(request({operation,actorId:99}),params)).status).toBe(400);
    expect((await POST(request({operation},"https://other.test"),params)).status).toBe(403);
  });
});
