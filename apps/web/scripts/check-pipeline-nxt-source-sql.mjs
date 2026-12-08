// Embedded PostgreSQL alternative for hosts unable to start a disposable server.
// Supply a temporary PGlite installation; no application/production DB is opened.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const runtime = process.env.PIPELINE_PGLITE_MODULE;
assert(/^\/private\/tmp\/[^\n]+\/node_modules\/@electric-sql\/pglite\/dist\/index.js$/.test(runtime || ""), "Use a disposable PGlite installation under /private/tmp");
const { PGlite } = await import(pathToFileURL(runtime).href);
const pg = new PGlite();
const db = async (parts, ...values) => {
  const query = parts.reduce((text, part, index) => text + part + (index < values.length ? `$${index + 1}` : ""), "");
  return (await pg.query(query, values)).rows;
};
const code = (await readFile(new URL("../src/app/api/utils/pipelineNxtSourceStore.js", import.meta.url), "utf8"))
  .replace(/^import sql from "\.\/sql";\n/, "").replaceAll("export async function", "async function");
const { ensurePipelineNxtSource, readPipelineNxtSource, claimPipelineNxtSource, savePipelineNxtSource, savePipelineNxtNames, savedPipelineConstituentNames } =
  new Function("sql", `${code}\nreturn {ensurePipelineNxtSource,readPipelineNxtSource,claimPipelineNxtSource,savePipelineNxtSource,savePipelineNxtNames,savedPipelineConstituentNames};`)(db);
const token = "01010101-0101-4101-8101-010101010101", other = "02020202-0202-4202-8202-020202020202";
try {
  await ensurePipelineNxtSource(); await ensurePipelineNxtSource();
  await pg.exec("UPDATE pipeline_nxt_source SET published_rows='[{\"id\":\"old\"}]', published_at=NOW()-INTERVAL '1 day'");
  await pg.exec("ALTER TABLE pipeline_nxt_source DROP COLUMN published_meta");
  await ensurePipelineNxtSource(); await ensurePipelineNxtSource();
  assert.deepEqual((await readPipelineNxtSource()).rows, [{id:"old"}]);
  assert.equal((await readPipelineNxtSource()).published_meta, null);
  assert(await claimPipelineNxtSource(1, token, "start"));
  assert.equal(await claimPipelineNxtSource(1, other, "start"), null);
  assert(await savePipelineNxtSource(token, {status:"running",offset:250}, null));
  assert.deepEqual((await readPipelineNxtSource()).rows, [{id:"old"}]);
  assert.equal(await claimPipelineNxtSource(2, other, "continue"), null);
  assert.equal(await claimPipelineNxtSource(2, other, "start"), null);
  assert(await claimPipelineNxtSource(1, other, "continue"));
  const meta = {version:1,actorId:"1",watermark:"2026-12-07T12:00:00Z"};
  assert(await savePipelineNxtSource(other, {status:"complete",fetched:1,publicationMeta:meta}, [{id:"new"}]));
  let state = await readPipelineNxtSource();
  assert.deepEqual(state.rows,[{id:"new"}]);assert.equal(state.run.status,"complete");
  assert.deepEqual(state.published_meta,meta);
  assert.equal(await claimPipelineNxtSource(1, token, "start"), null);
  console.log("PASS: idempotent schema, single-worker lease, actor ownership, checkpointing, complete publication, start floor");
  assert(await claimPipelineNxtSource(2, token, "restart"));
  await pg.exec("UPDATE pipeline_nxt_source SET lease_until=NOW()-INTERVAL '1 second'");
  assert.equal(await savePipelineNxtSource(token, {status:"complete"}, [{id:"wrong"}]), false);
  assert(await claimPipelineNxtSource(2, other, "restart"));
  assert.equal(await savePipelineNxtSource(token, {status:"complete"}, [{id:"wrong"}]), false);
  assert.deepEqual((await readPipelineNxtSource()).rows,[{id:"new"}]);
  assert.deepEqual((await readPipelineNxtSource()).published_meta,meta);
  assert(await savePipelineNxtSource(other, {status:"paused",retryAt:"2099-01-01T00:00:00Z"}, null));
  assert.equal(await claimPipelineNxtSource(2, token, "continue"), null);
  assert.equal(await claimPipelineNxtSource(1, token, "restart"), null);
  assert.equal(await claimPipelineNxtSource(1, token, "full"), null);
  assert.deepEqual((await readPipelineNxtSource()).published_meta,meta);
  console.log("PASS: expired-worker fencing, old-response rejection, published report preservation, provider cooldown");
  await pg.exec("UPDATE pipeline_nxt_source SET run=NULL,published_at=NOW()-INTERVAL '1 day'");
  assert(await claimPipelineNxtSource(1, token, "full"));
  assert(await savePipelineNxtSource(token, {status:"complete",fetched:0}, []));
  state = await readPipelineNxtSource();assert.deepEqual(state.rows,[]);assert(state.published_at);
  assert.equal(state.published_meta,null);
  await pg.exec("CREATE TABLE constituents(id bigint, blackbaud_constituent_id text, name text, updated_at timestamptz); INSERT INTO constituents VALUES(1,'100','Fictional Name',NOW()),(2,'100','Old name','2000-01-01');");
  assert.deepEqual(await savedPipelineConstituentNames(['100']), {100:'Fictional Name'});
  console.log("PASS: verified empty source and exact-ID saved name lookup");
  assert(await claimPipelineNxtSource(1, token, "restart"));
  const nameRun = {status:"running",phase:"names",opportunitiesPublished:true,publicationMeta:meta};
  assert(await savePipelineNxtSource(token, nameRun, [{id:"new",constituent_name:"Name updating",estimated_amount:100}]));
  const published = await readPipelineNxtSource();
  assert.equal(await claimPipelineNxtSource(2, other, "continue"), null);
  assert(await claimPipelineNxtSource(1, other, "continue"));
  assert.equal(await savePipelineNxtNames(other, {...nameRun,publicationMeta:{...meta,actorId:"2"}}, []), false);
  assert(await savePipelineNxtNames(other, {...nameRun,status:"complete"}, [{id:"new",constituent_name:"Fictional Name",estimated_amount:100}]));
  const named = await readPipelineNxtSource();
  assert.equal(String(named.published_at),String(published.published_at));
  assert.deepEqual(named.published_meta,published.published_meta);
  assert.equal(named.rows[0].estimated_amount,100);
  assert.equal(named.rows[0].constituent_name,"Fictional Name");
  assert.equal(await savePipelineNxtNames(token, nameRun, []),false);
  console.log("PASS: early opportunity publication, separate name enrichment, unchanged financial freshness, scoped metadata and lease fencing");
} finally { await pg.close(); }
