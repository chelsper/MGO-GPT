// Disposable local Unix socket only. Never reads DATABASE_URL or contacts NXT.
import { execFileSync } from "node:child_process";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import Papa from "papaparse";
const fixture = vi.hoisted(() => ({ query: null }));
vi.mock("./sql", () => ({ default: (parts, ...values) => fixture.query(parts, values) }));
import { ensurePipelineNxtSource, readPipelineNxtSource, claimPipelineNxtSource, savePipelineNxtSource, savePipelineNxtNames } from "./pipelineNxtSourceStore";
const socket = process.env.PIPELINE_TEST_PG_SOCKET;
const enabled = /^\/(?:private\/)?tmp\/pipeline-change-pg\.[A-Za-z0-9]+$/.test(socket || "");
const token = "01010101-0101-4101-8101-010101010101";
const other = "02020202-0202-4202-8202-020202020202";
function execute(query) {
  const output = execFileSync("/opt/homebrew/opt/postgresql@18/bin/psql", ["-X", "--no-password", "-q", "--csv", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", "55443", "-d", "postgres"], {
    input: `SET search_path = pipeline_nxt_fixture;\n${query}`, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  return output.trim() ? Papa.parse(output.trim(), { header: true }).data.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) =>
    [key, value === "" ? null : ["run", "published_rows", "published_meta", "native_pending"].includes(key) ? JSON.parse(value) : value]))) : [];
}
const literal = value => value == null ? "NULL" : typeof value === "number" ? String(value) : `'${String(value).replaceAll("'", "''")}'`;
describe.skipIf(!enabled)("NXT pipeline snapshot PostgreSQL publication", () => {
  beforeAll(async () => {
    fixture.query = async (parts, values) => execute(parts.reduce((query, part, index) => query + part + (index < values.length ? literal(values[index]) : ""), ""));
    execute("DROP SCHEMA IF EXISTS pipeline_nxt_fixture CASCADE; CREATE SCHEMA pipeline_nxt_fixture;");
    await ensurePipelineNxtSource();
  });
  beforeEach(() => execute("TRUNCATE pipeline_nxt_source; INSERT INTO pipeline_nxt_source(id,published_rows,published_at) VALUES (1,'[{\"id\":\"old\"}]', NOW() - INTERVAL '1 day');"));
  it("permits one worker only, checkpoints progress, and publishes atomically", async () => {
    expect(await claimPipelineNxtSource(1, token, "start")).toBeTruthy();
    expect(await claimPipelineNxtSource(1, other, "start")).toBeNull();
    expect(await savePipelineNxtSource(token, { status: "running", offset: 250 }, null)).toBe(true);
    let state = await readPipelineNxtSource(); expect(state.rows).toEqual([{ id: "old" }]); expect(state.run.offset).toBe(250);
    expect(await claimPipelineNxtSource(1, other, "continue")).toBeTruthy();
    expect(await savePipelineNxtSource(other, { status: "complete", fetched: 1 }, [{ id: "new" }])).toBe(true);
    state = await readPipelineNxtSource(); expect(state.rows).toEqual([{ id: "new" }]); expect(state.run.status).toBe("complete");
    expect(await claimPipelineNxtSource(1, token, "start")).toBeNull();
  });
  it("does not resume another actor's scan; an explicit restart preserves the published report", async () => {
    await claimPipelineNxtSource(1, token, "start"); await savePipelineNxtSource(token, { status: "running", offset: 250 }, null);
    expect(await claimPipelineNxtSource(2, other, "continue")).toBeNull();
    expect(await claimPipelineNxtSource(2, other, "start")).toBeNull();
    expect((await claimPipelineNxtSource(2, other, "restart")).run).toBeNull();
    expect((await readPipelineNxtSource()).rows).toEqual([{ id: "old" }]);
  });
  it("fences expired workers and prevents an old response from replacing a newer turn", async () => {
    await claimPipelineNxtSource(1, token, "start");
    execute("UPDATE pipeline_nxt_source SET lease_until = NOW() - INTERVAL '1 second'");
    expect(await savePipelineNxtSource(token, { status: "complete" }, [{ id: "wrong" }])).toBe(false);
    await claimPipelineNxtSource(1, other, "restart");
    expect(await savePipelineNxtSource(token, { status: "complete" }, [{ id: "wrong" }])).toBe(false);
    expect((await readPipelineNxtSource()).rows).toEqual([{ id: "old" }]);
  });
  it("enforces saved cooldowns even when a different manager attempts a restart", async () => {
    await claimPipelineNxtSource(1, token, "start");
    await savePipelineNxtSource(token, { status: "paused", retryAt: "2099-01-01T00:00:00Z" }, null);
    expect(await claimPipelineNxtSource(1, other, "continue")).toBeNull();
    expect(await claimPipelineNxtSource(2, other, "restart")).toBeNull();
  });
  it("allows a verified empty source and does not treat an interrupted turn as an empty source", async () => {
    await claimPipelineNxtSource(1, token, "start");
    await savePipelineNxtSource(token, { status: "complete", fetched: 0 }, []);
    const state = await readPipelineNxtSource(); expect(state.rows).toEqual([]); expect(state.published_at).toBeTruthy();
  });
  it("migrates existing snapshots without losing the saved report", async () => {
    execute("ALTER TABLE pipeline_nxt_source DROP COLUMN published_meta");
    await ensurePipelineNxtSource(); await ensurePipelineNxtSource();
    const state = await readPipelineNxtSource();
    expect(state.published_meta).toBeNull(); expect(state.rows).toEqual([{ id: "old" }]);
  });
  it("publishes checkpoints atomically and keeps them across failed turns and full restarts", async () => {
    const meta = { version: 1, watermark: "2026-12-07T12:00:00Z", actorId: "1" };
    await claimPipelineNxtSource(1, token, "start");
    await savePipelineNxtSource(token, { status: "complete", publicationMeta: meta }, [{ id: "new" }]);
    expect((await readPipelineNxtSource()).published_meta).toEqual(meta);
    execute("UPDATE pipeline_nxt_source SET published_at=NOW()-INTERVAL '1 day'");
    await claimPipelineNxtSource(1, other, "start");
    await savePipelineNxtSource(other, { status: "paused" }, null);
    expect((await readPipelineNxtSource()).published_meta).toEqual(meta);
    expect((await claimPipelineNxtSource(2, token, "full")).run).toBeNull();
    execute("UPDATE pipeline_nxt_source SET lease_until=NOW()-INTERVAL '1 second'");
    expect(await savePipelineNxtSource(token, { status: "complete", publicationMeta: { watermark: "wrong" } }, [])).toBe(false);
    expect((await readPipelineNxtSource()).published_meta).toEqual(meta);
    expect((await readPipelineNxtSource()).rows).toEqual([{ id: "new" }]);
  });
  it("enriches names only for the same published source without renewing financial freshness", async () => {
    const meta = { version: 1, actorId: "1", watermark: "2026-12-07T12:00:00Z" };
    const run = { status: "running", phase: "names", opportunitiesPublished: true, publicationMeta: meta };
    await claimPipelineNxtSource(1, token, "start");
    await savePipelineNxtSource(token, run, [{ id: "new", constituent_name: "Name updating", estimated_amount: 100 }]);
    const first = await readPipelineNxtSource();
    expect(await claimPipelineNxtSource(2, other, "continue")).toBeNull();
    await claimPipelineNxtSource(1, other, "continue");
    expect(await savePipelineNxtNames(other, { ...run, publicationMeta: { ...meta, actorId: "2" } }, [])).toBe(false);
    expect(await savePipelineNxtNames(other, { ...run, status: "complete" }, [{ id: "new", constituent_name: "Fictional Name", estimated_amount: 100 }])).toBe(true);
    const after = await readPipelineNxtSource();
    expect(after.published_at).toBe(first.published_at); expect(after.published_meta).toEqual(first.published_meta);
    expect(after.rows[0]).toMatchObject({ constituent_name: "Fictional Name", estimated_amount: 100 });
    expect(await savePipelineNxtNames(token, run, [])).toBe(false);
  });
});
