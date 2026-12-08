// @vitest-environment node
// In-memory PostgreSQL only: no DATABASE_URL, donor data, or NXT requests.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ db: null }));
vi.mock("./sql", () => ({ default: (...args) => fixture.db(...args) }));
import { claimPipelineChange, completePipelineChange, copySnapshot, getPipelineReceipt, loadPipelineCopies } from "./pipelineOpportunityStore";
import { readPipelineFundingSummary } from "./pipelineFundingSummary";
import { ensurePipelineNxtSource } from "./pipelineNxtSourceStore";
import { claimNativeChange, completeNativeChange } from "./pipelineNativeStore";
const modulePath = process.env.CAMPAIGN_PGLITE_MODULE;
describe.skipIf(!modulePath)("funding gift atomic PostgreSQL receipt", () => {
  let pg;
  const next = { title: "Fictional scholarship", purpose: "Education", current_stage: "Funded", opportunity_status: "Closed – Gift Secured",
    estimated_amount: 500, ask_date: null, expected_date: null, closed_amount: 250, close_date: "2026-12-02" };
  const gift = { id: "555", constituentId: "100", date: "2026-12-02", amount: 500, appliedAmount: 250, type: "PledgePayment", fund: "Scholarship" };
  const receipt = async () => ({ id: "a303c1f0-b129-4acb-9004-cd4825e685cf", opportunity_id: "1", nxt_id: "900", constituent_id: "100", actor_id: 10,
    operation: "edit", patch: { status: "Funded", funded_amount: { value: 250 }, funded_date: "2026-12-02T00:00:00Z" }, before_remote: { status: "Solicitation" },
    copies: copySnapshot(await loadPipelineCopies("1")), funding_gift: gift });
  beforeAll(async () => {
    if (!modulePath.startsWith("/tmp/") || !modulePath.endsWith("/dist/index.js")) throw new Error("Use isolated /tmp PGlite runtime");
    const { PGlite } = await import(/* @vite-ignore */ modulePath); pg = await PGlite.create();
    fixture.db = async (parts, ...values) => (await pg.query(parts.reduce((s, part, i) => s + part + (i < values.length ? `$${i + 1}` : ""), ""), values)).rows;
    const schema = readFileSync("src/app/api/utils/ensureAppSchema.js", "utf8");
    await pg.exec(`CREATE TABLE users(id BIGINT PRIMARY KEY, blackbaud_summary_cache JSONB, blackbaud_summary_cache_key TEXT, blackbaud_summary_cached_at TIMESTAMPTZ);
      CREATE TABLE constituents(id BIGINT PRIMARY KEY, blackbaud_constituent_id TEXT);
      CREATE TABLE prospects(id BIGINT PRIMARY KEY, user_id BIGINT, constituent_id BIGINT, blackbaud_constituent_id TEXT, status TEXT, ask_amount NUMERIC, closed_amount NUMERIC, close_date DATE);
      CREATE TABLE prospect_opportunities(id BIGINT PRIMARY KEY, prospect_id BIGINT, constituent_id BIGINT, blackbaud_opportunity_id TEXT, shared_opportunity_key TEXT,
        title TEXT, purpose TEXT, current_stage TEXT, opportunity_status TEXT, estimated_amount NUMERIC, ask_date DATE, expected_date DATE, closed_amount NUMERIC, close_date DATE,
        updated_at TIMESTAMPTZ, nxt_checked_at TIMESTAMPTZ, nxt_retry_after TIMESTAMPTZ, pipeline_change_id UUID);
      CREATE TABLE portfolio_constituent_snapshots(id BIGINT PRIMARY KEY, constituent_id TEXT, workspace_user_id BIGINT, stale_after TIMESTAMPTZ);
      ${schema.match(/CREATE TABLE IF NOT EXISTS opportunity_change_receipts \([\s\S]*?\n      \)/)[0]};
      ${schema.match(/CREATE TABLE IF NOT EXISTS prospect_opportunity_gift_links \([\s\S]*?\n      \)/)[0]};
      ALTER TABLE prospect_opportunity_gift_links ALTER COLUMN prospect_opportunity_id DROP NOT NULL;
      ALTER TABLE prospect_opportunity_gift_links ADD COLUMN blackbaud_constituent_id TEXT, ADD COLUMN workspace_user_id BIGINT;
      CREATE UNIQUE INDEX pending_nxt ON opportunity_change_receipts(nxt_id) WHERE state = 'pending';`);
    await ensurePipelineNxtSource();
  }, 30000);
  afterAll(async () => { await pg?.close(); });
  beforeEach(async () => {
    await pg.exec(`TRUNCATE users, constituents, prospects, prospect_opportunities, opportunity_change_receipts, prospect_opportunity_gift_links, pipeline_native_changes, pipeline_nxt_source;
      INSERT INTO pipeline_nxt_source(id) VALUES(1);
      INSERT INTO users(id,blackbaud_summary_cache) VALUES(10,'{}'),(20,'{}');
      INSERT INTO prospects(id,user_id,blackbaud_constituent_id,status) VALUES(1,10,'100','Active'),(2,20,'100','Active');
      INSERT INTO prospect_opportunities(id,prospect_id,blackbaud_opportunity_id,shared_opportunity_key,title,current_stage,opportunity_status,estimated_amount,updated_at)
        VALUES(1,1,'900','shared','Original','Solicitation','Active',500,'2026-12-01'),(2,2,NULL,'shared','Original','Solicitation','Active',500,'2026-12-01');`);
  });
  it("keeps native funding gift history readable after the opportunity gains portfolio copies", async () => {
    const source = { id: "nxt:900", blackbaud_opportunity_id: "900", blackbaud_constituent_id: "100", title: "Original" };
    await pg.exec("DELETE FROM prospect_opportunities");
    await fixture.db`UPDATE pipeline_nxt_source SET published_rows=${JSON.stringify([source])}::jsonb, published_at=NOW()`;
    const change = { id: "b303c1f0-b129-4acb-9004-cd4825e685cf", nxt_id: "900", constituent_id: "100", actor_id: 10,
      operation: "edit", patch: { status: "Funded", funded_amount: { value: 250 }, funded_date: "2026-12-02T00:00:00Z" },
      before_remote: { status: "Cultivation" }, source_row: source, funding_gift: gift };
    await claimNativeChange(change); await completeNativeChange(change, { ...source, ...next });
    await pg.exec("INSERT INTO prospect_opportunities(id,prospect_id,blackbaud_opportunity_id,title,current_stage,opportunity_status,closed_amount,close_date) VALUES(1,1,'900','Fictional scholarship','Funded','Funded',250,'2026-12-02')");
    const summary = await readPipelineFundingSummary("1", { db: fixture.db });
    expect(summary.gifts).toMatchObject([{ id: "555", amount: 500, appliedAmount: 250, needsReview: false }]);
    expect(summary.confirmation.state).toBe("unverified");
    const nativeLinks = await fixture.db`SELECT DISTINCT nxt_id AS blackbaud_opportunity_id, constituent_id AS blackbaud_constituent_id,
      funding_gift->>'id' AS blackbaud_gift_id FROM pipeline_native_changes
      WHERE state='complete' AND funding_gift IS NOT NULL AND nxt_id=ANY(${["900"]}::text[])
        AND funding_gift->>'constituentId'=constituent_id ORDER BY blackbaud_opportunity_id,blackbaud_constituent_id,blackbaud_gift_id LIMIT 20001`;
    expect(nativeLinks).toEqual([{ blackbaud_opportunity_id: "900", blackbaud_constituent_id: "100", blackbaud_gift_id: "555" }]);
  });
  it("persists gift intent before funding, then links every workspace and completes atomically", async () => {
    const change = await receipt(); await claimPipelineChange(change);
    const saved = await getPipelineReceipt(change.id); expect(saved.funding_gift).toEqual(gift); expect(saved.state).toBe("pending");
    expect((await pg.query("SELECT * FROM prospect_opportunity_gift_links")).rows).toHaveLength(0);
    await completePipelineChange(saved, next);
    const links = (await pg.query("SELECT prospect_opportunity_id,blackbaud_gift_id,applied_amount,nxt_sync_state FROM prospect_opportunity_gift_links ORDER BY prospect_opportunity_id")).rows;
    expect(links).toHaveLength(2);
    expect(links.every(link => link.blackbaud_gift_id === "555" && link.applied_amount === "250" && link.nxt_sync_state === "manual_required")).toBe(true);
    expect((await getPipelineReceipt(change.id)).state).toBe("complete");
    await expect(completePipelineChange(saved, next)).rejects.toThrow(/held for reconciliation/);
    expect((await pg.query("SELECT * FROM prospect_opportunity_gift_links")).rows).toHaveLength(2);
  });
  it("rolls back funded fields and keeps the selection pending if linking fails, then safely recovers", async () => {
    const change = await receipt(); await claimPipelineChange(change);
    await pg.exec("ALTER TABLE prospect_opportunity_gift_links ADD CONSTRAINT test_failure CHECK (applied_amount < 1)");
    await expect(completePipelineChange(change, next)).rejects.toThrow();
    expect((await pg.query("SELECT title,pipeline_change_id FROM prospect_opportunities")).rows.every(row => row.title === "Original" && row.pipeline_change_id === change.id)).toBe(true);
    expect((await getPipelineReceipt(change.id)).state).toBe("pending");
    await pg.exec("ALTER TABLE prospect_opportunity_gift_links DROP CONSTRAINT test_failure");
    await completePipelineChange(await getPipelineReceipt(change.id), next);
    expect((await getPipelineReceipt(change.id)).state).toBe("complete");
    expect((await pg.query("SELECT * FROM prospect_opportunity_gift_links")).rows).toHaveLength(2);
  });
  it("leaves historical receipts without a gift compatible and does not invent links", async () => {
    const change = { ...await receipt(), funding_gift: null }; await claimPipelineChange(change);
    await completePipelineChange(await getPipelineReceipt(change.id), next);
    expect((await getPipelineReceipt(change.id)).state).toBe("complete");
    expect((await pg.query("SELECT * FROM prospect_opportunity_gift_links")).rows).toHaveLength(0);
  });
  it("preserves existing gift history while updating the chosen gift once per linked copy", async () => {
    await pg.exec("INSERT INTO prospect_opportunity_gift_links(prospect_opportunity_id,blackbaud_gift_id,applied_amount,created_by) VALUES(1,'555',100,10),(1,'444',50,10)");
    const change = await receipt(); await claimPipelineChange(change); await completePipelineChange(change, next);
    const links = (await pg.query("SELECT blackbaud_gift_id,applied_amount FROM prospect_opportunity_gift_links")).rows;
    expect(links).toHaveLength(3); expect(links.find(link => link.blackbaud_gift_id === "444").applied_amount).toBe("50");
    expect(links.filter(link => link.blackbaud_gift_id === "555").every(link => link.applied_amount === "250")).toBe(true);
  });
  it("reads the actual funded receipt and collapses its two workspace gift links into one summary", async () => {
    const change = await receipt(); await claimPipelineChange(change);
    const pending = await readPipelineFundingSummary("1", { db: fixture.db });
    expect(pending.confirmation.state).toBe("pending"); expect(pending.pendingFunding.gift.id).toBe("555"); expect(pending.gifts).toEqual([]);
    await completePipelineChange(await getPipelineReceipt(change.id), next);
    const summary = await readPipelineFundingSummary("1", { db: fixture.db });
    expect(summary.confirmation.state).toBe("confirmed"); expect(summary.gifts).toHaveLength(1);
    expect(summary.gifts[0]).toMatchObject({ id: "555", amount: 500, appliedAmount: 250, selectedForFunding: true });
    const snapshot = await pg.query("SELECT * FROM opportunity_change_receipts");
    await readPipelineFundingSummary("1", { db: fixture.db });
    expect((await pg.query("SELECT * FROM opportunity_change_receipts")).rows).toEqual(snapshot.rows);
  });
  it("keeps standalone gift links scoped to the same constituent and linked workspaces", async () => {
    await pg.exec(`INSERT INTO prospect_opportunity_gift_links(blackbaud_opportunity_id,blackbaud_constituent_id,workspace_user_id,blackbaud_gift_id,gift_amount,applied_amount)
      VALUES('900','100',10,'555',500,250),('900','100',20,'555',500.00,250.00),('900','100',99,'888',999,999),('900','200',10,'777',999,999);`);
    const summary = await readPipelineFundingSummary("1", { db: fixture.db });
    expect(summary.gifts).toHaveLength(1); expect(summary.gifts[0]).toMatchObject({ id: "555", appliedAmount: 250 });
    expect(summary.confirmation.state).toBe("not_funded");
  });
  it("holds conflicting linked amounts for review instead of choosing or summing them", async () => {
    const change = await receipt(); await claimPipelineChange(change); await completePipelineChange(change, next);
    await pg.exec("UPDATE prospect_opportunity_gift_links SET applied_amount=400 WHERE prospect_opportunity_id=2");
    expect((await readPipelineFundingSummary("1", { db: fixture.db })).gifts).toEqual([{ id: "555", needsReview: true }]);
  });
});
