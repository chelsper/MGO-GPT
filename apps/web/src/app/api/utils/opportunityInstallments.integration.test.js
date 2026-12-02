// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: () => { throw new Error("Live SQL forbidden"); } }));
import { readOpportunityInstallments, saveOpportunityInstallment, OPPORTUNITY_INSTALLMENTS_KEY } from "./opportunityInstallments";
import { publishRevenueState, readRevenueState } from "./fyRevenueGoals";
import { BUDGET_PLEDGE_CACHE_KEY } from "./fyBudgetPledges";
const modulePath = process.env.CAMPAIGN_PGLITE_MODULE;
const suite = modulePath ? describe : describe.skip;
suite("opportunity installments in isolated PostgreSQL", () => {
  let pg, db;
  const now = new Date("2026-12-02T17:00:00Z"), period = { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" };
  beforeAll(async () => {
    if (!modulePath?.startsWith("/tmp/") || !modulePath.endsWith("/dist/index.js")) throw new Error("Use isolated /tmp PGlite runtime");
    const { PGlite } = await import(/* @vite-ignore */ modulePath); pg = await PGlite.create();
    await pg.exec(`CREATE TABLE report_snapshots_cache(report_key TEXT PRIMARY KEY,payload JSONB NOT NULL,updated_at TIMESTAMPTZ DEFAULT NOW());
      CREATE TABLE users(id BIGINT PRIMARY KEY,name TEXT);
      CREATE TABLE constituents(id BIGINT PRIMARY KEY,name TEXT,blackbaud_constituent_id TEXT);
      CREATE TABLE prospects(id BIGINT PRIMARY KEY,user_id BIGINT,status TEXT,prospect_name TEXT,blackbaud_constituent_id TEXT,constituent_id BIGINT);
      CREATE TABLE prospect_opportunities(id BIGINT PRIMARY KEY,prospect_id BIGINT,constituent_id BIGINT,title TEXT,current_stage TEXT,opportunity_status TEXT,
        estimated_amount NUMERIC,closed_amount NUMERIC,expected_date DATE,close_date DATE,blackbaud_opportunity_id TEXT,shared_opportunity_key TEXT,
        joint_mgo_user_ids JSONB,updated_at TIMESTAMPTZ,nxt_checked_at TIMESTAMPTZ,pipeline_change_id TEXT);
      CREATE TABLE prospect_opportunity_gift_links(id BIGSERIAL PRIMARY KEY,prospect_opportunity_id BIGINT,blackbaud_opportunity_id TEXT,blackbaud_gift_id TEXT);
      INSERT INTO users VALUES(7,'Fictional Manager');
      INSERT INTO prospects VALUES(1,7,'Active','Fictional Donor','100',NULL);
      INSERT INTO prospect_opportunities(id,prospect_id,title,current_stage,opportunity_status,estimated_amount,expected_date,blackbaud_opportunity_id)
        VALUES(1,1,'Fictional scholarship','Solicitation','Active',10000,'2027-05-01','900');`);
    db = async (strings, ...params) => (await pg.query(strings.reduce((s, part, i) => s + part + (i < params.length ? `$${i + 1}` : ""), ""), params)).rows;
    await publishRevenueState(null, { revision: "pledge-one", snapshot: { period, rows: [], refreshedAt: "2026-12-02T12:00:00Z" } }, db, BUDGET_PLEDGE_CACHE_KEY);
  }, 30000);
  afterAll(async () => { await pg?.close(); });
  it("persists exactly one concurrent save with CAS, without altering the opportunity or pledge source", async () => {
    const view = await readOpportunityInstallments({ db, now, opportunityId: "1" });
    const args = { db, now, user: { id: 7, name: "Fictional Manager" }, revision: view.revision,
      input: { opportunityId: "1", opportunityVersion: view.editor.version, amount: "123.45", include: true, confirmed: true, reason: "Annual plan" } };
    const before = await readRevenueState(db, BUDGET_PLEDGE_CACHE_KEY);
    const attempts = await Promise.allSettled([saveOpportunityInstallment(args), saveOpportunityInstallment(args)]);
    expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(attempts.find(result => result.status === "rejected").reason.status).toBe(409);
    expect((await readOpportunityInstallments({ db, now })).totalCents).toBe(12345);
    expect(await readRevenueState(db, BUDGET_PLEDGE_CACHE_KEY)).toEqual(before);
    expect((await pg.query("SELECT current_stage,estimated_amount FROM prospect_opportunities")).rows[0]).toMatchObject({ current_stage: "Solicitation", estimated_amount: "10000" });
    expect((await readRevenueState(db, OPPORTUNITY_INSTALLMENTS_KEY)).history).toHaveLength(1);
  });
  it("reads actual linked gifts and excludes overlap after the saved pledge source changes", async () => {
    await pg.exec("INSERT INTO prospect_opportunity_gift_links(prospect_opportunity_id,blackbaud_opportunity_id,blackbaud_gift_id) VALUES(1,'900','777')");
    await publishRevenueState("pledge-one", { revision: "pledge-two", snapshot: { period, rows: [{ giftId: "777" }], refreshedAt: "2026-12-02T13:00:00Z" } }, db, BUDGET_PLEDGE_CACHE_KEY);
    const view = await readOpportunityInstallments({ db, now, opportunityId: "1" });
    expect(view.totalCents).toBe(0); expect(view.entries[0].issue).toContain("already appears");
    const result = await saveOpportunityInstallment({ db, now, user: { id: 7 }, revision: view.revision,
      input: { opportunityId: "1", opportunityVersion: view.editor.version, amount: "123.45", include: false, confirmed: false, reason: "In pledge source now" } });
    expect(result.entries).toEqual([]); expect(result.totalCents).toBe(0);
  });
});
