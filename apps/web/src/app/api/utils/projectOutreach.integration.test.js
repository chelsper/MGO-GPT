// Disposable PostgreSQL (Unix socket or in-memory PGlite). No production or NXT calls.
import { spawn } from "node:child_process";
import Papa from "papaparse";
import {
  beforeAll,
  beforeEach,
  afterAll,
  describe,
  it,
  expect,
  vi,
} from "vitest";
vi.mock("./sql", () => ({
  default: () => {
    throw new Error("Use the fictional test database");
  },
}));
import schema from "./projectOutreachSchema";
import { poolCalls, poolScope, openPoolCall, withPoolProgress } from "./poolCallAssignments";
import { createProjectOutreachStore } from "./projectOutreachStore";
import { readOutreachNxtReadiness } from "./projectOutreachReadiness";
import { readOutreachPriorities } from "./outreachPriorities";
import { readOutreachManagement } from "./outreachManagement";
import { listSnapshotKeys } from "./constituentListRefresh";
import { teamRows, teamCounts } from "@/utils/outreachManagement";
import { projectIdentity } from "@/utils/projectProspecting";
import {
  report,
  snapshot,
  settings,
  result,
} from "../../../../test/fixtures/projectOutreach";
const socket = process.env.PROJECT_OUTREACH_TEST_PG_SOCKET;
const pglitePath = process.env.OUTREACH_PGLITE_MODULE;
const usePglite = !socket && /^\/tmp\/[^\n]+\/dist\/index\.js$/.test(pglitePath || "");
let pg;
const enabled = /^\/(?:private\/)?tmp\/project-outreach-pg\.[A-Za-z0-9]+$/.test(
  socket || "",
) || usePglite;
const memoryRows = rows => rows.map(row => Object.fromEntries(Object.entries(row).map(([key,value]) =>
  [key, typeof value === "number" || typeof value === "bigint" ? String(value) : value])));
const literal = (v) =>
  Array.isArray(v)
    ? literal(`{${v.map((item) => JSON.stringify(String(item))).join(",")}}`)
    : v == null
      ? "NULL"
      : typeof v === "number" || typeof v === "boolean"
        ? String(v)
        : `'${String(v).replaceAll("'", "''")}'`;
const parse = (text) =>
  text.trim()
    ? Papa.parse(text.trim(), { header: true, skipEmptyLines: true }).data.map(
        (row) =>
          Object.fromEntries(
            Object.entries(row).map(([k, v]) => [
              k,
              v === ""
                ? null
                : v === "t"
                  ? true
                  : v === "f"
                    ? false
                    : ["data_configuration", "events", "settings", "payload", "result", "no_action_needed", "outreach_guidance", "manual_person", "removed", "details", "linked_action_ids"].includes(k)
                      ? JSON.parse(v)
                      : v,
            ]),
          ),
      )
    : [];
function run(statement) {
  return new Promise((resolve, reject) => {
    const child = spawn("/opt/homebrew/opt/postgresql@18/bin/psql", [
      "-Xq",
      "--csv",
      "--no-password",
      "-v",
      "ON_ERROR_STOP=1",
      "-h",
      socket,
      "-p",
      "55451",
      "-d",
      "postgres",
    ]);
    let out = "",
      error = "";
    child.stdout.on("data", (v) => (out += v));
    child.stderr.on("data", (v) => (error += v));
    child.on("error", reject);
    child.on("close", (code) =>
      code ? reject(new Error(error)) : resolve(out),
    );
    child.stdin.end(
      `SET search_path=outreach_fixture; SET TIME ZONE 'UTC';\n${statement}`,
    );
  });
}
const execute = async (text) => pg ? memoryRows((await pg.exec(text)).flatMap(result=>result.rows || [])) : parse(await run(text));
const prepare = (s, i = 0) => `PREPARE q${i} AS ${s.text};\n`;
const invoke = (s, i = 0) =>
  `EXECUTE q${i}${s.values.length ? `(${s.values.map(literal).join(",")})` : ""};\nDEALLOCATE q${i};\n`;
function db(parts, ...values) {
  const s =
    typeof parts === "string"
      ? { text: parts, values: values[0] || [] }
      : {
          text: parts.reduce(
            (q, p, i) => q + p + (i < values.length ? `$${i + 1}` : ""),
            "",
          ),
          values,
        };
  return {
    ...s,
    then: (resolve, reject) =>
      (pg ? pg.query(s.text,s.values).then(result=>memoryRows(result.rows)) : execute(s.values.length ? prepare(s) + invoke(s) : s.text)).then(
        resolve,
        reject,
      ),
  };
}
db.transaction = async (statements) => pg ? pg.transaction(async tx => {
  const results=[];
  for (const statement of statements) results.push(memoryRows((await tx.query(statement.text,statement.values)).rows));
  return results;
}) : (
    await run(
      `BEGIN ISOLATION LEVEL READ COMMITTED;\n${statements.map((s, i) => `${prepare(s, i)}\\echo __QUERY_${i}__\n${invoke(s, i)}`).join("\n")}COMMIT;`,
    )
  )
    .split(/__QUERY_\d+__\n/)
    .slice(1)
    .map(parse);
const store = createProjectOutreachStore(db);
const manager = {
  user: { id: 7, role: "admin" },
  report,
  origin: "https://app.test",
};
const caller = { ...manager, user: { id: 8, role: "mgo" } };
const state = {
  snapshot,
  identity: projectIdentity(snapshot, report.dataConfiguration),
  keys: { snapshot: "fixture-snapshot" },
};
const setup = () =>
  store.settings(manager, state, { settings, settingsVersion: 0 });
const assign = (
  people = [{ constituentId: "123", version: 0 }],
  extra = {},
  ctx = manager,
) =>
  store.assign(ctx, state, {
    people,
    assigneeId: 8,
    dueDate: "2026-12-31",
    settingsVersion: 1,
    snapshotAt: snapshot.generatedAt,
    ...extra,
  });
const record = async (patch = {}, ctx = caller, base = result) => {
  const [task] = await execute(
    "SELECT id,revision FROM project_outreach_tasks ORDER BY constituent_id LIMIT 1",
  );
  return store.record(
    ctx,
    state,
    {
      result: {
        ...base,
        taskId: task.id,
        version: Number(task.revision),
        ...patch,
      },
      settingsVersion: 1,
      snapshotAt: snapshot.generatedAt,
    },
    "2026-11-20",
  );
};
describe.skipIf(!enabled)("project outreach real PostgreSQL", () => {
  it("persists the caller's selected type without changing the default or reclassifying a draft", async () => {
    await setup();
    await assign();
    await expect(record({ interactionType: "Unknown" })).rejects.toThrow(/action type/);
    await record({ interactionType: "Cultivation" });
    const saved = await store.read(caller, state);
    expect(saved.settings.interactionType).toBe("Solicitation");
    expect(saved.tasks[0].events[0].result.interactionType).toBe("Cultivation");
    await store.settings(manager, state, { settings: { ...settings, interactionType: "Stewardship" }, settingsVersion: 1 });
    const draft = await store.event(caller, result.eventId);
    expect(draft.settings.interactionType).toBe("Stewardship");
    expect(draft.result.interactionType).toBe("Cultivation");
  });
  it("persists outcome confirmation without a false contact-preference acknowledgment", async () => {
    await setup();
    await assign();
    const {contactReviewed, ...newResult} = result;
    await record({outcomeConfirmed:true}, caller, newResult);
    const [event] = await execute("SELECT result FROM project_outreach_events");
    expect(event.result.outcomeConfirmed).toBe(true);
    expect(event.result.interactionType).toBe(settings.interactionType);
    expect(event.result).not.toHaveProperty("contactReviewed");
    const saved = await store.read(caller, state, "2026-11-20");
    expect(saved.tasks[0].events[0].result.outcomeConfirmed).toBe(true);
    expect(saved.tasks[0].events[0].confirmedAt).toBeNull();
    await execute("UPDATE project_outreach_events SET state='confirmed',action_id='909',updated_at='2026-12-09T19:34:00Z'");
    const confirmed = (await store.read(caller, state, "2026-11-20")).tasks[0].events[0];
    expect(new Date(confirmed.confirmedAt).toISOString()).toBe("2026-12-09T19:34:00.000Z");
  });
  beforeAll(async () => {
    if (usePglite) {
      const {PGlite} = await import(/* @vite-ignore */ pglitePath);
      pg = await PGlite.create();
    }
    await execute(`DROP SCHEMA IF EXISTS outreach_fixture CASCADE; CREATE SCHEMA outreach_fixture; SET search_path=outreach_fixture;
      CREATE TABLE users(id bigint PRIMARY KEY,role text,active boolean,name text,blackbaud_constituent_id text);
      CREATE TABLE blackbaud_connections(user_id bigint PRIMARY KEY,access_token text,refresh_token text,expires_at timestamptz);
      CREATE TABLE report_configurations(report_key text PRIMARY KEY,configuration_kind text,title text,active boolean,visibility text,specific_user_ids jsonb,data_configuration jsonb,updated_at timestamptz);
      CREATE TABLE report_snapshots_cache(report_key text PRIMARY KEY,payload jsonb);
      CREATE TABLE constituents(id bigint PRIMARY KEY, blackbaud_constituent_id text);
      CREATE TABLE prospect_pool(id bigint PRIMARY KEY,assigned_user_id bigint, assignment_status text DEFAULT 'active',
        blackbaud_constituent_id text,constituent_id bigint,prospect_name text,note text,email text,phone text,
        needs_contact_info boolean DEFAULT false,solicitor_requested boolean DEFAULT false,solicitor_assignment_sync_state text,
        mgogpt_disposition_value text,mgogpt_disposition_sync_state text,mgogpt_disposition_comment text,current_assignment_audit_id bigint,
        assignment_updated_by bigint,created_by bigint,assigned_at timestamptz,created_at timestamptz DEFAULT NOW(),updated_at timestamptz DEFAULT NOW());
      CREATE TABLE nxt_create_receipts(id bigserial PRIMARY KEY,owner_user_id bigint,kind text,payload jsonb,state text,remote_id text,verified_by_user_id bigint,verified_at timestamptz,updated_at timestamptz);`);
    await Promise.all([schema(db), schema(db)]);
  },30000);
  beforeEach(async () => {
    await execute(`TRUNCATE users,report_configurations,report_snapshots_cache,nxt_create_receipts,blackbaud_connections CASCADE;
      INSERT INTO users(id,role,active,name) VALUES(7,'admin',true,'Fictional Manager'),(8,'mgo',true,'Fictional Caller'),(9,'mgo',true,'Fictional Other'),(10,'executive',true,'Fictional Viewer');
      INSERT INTO report_configurations VALUES(${literal(report.key)},'constituent_list','Fictional calls',true,'specific_users','[7,8,9,10]',${literal(JSON.stringify(report.dataConfiguration))},${literal(report.revision)});
      INSERT INTO report_snapshots_cache VALUES('fixture-snapshot',${literal(JSON.stringify(snapshot))});`);
  });
  afterAll(async () => {
    await execute("DROP SCHEMA outreach_fixture CASCADE");
    await pg?.close();
  });
  describe("Prospect Pool calls", () => {
    const context = { ...caller, workspace: { workspaceUser: caller.user } };
    const read = () => poolCalls(context, db);
    beforeEach(async () => {
      await execute(`TRUNCATE prospect_pool, constituents;
        INSERT INTO constituents VALUES(1,'901');
        INSERT INTO prospect_pool(id,assigned_user_id,prospect_name,blackbaud_constituent_id,current_assignment_audit_id)
          VALUES(1,8,'Fictional Caller Test','123',44),(2,9,'Other','124',45),(3,8,'Archived','125',46);
        UPDATE prospect_pool SET solicitor_assignment_sync_state='success' WHERE id=3`);
    });
    it("shows only shared project membership, keeps drafts out of completion and never returns private notes", async () => {
      await setup();
      await assign();
      await record();
      const [config] = await db("SELECT data_configuration FROM report_configurations");
      const snapshotKey = listSnapshotKeys({key:report.key,dataConfiguration:config.data_configuration},manager.origin).snapshot;
      await db("INSERT INTO report_snapshots_cache VALUES($1,$2::jsonb)",[snapshotKey,JSON.stringify(snapshot)]);
      const team = () => readOutreachManagement({userId:7,origin:manager.origin,today:"2026-11-22"},db);
      await execute("INSERT INTO prospect_pool(id,assignment_status,prospect_name) VALUES(4,'pending','Fictional Pending')");
      const dashboard = await team();
      expect(dashboard.lists.map(l=>l.title)).toEqual(["Prospect Pool","Fictional calls"]);
      expect(dashboard.lists[1].callers.map(u=>u.id).sort()).toEqual([7,8,9]);
      const rows = teamRows(dashboard);
      expect(teamCounts(rows)).toMatchObject({all:5,unassigned:2,ready:2,review:1,done:0});
      expect(rows.find(r=>r.constituentId==="123")).toMatchObject({assignable:false,status:"review",draft:true});
      expect(JSON.stringify(dashboard)).not.toContain(result.notes);
      expect(JSON.stringify(dashboard)).not.toContain("555-0100");
      await execute("UPDATE report_configurations SET specific_user_ids='[8,9]'");
      expect((await team()).rows).toHaveLength(3);
      expect((await readOutreachManagement({userId:8,origin:manager.origin,today:"2026-11-22"},db)).rows).toEqual([]);
    });
    it("reassigns untouched calls only, with atomic revision and eligibility checks", async () => {
      await setup();
      const team = {...manager,teamAssignment:true};
      await assign([{constituentId:"123",version:0}],{},team);
      await expect(assign([{constituentId:"123",version:0}],{assigneeId:9},team)).rejects.toThrow(/changed/);
      await record();
      await expect(assign([{constituentId:"123",version:2},{constituentId:"456",version:0}],{assigneeId:9},team)).rejects.toThrow(/changed/);
      expect((await store.read(caller,state)).tasks).toMatchObject([{assigneeId:8,version:2}]);
      expect(await execute("SELECT id FROM nxt_create_receipts")).toEqual([]);
    });
    it("reads only current assignments, stores one draft, and blocks stale NXT claims after reassignment", async () => {
      const { tasks } = await read();
      expect(tasks).toHaveLength(1);
      const [task] = tasks;
      expect(task).toMatchObject({ constituentId:"123", events:[], stage:"not_started", version:1 });
      expect(await execute("SELECT * FROM project_outreach_tasks")).toEqual([]);
      const c = poolScope(context,task);
      await openPoolCall(c,db);
      await openPoolCall(c,db);
      const body = { result:{...result,taskId:task.id,version:1}, settingsVersion:1, snapshotAt:task.snapshotAt };
      await store.record(c,c.state,body,"2026-11-20");
      const saved = (await read()).tasks[0];
      expect(saved.events).toMatchObject([{ state:"draft", result:{ interactionType:"Qualification / Re-engagement" } }]);
      expect(saved.version).toBe(2);
      const visible = [{id:1,assigned_user_id:8}];
      const progress = await withPoolProgress(visible,context.origin,db);
      expect(progress[0].callProgress).toMatchObject({state:"draft",outcome:"reached"});
      expect(progress[0].callProgress).not.toHaveProperty("notes");
      const event = await store.event(c,result.eventId);
      await execute("UPDATE prospect_pool SET assigned_user_id=9 WHERE id=1");
      expect((await read()).tasks).toEqual([]);
      expect(await withPoolProgress(visible,context.origin,db)).toEqual(visible);
      await expect(store.claim(c,event,{})).rejects.toThrow(/changed/);
      await execute("UPDATE prospect_pool SET assigned_user_id=8,current_assignment_audit_id=99 WHERE id=1");
      expect((await read()).tasks[0].events).toEqual([]);
      await expect(store.claim(c,event,{})).rejects.toThrow(/changed/);
    });
    it("closes and reopens locally, and stops on conflicting identity or a help request", async () => {
      const [task] = (await read()).tasks;
      const c = poolScope(context,task);
      await openPoolCall(c,db);
      const body = { taskId:task.id, version:1, settingsVersion:1, snapshotAt:task.snapshotAt };
      await store.recentActionTarget(c,c.state,body);
      await store.closeWithoutAction(c,c.state,{ ...body, reason:"Duplicate outreach" });
      expect((await read()).tasks[0]).toMatchObject({stage:"complete",events:[],noActionNeeded:{reason:"Duplicate outreach"}});
      await store.reopen(c,c.state,{...body,version:2});
      expect((await read()).tasks[0].stage).toBe("not_started");
      await execute("UPDATE prospect_pool SET needs_contact_info=true WHERE id=1");
      await expect(store.recentActionTarget(c,c.state,{...body,version:3})).rejects.toThrow(/changed/);
      await execute("UPDATE prospect_pool SET needs_contact_info=false,constituent_id=1 WHERE id=1");
      expect((await read()).tasks[0].constituentId).toBeNull();
      expect(await execute("SELECT * FROM project_outreach_events")).toEqual([]);
    });
  });
  describe("app-only outreach roster",()=>{
    const checked={person:{constituentId:"789",name:"Fictional Morgan",lookupId:"00789",phones:["555-0102"],alternatePhones:[],emails:[],restrictions:[]},fingerprint:"a".repeat(64)};
    const addBody={constituentId:"789",fingerprint:checked.fingerprint,assigneeId:8,dueDate:"2026-12-31",settingsVersion:1,snapshotAt:snapshot.generatedAt,confirm:true};
    const add=(body={},ctx=manager)=>store.addPerson(ctx,state,{...addBody,...body},checked);
    const removal=async(operation="removePerson",extra={},ctx=manager)=>{
      const task=(await store.read(manager,state)).tasks.find(t=>t.constituentId==="789");
      const current=await store.read(manager,state);
      return store[operation](ctx,state,{taskId:task.id,version:task.version,settingsVersion:current.settingsVersion,snapshotAt:snapshot.generatedAt,reason:"Fictional duplicate outreach",...extra});
    };
    beforeEach(async()=>{await setup();});
    it("adds a verified person once, survives query refresh, and supports caller outcomes",async()=>{
      await add();
      let current=await store.read(caller,state);
      expect(current.manualPeople).toHaveLength(1);expect(current.settingsVersion).toBe(2);
      expect(current.tasks[0]).toMatchObject({constituentId:"789",manuallyAdded:true,inCurrentQuery:true,assigneeId:8,version:1});
      await expect(add()).rejects.toThrow(/changed/);
      await expect(add({settingsVersion:2})).rejects.toThrow(/changed/);
      const empty={...state,snapshot:{...snapshot,tableRows:[]},identity:{...state.identity,ids:[]}};
      expect((await store.read(caller,empty)).tasks[0].inCurrentQuery).toBe(true);
      await store.record(caller,empty,{result:{...result,taskId:current.tasks[0].id,version:1},snapshotAt:snapshot.generatedAt,settingsVersion:2},"2026-11-20");
      current=await store.read(caller,empty);expect(current.tasks[0].events).toHaveLength(1);
      expect((await execute("SELECT count(*) AS n FROM nxt_create_receipts"))[0].n).toBe("0");
    });
    it("soft removes and restores without losing outcomes, guidance or original assignment",async()=>{
      await add();
      await execute(`UPDATE project_outreach_tasks SET stage='follow_up',outreach_guidance='{"talkingPoints":"Fictional note"}';
        INSERT INTO project_outreach_events(id,task_id,actor_id,result,state,action_id)
          SELECT '${result.eventId}',id,8,'{}','confirmed','909' FROM project_outreach_tasks;`);
      await removal();
      const removed=(await store.read(manager,state));
      expect(removed.tasks[0]).toMatchObject({removed:{reason:"Fictional duplicate outreach"},inCurrentQuery:false,stage:"follow_up",version:2});
      expect(removed.manualPeople).toEqual([]);
      expect((await readOutreachPriorities({userId:8,origin:manager.origin,today:"2026-12-02"},db))[0].open).toBe(0);
      await expect(store.record(caller,state,{result:{...result,taskId:removed.tasks[0].id,eventId:"33333333-3333-4333-8333-333333333333",version:2},settingsVersion:3,snapshotAt:snapshot.generatedAt},"2026-11-20")).rejects.toThrow();
      await expect(assign([{constituentId:"789",version:2}],{settingsVersion:3})).rejects.toThrow();
      await removal("restorePerson");
      const restored=(await store.read(caller,state)).tasks[0];
      expect(restored).toMatchObject({removed:null,inCurrentQuery:true,stage:"follow_up",assigneeId:8,dueDate:"2026-12-31",guidance:{talkingPoints:"Fictional note"},version:3});
      expect(restored.events[0].actionId).toBe("909");
      expect((await execute("SELECT operation FROM project_outreach_audits ORDER BY id")).map(r=>r.operation)).toEqual(["settings","add_person","remove_person","restore_person"]);
    });
    it.each(["draft","processing","review"])("cannot hide a %s event",async status=>{
      await add();await execute(`INSERT INTO project_outreach_events(id,task_id,actor_id,result,state) SELECT '${result.eventId}',id,8,'{}','${status}' FROM project_outreach_tasks`);
      await expect(removal()).rejects.toThrow(/changed/);expect((await store.read(caller,state)).tasks[0].removed).toBeNull();
    });
    it.each([
      "UPDATE users SET active=false WHERE id=7",
      "UPDATE users SET role='mgo' WHERE id=7",
      "UPDATE users SET active=false WHERE id=8",
      "UPDATE report_configurations SET specific_user_ids='[8]'",
      "UPDATE report_configurations SET specific_user_ids='[7]'",
      "UPDATE report_configurations SET updated_at=NOW()",
      "UPDATE report_snapshots_cache SET payload='{}'",
    ])("rechecks access and source atomically: %s",async change=>{
      await execute(change);await expect(add()).rejects.toThrow();expect((await execute("SELECT * FROM project_outreach_tasks"))).toHaveLength(0);
    });
    it("blocks callers, foreign origins, changed identities and stale removals",async()=>{
      await expect(add({},caller)).rejects.toThrow(/cannot/);
      await expect(add({fingerprint:"changed"})).rejects.toThrow(/Review/);
      await expect(add({}, {...manager,origin:"https://other.test"})).rejects.toThrow();
      await add();await expect(removal("removePerson",{},caller)).rejects.toThrow(/cannot/);
      await expect(removal("removePerson",{reason:" "})).rejects.toThrow(/reason/);
      await expect(removal("removePerson",{version:0})).rejects.toThrow();
      await expect(removal("removePerson",{settingsVersion:1})).rejects.toThrow(/changed/);
    });
    it("rolls back addition and removal if auditing fails",async()=>{
      await execute("ALTER TABLE project_outreach_audits ADD CONSTRAINT deny_roster CHECK(operation NOT IN ('add_person','remove_person'))");
      try {await expect(add()).rejects.toThrow();expect((await store.read(manager,state)).tasks).toEqual([]);}
      finally {await execute("ALTER TABLE project_outreach_audits DROP CONSTRAINT deny_roster");}
      await add();await execute("ALTER TABLE project_outreach_audits ADD CONSTRAINT deny_roster CHECK(operation<>'remove_person')");
      try {await expect(removal()).rejects.toThrow();expect((await store.read(manager,state)).tasks[0]).toMatchObject({removed:null,version:1});}
      finally {await execute("ALTER TABLE project_outreach_audits DROP CONSTRAINT deny_roster");}
    });
    it("keeps removed query members removed after refresh and safely restores them",async()=>{
      await assign();const task=(await store.read(manager,state)).tasks[0];
      const body={taskId:task.id,version:1,settingsVersion:1,snapshotAt:snapshot.generatedAt,reason:"Not in this cycle"};
      await store.removePerson(manager,state,body);
      expect((await store.read(caller,state)).tasks[0].inCurrentQuery).toBe(false);
      const empty={...state,identity:{...state.identity,ids:[]}};
      await expect(store.restorePerson(manager,empty,{...body,version:2,settingsVersion:2})).rejects.toThrow();
      await store.restorePerson(manager,state,{...body,version:2,settingsVersion:2});
      expect((await store.read(caller,state)).tasks[0]).toMatchObject({removed:null,inCurrentQuery:true});
    });
    it("serializes duplicate additions and competing removal/outcome writes",async()=>{
      const additions=await Promise.allSettled([add(),add()]);
      expect(additions.filter(r=>r.status==="fulfilled")).toHaveLength(1);
      const task=(await store.read(caller,state)).tasks[0];
      const writes=await Promise.allSettled([
        store.removePerson(manager,state,{taskId:task.id,version:1,settingsVersion:2,snapshotAt:snapshot.generatedAt,reason:"Not this cycle"}),
        store.record(caller,state,{result:{...result,taskId:task.id,version:1},settingsVersion:2,snapshotAt:snapshot.generatedAt},"2026-11-20"),
      ]);
      expect(writes.filter(r=>r.status==="fulfilled")).toHaveLength(1);
      const current=(await store.read(caller,state)).tasks[0];
      expect(current.removed ? current.events.length===0 : current.events.length===1).toBe(true);
    });
  });
  describe("linking actions recorded directly in NXT", () => {
    let body, checked;
    beforeEach(async () => {
      await setup(); await assign();
      const [task] = await execute("SELECT id FROM project_outreach_tasks");
      body = {taskId:task.id,version:1,settingsVersion:1,snapshotAt:snapshot.generatedAt,actionId:"909",
        eventId:result.eventId,fingerprint:"a".repeat(64),outcome:"reached",stage:"complete",nextDate:"",confirm:true};
      checked = {fingerprint:body.fingerprint,action:{id:"909",constituentId:"123",actionDate:"2026-11-20",completedDate:"2026-11-20",
        category:"Phone Call",type:"Solicitation",summary:"Fictional call",description:"Fictional existing notes",fundraisers:["88"]}};
    });
    it("atomically saves a confirmed link, task progress and audit, without create receipts",async()=>{
      const {actionId, ...listBody}=body;
      await expect(store.recentActionTarget(caller,state,listBody)).resolves.toMatchObject({constituent_id:"123",linked_action_ids:[]});
      await expect(store.existingActionTarget(caller,state,body)).resolves.toMatchObject({constituent_id:"123"});
      expect((await execute("SELECT count(*) AS n FROM project_outreach_events"))[0].n).toBe("0");
      await store.linkExistingAction(caller,state,body,checked);
      await schema(db);
      const data=await store.read(caller,state),task=data.tasks[0];
      expect(task).toMatchObject({version:2,stage:"complete"});
      expect(task.events[0]).toMatchObject({id:body.eventId,actorId:8,state:"confirmed",actionId:"909",result:{source:"nxt_existing",notes:"Fictional existing notes",fingerprint:body.fingerprint}});
      expect((await execute("SELECT count(*) AS n FROM project_outreach_action_links"))[0].n).toBe("1");
      expect((await execute("SELECT count(*) AS n FROM nxt_create_receipts"))[0].n).toBe("0");
      expect((await execute("SELECT details FROM project_outreach_audits WHERE operation='nxt_existing_linked'"))[0].details).toMatchObject({eventId:body.eventId,actionId:"909",previousVersion:1});
      await expect(store.linkExistingAction(caller,state,body,checked)).rejects.toThrow();
    });
    it("keeps follow-up due in the app without opening unconfirmed NXT paperwork",async()=>{
      await store.linkExistingAction(caller,state,{...body,stage:"follow_up",nextDate:"2026-12-02"},checked);
      expect((await store.read(caller,state)).tasks[0]).toMatchObject({stage:"follow_up",dueDate:"2026-12-02",version:2});
      expect((await store.recentActionTarget(caller,state,{...body,version:2},["909","910"])).linked_action_ids).toEqual(["909"]);
    });
    it.each(["draft","processing","review"])("refuses to conceal a %s action from any recorder",async pending=>{
      await record();
      await execute(`UPDATE project_outreach_events SET state=${literal(pending)},actor_id=9; UPDATE project_outreach_tasks SET stage='follow_up'`);
      body.version=2;
      await expect(store.recentActionTarget(caller,state,body)).rejects.toThrow();
      await expect(store.existingActionTarget(caller,state,body)).rejects.toThrow();
      await expect(store.linkExistingAction(caller,state,body,checked)).rejects.toThrow();
      expect((await execute("SELECT count(*) AS n FROM project_outreach_action_links"))[0].n).toBe("0");
    });
    it.each([
      "UPDATE users SET active=false WHERE id=8",
      "UPDATE users SET role='executive' WHERE id=8",
      "UPDATE report_configurations SET specific_user_ids='[7,9]'",
      "UPDATE report_configurations SET updated_at=NOW()",
      "UPDATE report_configurations SET active=false",
      "UPDATE project_outreach_tasks SET assignee_id=9",
      "UPDATE project_outreach_tasks SET stage='complete'",
      "UPDATE project_outreach_tasks SET revision=2",
      "UPDATE project_outreach_tasks SET no_action_needed='{}'",
      "UPDATE project_outreach_projects SET revision=2",
      "DELETE FROM report_snapshots_cache",
    ])("rechecks persisted eligibility at commit: %s",async sql=>{
      await store.existingActionTarget(caller,state,body);
      await store.recentActionTarget(caller,state,body);
      await execute(sql);
      await expect(store.recentActionTarget(caller,state,body)).rejects.toThrow();
      await expect(store.existingActionTarget(caller,state,body)).rejects.toThrow();
      await expect(store.linkExistingAction(caller,state,body,checked)).rejects.toThrow();
      expect((await execute("SELECT count(*) AS n FROM project_outreach_events"))[0].n).toBe("0");
    });
    it("denies managers linking for another caller, cross-origin and wrong constituent",async()=>{
      await expect(store.recentActionTarget(manager,state,body)).rejects.toThrow();
      await expect(store.recentActionTarget({...caller,origin:"https://other.test"},state,body)).rejects.toThrow();
      await expect(store.recentActionTarget(caller,{...state,identity:{ids:["456"]}},body)).rejects.toThrow();
      await expect(store.existingActionTarget(manager,state,body)).rejects.toThrow();
      await expect(store.existingActionTarget({...caller,origin:"https://other.test"},state,body)).rejects.toThrow();
      await expect(store.linkExistingAction(caller,{...state,identity:{ids:["456"]}},body,checked)).rejects.toThrow();
      await expect(store.linkExistingAction(caller,state,body,{...checked,action:{...checked.action,constituentId:"456"}})).rejects.toThrow();
    });
    it("does not link an action already present on an app-created outcome",async()=>{
      await record({stage:"follow_up",nextDate:"2026-12-01"});
      await execute("UPDATE project_outreach_events SET state='confirmed',action_id='909'");
      expect((await store.recentActionTarget(caller,state,{...body,version:2},["909","910"])).linked_action_ids).toEqual(["909"]);
      await expect(store.existingActionTarget(caller,state,{...body,version:2})).rejects.toThrow();
    });
    it("rolls everything back if auditing fails",async()=>{
      await execute("ALTER TABLE project_outreach_audits ADD CONSTRAINT deny_link CHECK(operation<>'nxt_existing_linked')");
      try {
        await expect(store.linkExistingAction(caller,state,body,checked)).rejects.toThrow();
        expect((await store.read(caller,state)).tasks[0]).toMatchObject({version:1,stage:"not_started",events:[]});
        expect((await execute("SELECT count(*) AS n FROM project_outreach_action_links"))[0].n).toBe("0");
      } finally { await execute("ALTER TABLE project_outreach_audits DROP CONSTRAINT deny_link"); }
    });
    it("serializes duplicate submissions across tabs",async()=>{
      const attempts=await Promise.allSettled([store.linkExistingAction(caller,state,body,checked),store.linkExistingAction(caller,state,body,checked)]);
      expect(attempts.filter(a=>a.status==="fulfilled")).toHaveLength(1);
      expect((await execute("SELECT count(*) AS n FROM project_outreach_events"))[0].n).toBe("1");
    });
    it("prevents the same action being linked concurrently in different projects",async()=>{
      const otherManager={...manager,report:{...report,key:"list-other-outreach"}};
      const otherCaller={...otherManager,user:caller.user};
      await execute(`INSERT INTO report_configurations SELECT 'list-other-outreach',configuration_kind,title,active,visibility,specific_user_ids,data_configuration,updated_at FROM report_configurations`);
      await store.settings(otherManager,state,{settings,settingsVersion:0});
      await assign(undefined,{},otherManager);
      const otherTask=(await store.read(otherCaller,state)).tasks[0];
      const otherBody={...body,taskId:otherTask.id,eventId:"33333333-3333-4333-8333-333333333333"};
      const attempts=await Promise.allSettled([store.linkExistingAction(caller,state,body,checked),store.linkExistingAction(otherCaller,state,otherBody,checked)]);
      expect(attempts.filter(a=>a.status==="fulfilled")).toHaveLength(1);
      expect((await execute("SELECT count(*) AS n FROM project_outreach_events"))[0].n).toBe("1");
      expect((await execute("SELECT count(*) AS n FROM project_outreach_action_links"))[0].n).toBe("1");
    });
    it("masks action IDs already used in another project without returning its donor details",async()=>{
      const otherManager={...manager,report:{...report,key:"list-other-outreach"}};
      const otherCaller={...otherManager,user:caller.user};
      await execute(`INSERT INTO report_configurations SELECT 'list-other-outreach',configuration_kind,title,active,visibility,specific_user_ids,data_configuration,updated_at FROM report_configurations`);
      await store.settings(otherManager,state,{settings,settingsVersion:0});await assign(undefined,{},otherManager);
      const otherTask=(await store.read(otherCaller,state)).tasks[0];
      await store.linkExistingAction(otherCaller,state,{...body,taskId:otherTask.id},checked);
      const target=await store.recentActionTarget(caller,state,body,["909","910"]);
      expect(target.linked_action_ids).toEqual(["909"]);expect(target.project_key).toBe(report.key);
      expect((await store.recentActionTarget(caller,state,body,["910"])).linked_action_ids).toEqual([]);
      await store.settings({...otherManager,origin:"https://other.test"},state,{settings,settingsVersion:0});
      await execute("UPDATE project_outreach_action_links SET origin='https://other.test'; UPDATE project_outreach_tasks SET origin='https://other.test' WHERE project_key='list-other-outreach'");
      expect((await store.recentActionTarget(caller,state,body,["909"])).linked_action_ids).toEqual([]);
      expect((await execute("SELECT count(*) AS n FROM project_outreach_events"))[0].n).toBe("1");
    });
  });
  it("persists optional contact mappings with existing settings concurrency and manager access checks",async()=>{
    const extended={...state,snapshot:{...snapshot,headers:[...snapshot.headers,"Home phone","Preferred email","Business Phone 1 Phone Number","Business Email 1 Phone Number"],tableRows:snapshot.tableRows.map(row=>[...row,"904-555-0100","avery@example.test","904-555-0102","work@example.test"])}};
    await execute(`UPDATE report_snapshots_cache SET payload=${literal(JSON.stringify(extended.snapshot))}::jsonb WHERE report_key='fixture-snapshot'`);
    const body={settings:{...settings,alternatePhoneColumn:"Home phone",emailColumn:"Preferred email",additionalContacts:[
      {column:"Business Phone 1 Phone Number",type:"phone",label:"Business phone"},
      {column:"Business Email 1 Phone Number",type:"email",label:"Business email"},
    ]},settingsVersion:0};
    await expect(store.settings(caller,extended,body)).rejects.toThrow();
    await store.settings(manager,extended,body);
    expect((await store.read(caller,extended)).settings).toEqual(body.settings);
    await expect(store.settings(manager,extended,body)).rejects.toThrow();
    expect((await store.read(caller,extended)).settingsVersion).toBe(1);
  });
  it("reads personal priorities in an explicit read-only transaction without multiplying assignments by events", async () => {
    await setup();
    await assign([{constituentId:"123",version:0},{constituentId:"456",version:0}],{dueDate:"2026-11-22"});
    await record({stage:"follow_up",nextDate:"2026-11-21"});
    const [task] = await execute("SELECT id FROM project_outreach_tasks WHERE constituent_id='123'");
    await execute(`INSERT INTO project_outreach_events(id,task_id,actor_id,result,state) VALUES
      ('33333333-3333-4333-8333-333333333333',${literal(task.id)},8,'{}','review'),
      ('44444444-4444-4444-8444-444444444444',${literal(task.id)},9,'{}','draft')`);
    const readOnlyDb = (text,values) => execute(`BEGIN READ ONLY; ${prepare({text,values})}${invoke({text,values})} COMMIT;`);
    const context={userId:8,origin:caller.origin,today:"2026-11-22"};
    expect(await readOutreachPriorities(context,readOnlyDb)).toEqual([{
      key:report.key,open:2,overdue:1,today:1,upcoming:0,drafts:1,verification:1,
    }]);
    await execute(`UPDATE project_outreach_tasks SET assignee_id=9,stage='complete' WHERE id=${literal(task.id)}`);
    expect((await readOutreachPriorities(context,db))[0]).toMatchObject({open:1,overdue:0,today:1,drafts:1,verification:1});
    expect((await readOutreachPriorities({...context,userId:9},db))[0]).toMatchObject({open:0,overdue:0,today:0,drafts:1,verification:0});
  });
  it("isolates overview counts by app origin and preserves scheduled work when query membership changes", async () => {
    await setup();await assign();
    const context={userId:8,origin:caller.origin,today:"2026-11-22"};
    expect((await readOutreachPriorities(context,db))[0]).toMatchObject({open:1,upcoming:1});
    expect((await readOutreachPriorities({...context,origin:"https://other.test"},db))[0]).toMatchObject({open:0,upcoming:0});
    await execute("DELETE FROM report_snapshots_cache");
    expect((await readOutreachPriorities(context,db))[0]).toMatchObject({open:1,upcoming:1});
  });
  it("enforces persisted active caller role and explicit project access even for managers", async () => {
    await setup();await assign();
    const context={userId:8,origin:caller.origin,today:"2026-11-22"};
    expect(await readOutreachPriorities({...context,userId:10},db)).toEqual([]);
    await execute("UPDATE users SET role='executive' WHERE id=8");
    expect(await readOutreachPriorities(context,db)).toEqual([]);
    await execute("UPDATE users SET role='MGO, Executive',active=FALSE WHERE id=8");
    expect(await readOutreachPriorities(context,db)).toEqual([]);
    await execute("UPDATE users SET active=TRUE WHERE id=8; UPDATE report_configurations SET specific_user_ids='[8]'");
    expect(await readOutreachPriorities({...context,userId:7},db)).toEqual([]);
    expect((await readOutreachPriorities(context,db))[0].open).toBe(1);
    await execute("UPDATE report_configurations SET visibility='all_users'");
    expect(await readOutreachPriorities(context,db)).toEqual([]);
    await execute("UPDATE report_configurations SET visibility='specific_users',active=FALSE");
    expect(await readOutreachPriorities(context,db)).toEqual([]);
    await execute("UPDATE report_configurations SET active=TRUE,data_configuration='{}'");
    expect(await readOutreachPriorities(context,db)).toEqual([]);
  });
  it("includes explicit zero workload for a shared project without assignments", async () => {
    expect(await readOutreachPriorities({userId:8,origin:caller.origin,today:"2026-11-22"},db)).toEqual([{
      key:report.key,open:0,overdue:0,today:0,upcoming:0,drafts:0,verification:0,
    }]);
  });
  it("allows a shared administrator to preview another caller but denies unshared, inactive and ordinary viewers", async () => {
    await setup(); await assign();
    const context = { userId: 8, viewerId: 7, origin: caller.origin, today: "2026-11-22" };
    const readOnlyDb = (text, values) => execute(`BEGIN READ ONLY; ${prepare({text,values})}${invoke({text,values})} COMMIT;`);
    expect((await readOutreachPriorities(context, readOnlyDb))[0].open).toBe(1);
    expect(await readOutreachPriorities({ ...context, viewerId: 9 }, readOnlyDb)).toEqual([]);
    expect((await readOutreachPriorities({ ...context, viewerId: 10 }, readOnlyDb))[0].open).toBe(1);
    await execute("UPDATE report_configurations SET specific_user_ids='[8,9,10]'");
    expect(await readOutreachPriorities(context, readOnlyDb)).toEqual([]);
    await execute("UPDATE report_configurations SET specific_user_ids='[7,8,9,10]'; UPDATE users SET active=FALSE WHERE id=7");
    expect(await readOutreachPriorities(context, readOnlyDb)).toEqual([]);
    await execute("UPDATE users SET active=TRUE WHERE id=7; UPDATE users SET active=FALSE WHERE id=8");
    expect(await readOutreachPriorities(context, readOnlyDb)).toEqual([]);
  });
  it("reads connection flags only for authorized project callers, not the entire staff directory", async () => {
    await execute(`UPDATE users SET blackbaud_constituent_id='123' WHERE id=8;
      INSERT INTO blackbaud_connections VALUES(8,'fictional-access','fictional-refresh',NOW()+INTERVAL '1 hour'),(9,'fictional-access','fictional-refresh',NOW()-INTERVAL '1 hour');
      INSERT INTO users VALUES(11,'mgo',true,'Fictional unrelated','777');`);
    const own=await readOutreachNxtReadiness(caller,db);
    expect(own.state).toBe("saved");
    expect(own.callers).toEqual([{id:8,name:"Fictional Caller",connection:"saved",fundraiserMapped:true}]);
    // The persisted viewer role, not a supplied role hint, controls other callers' visibility.
    expect((await readOutreachNxtReadiness({...caller,user:{id:8,role:"admin"}},db)).callers).toEqual(own.callers);
    const all=await readOutreachNxtReadiness(manager,db);
    expect(all.callers.map(c=>c.id).sort()).toEqual([7,8,9]);
    expect(all.callers.find(c=>c.id===9)).toMatchObject({connection:"refresh_due",fundraiserMapped:false});
    expect(all.callers.find(c=>c.id===7).connection).toBe("not_connected");
    expect(JSON.stringify(all)).not.toContain("fictional-access");
    expect(JSON.stringify(all)).not.toContain("fictional-refresh");
    expect(JSON.stringify(all)).not.toContain("unrelated");
    await execute("UPDATE blackbaud_connections SET refresh_token=NULL WHERE user_id=9; UPDATE users SET active=FALSE WHERE id=8");
    const changed=await readOutreachNxtReadiness(manager,db);
    expect(changed.callers.map(c=>c.id).sort()).toEqual([7,9]);
    expect(changed.callers.find(c=>c.id===9).connection).toBe("reconnect");
    expect((await readOutreachNxtReadiness(caller,db)).callers).toEqual([]);
    await execute("UPDATE report_configurations SET specific_user_ids='[8,9]'");
    expect((await readOutreachNxtReadiness(manager,db)).callers).toEqual([]);
  });
  it("keeps local outcomes writable without any NXT connection or fundraiser mapping", async () => {
    await setup();
    await assign();
    const before=await store.read(caller,state);
    expect(before.nxtReadiness.callers).toEqual([{id:8,name:"Fictional Caller",connection:"not_connected",fundraiserMapped:false}]);
    await record();
    const after=await store.read(caller,state);
    expect(after.tasks[0].events).toHaveLength(1);
    expect(after.tasks[0].events[0].state).toBe("draft");
  });
  const disposition = async (operation = "closeWithoutAction", patch = {}, ctx = caller, source = state) => {
    const [task] = await execute("SELECT id,revision FROM project_outreach_tasks ORDER BY constituent_id LIMIT 1");
    return store[operation](ctx, source, {taskId:task.id,version:Number(task.revision),
      settingsVersion:1,snapshotAt:snapshot.generatedAt,
      ...(operation === "closeWithoutAction" ? {reason:"Handled by another team"} : {}), ...patch});
  };
  const guidance = {objective:"Arrange a visit",talkingPoints:"Coordinate with the stewardship team",nextStep:"Ask about availability"};
  const editGuidance = async (patch = {}, ctx = manager, source = state) => {
    const [task] = await execute("SELECT id,revision FROM project_outreach_tasks ORDER BY constituent_id LIMIT 1");
    return store.guidance(ctx,source,{taskId:task.id,version:Number(task.revision),guidance,
      settingsVersion:1,snapshotAt:snapshot.generatedAt,...patch});
  };
  const editInstructions = (patch = {}, ctx = manager, source = state) => store.instructions(ctx,source,{
    instructions:"  Purpose\nThank and listen.  ",settingsVersion:1,snapshotAt:snapshot.generatedAt,...patch});
  it("edits project instructions without altering other settings, assignments or outcomes", async () => {
    await setup(); await assign();
    await expect(editInstructions({},caller)).rejects.toThrow(/cannot change/);
    const before = (await store.read(caller,state)).tasks;
    await editInstructions();
    const current = await store.read(caller,state);
    expect(current.settings).toEqual({...settings,instructions:"Purpose\nThank and listen."});
    expect(current.settingsVersion).toBe(2);
    expect(current.tasks).toEqual(before);
    await expect(editInstructions()).rejects.toThrow(/changed/);
    await expect(record()).rejects.toThrow(/changed/);
    expect((await execute("SELECT details FROM project_outreach_audits WHERE operation='instructions'"))[0].details)
      .toMatchObject({previous:settings.instructions,instructions:"Purpose\nThank and listen."});
  });
  it("saves person guidance, retains it across source refresh and reassignment, and never mixes it into an outcome", async () => {
    await setup(); await assign();
    const before = (await store.read(caller,state)).tasks[0];
    expect(before.guidance).toBeNull();
    await editGuidance({guidance:{...guidance,objective:"  Arrange a visit  "}});
    let task = (await store.read(caller,state)).tasks[0];
    expect(task).toMatchObject({version:2,stage:before.stage,dueDate:before.dueDate,events:[],guidance:{...guidance,actorId:7,actorName:"Fictional Manager"}});
    await expect(record({version:1})).rejects.toThrow(/changed/);
    await record();
    await assign([{constituentId:"123",version:3}],{assigneeId:9});
    task = (await store.read(manager,{...state,snapshot:{...snapshot,tableRows:[]}})).tasks[0];
    expect(task.guidance).toMatchObject(guidance);
    expect(task.assigneeId).toBe(9);
    expect(task.events[0].result.notes).toBe(result.notes);
    expect(JSON.stringify(task.events)).not.toContain(guidance.objective);
  });
  it("allows intentional clearing with before/after audits and preserves no-action decisions", async () => {
    await setup(); await assign(); await disposition();
    const before = (await store.read(caller,state)).tasks[0];
    await editGuidance();
    await editGuidance({guidance:{objective:"",talkingPoints:"",nextStep:""}});
    const task = (await store.read(caller,state)).tasks[0];
    expect(task).toMatchObject({stage:"complete",noActionNeeded:before.noActionNeeded,dueDate:before.dueDate,events:[],version:4});
    expect(task.guidance.objective).toBe("");
    const audits = await execute("SELECT details FROM project_outreach_audits WHERE operation='guidance' ORDER BY id");
    expect(audits).toHaveLength(2);
    expect(audits[1].details.previous).toMatchObject(guidance);
    expect(audits[1].details.guidance).toMatchObject({objective:"",talkingPoints:"",nextStep:"",actorId:7});
  });
  it.each(["draft","processing","review","confirmed"])("does not change an existing %s NXT event while updating guidance", async status => {
    await setup(); await assign(); await record();
    await execute(`UPDATE project_outreach_events SET state=${literal(status)}`);
    const before = (await store.read(caller,state)).tasks[0];
    await editGuidance();
    const task = (await store.read(caller,state)).tasks[0];
    expect(task.events).toEqual(before.events);
    expect(task.stage).toBe(before.stage);
  });
  it("rejects forged editors, stale versions, wrong origin and missing source identities", async () => {
    await setup(); await assign();
    await expect(editGuidance({},caller)).rejects.toThrow(/cannot change/);
    for (const patch of [{version:0},{settingsVersion:2},{snapshotAt:"old"},{taskId:"not-a-uuid"}])
      await expect(editGuidance(patch)).rejects.toThrow(/changed/);
    await expect(editGuidance({},{...manager,origin:"https://other.test"})).rejects.toThrow(/changed/);
    await expect(editGuidance({},manager,{...state,identity:{ids:[],error:null}})).rejects.toThrow(/changed/);
    await expect(editGuidance({guidance:{...guidance,actorId:9}})).rejects.toThrow(/valid/);
    await expect(editInstructions({instructions:"a".repeat(2001)})).rejects.toThrow(/2,000/);
    await expect(editInstructions({snapshotAt:"old"})).rejects.toThrow(/changed/);
    expect((await store.read(caller,state)).tasks[0].guidance).toBeNull();
  });
  it.each([
    "UPDATE users SET active=false WHERE id=7",
    "UPDATE users SET role='mgo' WHERE id=7",
    "UPDATE report_configurations SET specific_user_ids='[8,9,10]'",
    "UPDATE report_configurations SET active=false",
    "UPDATE report_configurations SET updated_at=NOW()",
    "UPDATE report_snapshots_cache SET payload='{}'",
  ])("rechecks persisted manager access/source before any guidance write: %s", async change => {
    await setup(); await assign(); await execute(change);
    await expect(editGuidance()).rejects.toThrow(/changed/);
    await expect(editInstructions()).rejects.toThrow(/changed/);
  });
  it("serializes conflicting guidance/outcome saves and never accepts a stale overwrite", async () => {
    await setup(); await assign();
    const outcomes = await Promise.allSettled([editGuidance({version:1}),record({version:1})]);
    expect(outcomes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect((await store.read(caller,state)).tasks[0].version).toBe(2);
    await expect(editGuidance({version:1})).rejects.toThrow(/changed/);
  });
  it("rolls back guidance and project instructions when auditing fails", async () => {
    await setup(); await assign();
    await execute("ALTER TABLE project_outreach_audits ADD CONSTRAINT deny_guidance CHECK(operation NOT IN ('guidance','instructions'))");
    try { await expect(editGuidance()).rejects.toThrow(); await expect(editInstructions()).rejects.toThrow(); }
    finally { await execute("ALTER TABLE project_outreach_audits DROP CONSTRAINT deny_guidance"); }
    const current = await store.read(caller,state);
    expect(current.settingsVersion).toBe(1);
    expect(current.settings).toEqual(settings);
    expect(current.tasks[0]).toMatchObject({version:1,guidance:null});
  });
  it("adds guidance to existing tasks without rewriting them and preserves it on repeated startup", async () => {
    await setup(); await assign(); await disposition();
    const before = (await store.read(caller,state)).tasks[0];
    await execute("ALTER TABLE project_outreach_tasks DROP COLUMN outreach_guidance");
    await Promise.all([schema(db),schema(db)]);
    expect((await store.read(caller,state)).tasks[0]).toEqual(before);
    await editGuidance(); await schema(db);
    expect((await store.read(caller,state)).tasks[0].guidance).toMatchObject(guidance);
  });
  it("closes app-only, persists on refresh, audits who/why, then reopens without NXT events", async () => {
    await setup(); await assign();
    await disposition();
    let task = (await store.read(caller,state)).tasks[0];
    expect(task).toMatchObject({stage:"complete",version:2,noActionNeeded:{reason:"Handled by another team",actorId:8,actorName:"Fictional Caller",previousStage:"not_started"},events:[]});
    expect((await readOutreachPriorities({userId:8,origin:caller.origin,today:"2026-11-22"},db))[0]).toMatchObject({open:0,drafts:0,verification:0});
    await schema(db);
    expect((await store.read(caller,state)).tasks[0].noActionNeeded).toEqual(task.noActionNeeded);
    await expect(record()).rejects.toThrow(/changed/);
    await disposition("reopen");
    task = (await store.read(caller,state)).tasks[0];
    expect(task).toMatchObject({stage:"not_started",version:3,noActionNeeded:null,dueDate:"2026-12-31",events:[]});
    expect((await execute("SELECT operation,details FROM project_outreach_audits WHERE operation IN ('no_action_needed','reopen') ORDER BY id")))
      .toEqual([
        {operation:"no_action_needed",details:expect.objectContaining({disposition:expect.objectContaining({reason:"Handled by another team",actorId:8})})},
        {operation:"reopen",details:expect.objectContaining({disposition:expect.objectContaining({reason:"Handled by another team",actorId:8})})},
      ]);
    await record();
    expect((await store.read(caller,state)).tasks[0].events).toHaveLength(1);
  });
  it.each(["draft","processing","review"])("refuses closure when a previous %s NXT event exists, even for another actor", async pending => {
    await setup(); await assign(); await record({stage:"follow_up",nextDate:"2026-11-22"});
    await execute(`UPDATE project_outreach_events SET state=${literal(pending)},actor_id=9`);
    await expect(disposition()).rejects.toThrow(/changed/);
    expect((await store.read(caller,state)).tasks[0]).toMatchObject({stage:"follow_up",version:2,noActionNeeded:null});
  });
  it("retains confirmed earlier interactions and restores follow-up status when reopened", async () => {
    await setup(); await assign(); await record({stage:"follow_up",nextDate:"2026-11-22"});
    await execute("UPDATE project_outreach_events SET state='confirmed',action_id='909'");
    await disposition(); await disposition("reopen");
    const task = (await store.read(caller,state)).tasks[0];
    expect(task).toMatchObject({stage:"follow_up",dueDate:"2026-11-22",noActionNeeded:null});
    expect(task.events).toHaveLength(1);
    expect(task.events[0]).toMatchObject({state:"confirmed",actionId:"909"});
  });
  it("requires a reason and rejects other callers, manager impersonation, stale state, missing people and other origins", async () => {
    await setup(); await assign();
    for (const reason of ["", " ", "x".repeat(2001)]) await expect(disposition("closeWithoutAction",{reason})).rejects.toThrow(/why/);
    await expect(disposition("closeWithoutAction",{},manager)).rejects.toThrow(/changed/);
    await expect(disposition("closeWithoutAction",{},{...caller,user:{id:9,role:"mgo"}})).rejects.toThrow(/changed/);
    await expect(disposition("closeWithoutAction",{},{...caller,origin:"https://other.test"})).rejects.toThrow(/changed/);
    await expect(disposition("closeWithoutAction",{version:0})).rejects.toThrow(/changed/);
    await expect(disposition("closeWithoutAction",{settingsVersion:2})).rejects.toThrow(/changed/);
    await expect(disposition("closeWithoutAction",{snapshotAt:"old"})).rejects.toThrow(/changed/);
    await expect(disposition("closeWithoutAction",{},caller,{...state,identity:{ids:[],error:null}})).rejects.toThrow(/changed/);
    await expect(disposition("reopen")).rejects.toThrow(/changed/);
    await disposition();
    await expect(disposition()).rejects.toThrow(/changed/);
    await expect(disposition("reopen",{},manager)).rejects.toThrow(/changed/);
    await expect(disposition("reopen",{version:1})).rejects.toThrow(/changed/);
  });
  it.each([
    "UPDATE users SET active=false WHERE id=8",
    "UPDATE users SET role='executive' WHERE id=8",
    "UPDATE report_configurations SET specific_user_ids='[7]'",
    "UPDATE report_configurations SET active=false",
    "UPDATE report_configurations SET updated_at=NOW()",
    "UPDATE report_snapshots_cache SET payload='{}'",
    "UPDATE project_outreach_tasks SET assignee_id=9",
  ])("rechecks persisted authorization and source on disposition: %s", async change => {
    await setup(); await assign();
    await execute(change);
    await expect(disposition()).rejects.toThrow(/changed/);
  });
  it("serializes closure against a competing outcome and rejects stale retries", async () => {
    await setup(); await assign();
    const races = await Promise.allSettled([disposition("closeWithoutAction",{version:1}),record({version:1})]);
    expect(races.filter(item => item.status === "fulfilled")).toHaveLength(1);
    const task = (await store.read(caller,state)).tasks[0];
    expect(task.version).toBe(2);
    expect(task.noActionNeeded ? task.events.length === 0 : task.events.length === 1).toBe(true);
  });
  it("rolls back app-only closure when its audit cannot be saved", async () => {
    await setup(); await assign();
    await execute("ALTER TABLE project_outreach_audits ADD CONSTRAINT deny_disposition CHECK(operation<>'no_action_needed')");
    try { await expect(disposition()).rejects.toThrow(); }
    finally { await execute("ALTER TABLE project_outreach_audits DROP CONSTRAINT deny_disposition"); }
    expect((await store.read(caller,state)).tasks[0]).toMatchObject({stage:"not_started",version:1,noActionNeeded:null});
  });
  it("upgrades existing tasks additively and serializes duplicate closure and reopening requests", async () => {
    await setup(); await assign();
    await execute("ALTER TABLE project_outreach_tasks DROP COLUMN no_action_needed");
    await Promise.all([schema(db),schema(db)]);
    expect((await store.read(caller,state)).tasks[0]).toMatchObject({stage:"not_started",version:1,noActionNeeded:null});
    const closes = await Promise.allSettled([disposition("closeWithoutAction",{version:1}),disposition("closeWithoutAction",{version:1})]);
    expect(closes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    const reopens = await Promise.allSettled([disposition("reopen",{version:2}),disposition("reopen",{version:2})]);
    expect(reopens.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect((await execute("SELECT count(*) AS n FROM project_outreach_audits WHERE operation IN ('reopen','no_action_needed')"))[0].n).toBe("2");
  });
  it("sets up, assigns, records and retains history across refresh and reassignment", async () => {
    await setup();
    expect(Number((await assign()).changed)).toBe(1);
    await record();
    expect((await store.read(caller, state)).tasks[0].events).toHaveLength(1);
    await assign([{ constituentId: "123", version: 2 }], { assigneeId: 9 });
    const current = await store.read(manager, {
      ...state,
      snapshot: { ...snapshot, tableRows: [] },
    });
    expect(current.tasks[0]).toMatchObject({
      assigneeId: 9,
      stage: "complete",
      inCurrentQuery: false,
      version: 3,
    });
    expect(current.tasks[0].events).toHaveLength(1);
    expect(
      (await execute("SELECT count(*) AS n FROM project_outreach_audits"))[0].n,
    ).toBe("4");
  });
  it("serializes competing bulk assignments and settings changes", async () => {
    const configurations = await Promise.allSettled([setup(), setup()]);
    expect(configurations.filter((r) => r.status === "fulfilled")).toHaveLength(
      1,
    );
    const requests = await Promise.allSettled([assign(), assign()]);
    expect(requests.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(
      assign([
        { constituentId: "123", version: 0 },
        { constituentId: "456", version: 0 },
      ]),
    ).rejects.toThrow(/changed/);
    expect((await store.read(manager, state)).tasks).toHaveLength(1);
  });
  it("saves an exact outcome retry once and rejects edited or foreign retries", async () => {
    await setup();
    await assign();
    const [task] = await execute("SELECT id FROM project_outreach_tasks");
    const body = { ...result, taskId: task.id };
    await record(body);
    await record(body);
    await expect(record({ ...body, interactionType: "Other" })).rejects.toThrow(/changed/);
    await expect(record({ ...body, notes: "Changed" })).rejects.toThrow(
      /changed/,
    );
    await expect(
      record(body, { ...caller, user: { id: 9, role: "mgo" } }),
    ).rejects.toThrow(/changed/);
    expect(
      (await execute("SELECT count(*) AS n FROM project_outreach_events"))[0].n,
    ).toBe("1");
  });
  it.each([
    "UPDATE users SET active=false WHERE id=8",
    "UPDATE users SET role='executive' WHERE id=8",
    "UPDATE report_configurations SET specific_user_ids='[7]'",
    "UPDATE report_configurations SET active=false",
    "UPDATE report_configurations SET updated_at=NOW()",
    "UPDATE report_snapshots_cache SET payload='{}'",
  ])("rechecks concurrent permissions and snapshot: %s", async (change) => {
    await setup();
    await execute(change);
    await expect(assign()).rejects.toThrow(/changed/);
    expect(
      (await execute("SELECT count(*) AS n FROM project_outreach_tasks"))[0].n,
    ).toBe("0");
  });
  it("requires manager role AND explicit project access, supports existing aliases", async () => {
    await setup();
    await expect(assign(undefined, {}, caller)).rejects.toThrow(/cannot/);
    await execute("UPDATE report_configurations SET specific_user_ids='[8,9]'");
    await expect(assign()).rejects.toThrow(/changed/);
    await execute(
      "UPDATE report_configurations SET specific_user_ids='[7,8]';UPDATE users SET role='reviewer' WHERE id=7",
    );
    await assign(
      undefined,
      {},
      { ...manager, user: { id: 7, role: "reviewer" } },
    );
  });
  it("rejects unmapped people and wrong origins, and detects unavailable callers", async () => {
    await setup();
    await expect(
      assign([{ constituentId: "999", version: 0 }]),
    ).rejects.toThrow(/changed/);
    await expect(
      assign(undefined, {}, { ...manager, origin: "https://different.test" }),
    ).rejects.toThrow();
    await assign();
    await execute("UPDATE users SET role='executive' WHERE id=8");
    expect((await store.read(manager, state)).tasks[0].assigneeAvailable).toBe(
      false,
    );
  });
  it("allows only one NXT claim and recovers the matching receipt after lost local checkpoint", async () => {
    await setup();
    await assign();
    await record();
    let event = await store.event(caller, result.eventId);
    const payload = { constituent_id: "123", description: "unique" };
    const claims = await Promise.allSettled([
      store.claim(caller, event, payload),
      store.claim(caller, event, payload),
    ]);
    expect(claims.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(
      assign([{ constituentId: "123", version: 2 }], { assigneeId: 9 }),
    ).rejects.toThrow(/changed/);
    await execute(
      `INSERT INTO nxt_create_receipts(owner_user_id,kind,payload,state,remote_id) VALUES(8,'action',${literal(JSON.stringify(payload))},'created','909')`,
    );
    event = await store.event(caller, result.eventId);
    const receipt = await store.receipt(event);
    expect(receipt.remote_id).toBe("909");
    await store.confirm(caller, event, "909", receipt);
    expect((await store.event(caller, result.eventId)).state).toBe("confirmed");
    expect(
      (await execute("SELECT state FROM nxt_create_receipts"))[0].state,
    ).toBe("verified");
    await expect(
      store.event({ ...caller, user: { id: 9 } }, result.eventId),
    ).rejects.toThrow(/Only the person/);
  });
  it("does not verify a receipt with mismatched payload or a draft event", async () => {
    await setup();
    await assign();
    await record();
    let event = await store.event(caller, result.eventId);
    const payload = { constituent_id: "123" };
    const [receipt] = await execute(
      `INSERT INTO nxt_create_receipts(owner_user_id,kind,payload,state) VALUES(8,'action',${literal(JSON.stringify(payload))},'created') RETURNING *`,
    );
    await expect(
      store.confirm(caller, { ...event, payload }, "909", receipt),
    ).rejects.toThrow(/changed/);
    expect(
      (await execute("SELECT state FROM nxt_create_receipts"))[0].state,
    ).toBe("created");
    await store.claim(caller, event, payload);
    await store.hold(event.id);
    event = await store.event(caller, event.id);
    await expect(
      store.confirm(
        caller,
        { ...event, payload: { constituent_id: "456" } },
        "909",
        receipt,
      ),
    ).rejects.toThrow(/changed/);
    await store.confirm(caller, event, "909", receipt);
  });
  it("rolls back assignments when auditing fails and keeps startup idempotent", async () => {
    await setup();
    await execute(
      "ALTER TABLE project_outreach_audits ADD CONSTRAINT deny_assignment CHECK(operation<>'assign')",
    );
    try {
      await expect(assign()).rejects.toThrow();
    } finally {
      await execute(
        "ALTER TABLE project_outreach_audits DROP CONSTRAINT deny_assignment",
      );
    }
    expect((await store.read(manager, state)).tasks).toHaveLength(0);
    await schema(db);
    await assign();
  });
  it("reopens a proven unsent claim but never one with a matching durable receipt", async () => {
    await setup();
    await assign();
    await record();
    let event = await store.event(caller, result.eventId);
    const payload = { constituent_id: "123", description: "unique" };
    await store.claim(caller, event, payload);
    event = await store.event(caller, event.id);
    await store.unclaimUnsent(caller, event);
    expect((await store.event(caller, event.id)).state).toBe("draft");
    await store.claim(caller, event, payload);
    await execute(
      `INSERT INTO nxt_create_receipts(owner_user_id,kind,payload,state) VALUES(8,'action',${literal(JSON.stringify(payload))},'processing')`,
    );
    await expect(store.unclaimUnsent(caller, event)).rejects.toThrow(/changed/);
    expect((await store.event(caller, event.id)).state).toBe("processing");
  });
});
