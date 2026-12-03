// Disposable PostgreSQL only. This test never opens production or NXT.
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ sql:vi.fn() }));
vi.mock("./sql", () => ({default:mocks.sql}));
vi.mock("./prospectPledgeStatus", () => ({readProspectPledgeStatus:async()=>({})}));
import { readOutreachSavedBriefing } from "./outreachSavedBriefing";
import { prospectActivityCacheKey } from "./prospectActivityCacheKey";
const modulePath=process.env.OUTREACH_PGLITE_MODULE;
let pg;
describe.skipIf(!/^\/tmp\/[^\n]+\/dist\/index\.js$/.test(modulePath||""))("saved outreach briefing PostgreSQL reads",()=>{
  beforeAll(async()=>{
    const {PGlite}=await import(/* @vite-ignore */ modulePath);
    pg=new PGlite();
    await pg.exec(`CREATE TABLE portfolio_constituent_snapshots(workspace_user_id bigint,constituent_id text,summary_payload jsonb,last_refreshed_at timestamptz);
      CREATE TABLE blackbaud_constituent_summary_cache(workspace_user_id bigint,auth_user_id bigint,constituent_id text,cache_key text,payload jsonb,updated_at timestamptz);
      CREATE TABLE portfolio_giving_snapshots(workspace_user_id bigint,constituent_id text,payload jsonb,refreshed_at timestamptz,stale_after timestamptz);
      CREATE TABLE portfolio_activity_snapshots(workspace_user_id bigint,constituent_id text,origin text,kind text,record_id text,activity_date text,checked_at timestamptz,activity_details jsonb);`);
    mocks.sql.mockImplementation(async(parts,...values)=>{
      const text=parts.reduce((query,part,index)=>query+part+(index<values.length?`$${index+1}`:""),"");
      expect(text).not.toMatch(/INSERT|UPDATE|DELETE/);
      return (await pg.query(text,values)).rows;
    });
  });
  afterAll(async()=>{await pg?.close();});
  it("executes the saved-source SQL with scoped identities and bound activity details",async()=>{
    const input={workspaceUserId:8,authUserId:7,constituentId:"123",name:"Fictional Avery",origin:"https://app.test",now:new Date("2026-12-03T18:00:00Z")};
    const summary={constituentId:"123",mapped:{primaryBusinessRelationship:{organizationName:"Fictional Business"}}};
    await pg.query("INSERT INTO portfolio_constituent_snapshots VALUES($1,$2,$3,$4)",[8,"123",summary,"2026-12-02T12:00:00Z"]);
    await pg.query("INSERT INTO portfolio_giving_snapshots VALUES($1,$2,$3,$4,$5)",[8,"123",{mapped:{lifetimeGiving:{constituentId:"123",totalGiving:1000000}}},"2026-12-03T12:00:00Z","2026-12-04T12:00:00Z"]);
    const details={version:1,kind:"action",id:"909",date:"2026-11-20",checkedAt:"2026-12-03T12:00:00Z",summary:"Fictional scholarship meeting"};
    await pg.query("INSERT INTO portfolio_activity_snapshots VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[8,"123",input.origin,"action","909",details.date,details.checkedAt,details]);
    const cache={version:1,data:{id:"808",date:"2026-10-20",summary:"Old fictional action"},fetchedAt:"2026-12-01T12:00:00Z"};
    await pg.query("INSERT INTO blackbaud_constituent_summary_cache VALUES($1,$2,$3,$4,$5,$6)",[8,7,"123",prospectActivityCacheKey(input.origin,"123","action"),cache,"2026-12-01T12:00:00Z"]);
    const result=await readOutreachSavedBriefing(input);
    expect(result.incomplete).toBe(false);
    expect(result.sections.map(s=>s.key)).toEqual(["relationship","giving","action"]);
    expect(result.sections[1].text).toContain("$1,000,000.00");
    expect(result.sections[2].text).toContain("Fictional scholarship meeting");
    expect((await readOutreachSavedBriefing({...input,workspaceUserId:9})).sections).toEqual([]);
    expect((await readOutreachSavedBriefing({...input,constituentId:"999"})).sections).toEqual([]);
  });
});
