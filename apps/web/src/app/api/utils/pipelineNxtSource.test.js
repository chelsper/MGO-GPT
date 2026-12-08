import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ claim: vi.fn(), read: vi.fn(), save: vi.fn(), saveNames: vi.fn(), names: vi.fn(), get: vi.fn(), connection: vi.fn(),
  pause: vi.fn(), checkpoint: vi.fn(), create: vi.fn(), poll: vi.fn(), download: vi.fn() }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: mocks.get, getValidBlackbaudConnection: mocks.connection,
  createBlackbaudQueryJob: mocks.create, getBlackbaudQueryJob: mocks.poll, downloadBlackbaudQueryResultWithMetadata: mocks.download }));
vi.mock("./pipelineNxtSourceStore", () => ({ claimPipelineNxtSource: mocks.claim, readPipelineNxtSource: mocks.read,
  savePipelineNxtSource: mocks.save, savePipelineNxtNames: mocks.saveNames, savedPipelineConstituentNames: mocks.names, checkpointPipelineNxtRun: mocks.checkpoint,
  pausePipelineNxtSource: mocks.pause, PIPELINE_BACKGROUND_TURNS: 24 }));
vi.mock("./sql", () => ({ default: vi.fn() }));
import { advancePipelineNxtRun, finishPipelineNxtRows, normalizePipelineNxtRow, pipelineNxtStatus, refreshPipelineNxtSource, validatePipelinePage } from "./pipelineNxtSource";
import { createPipelineNxtRun, pipelinePublicationMeta } from "./pipelineNxtRefreshPlan";
import { freshPipelineName, PIPELINE_NAME_MAX_AGE } from "./pipelineNxtNames";
import { buildPipelineReport } from "@/utils/pipelineReport";
import { mergePipelineNxtSnapshot } from "@/utils/pipelineNxtSnapshot";

const remote = (id = "10", extra = {}) => ({ id, constituent_id: "100", name: "Fictional scholarship opportunity", status: "Cultivation",
  fundraisers: [{ constituent_id: "200" }], ask_amount: { value: 50000 }, expected_date: "2027-02-01", ...extra });
const fresh = () => ({ phase: "list", offset: 0, total: null, rows: [], names: {}, nameIds: [], nameIndex: 0, missingNames: 0 });
const now = () => Date.parse("2026-12-07T12:00:00Z");
const page = value => ({ value, count: value.length });
const metadata = { version: 1, actorId: "1", connectionKey: "2026-01-01", watermark: "2026-12-06T12:00:00.000Z", fullCheckedAt: "2026-12-05T12:00:00.000Z" };
const baseline = (overrides = {}) => ({ actor_id: 1, published_at: "2026-12-06T12:01:00Z", published_rows: [], published_meta: metadata, ...overrides });
const plan = (state = baseline(), options = {}) => createPipelineNxtRun(state, { actorId: 1, connectionKey: "2026-01-01", action: "start", now: now(), ...options });
afterEach(() => vi.restoreAllMocks());

describe("incremental refresh planning", () => {
  it("uses the previous successful start with a one-day overlap, not the completion time", () => {
    const run = plan();
    expect(run).toMatchObject({ mode: "incremental", stream: "modified", since: "2026-12-05T12:00:00.000Z", fullCheckedAt: metadata.fullCheckedAt });
    expect(pipelinePublicationMeta(run)).toEqual({ ...metadata, watermark: "2026-12-07T12:00:00.000Z", absenceCheckedAt: metadata.fullCheckedAt });
  });
  it.each([
    {}, baseline({ published_meta: null }), baseline({ published_at: null }),
    baseline({ published_meta: { ...metadata, version: 99 } }),
    baseline({ published_meta: { ...metadata, actorId: "2" } }),
    baseline({ published_meta: { ...metadata, connectionKey: "another-connection" } }),
    baseline({ published_meta: { ...metadata, watermark: "invalid" } }),
    baseline({ published_meta: { ...metadata, watermark: "2099-01-01" } }),
    baseline({ published_meta: { ...metadata, fullCheckedAt: "2026-12-07T11:00:00Z" } }),
    baseline({ published_meta: { ...metadata, fullCheckedAt: "2026-11-30T12:00:00Z" } }),
  ])("requires a full baseline for missing, stale, or different-source metadata", state => {
    expect(plan(state)).toMatchObject({ mode: "full", stream: "all" });
    expect(plan(state).since).toBeUndefined();
  });
  it("forces a full scan on request, but a restart retains the last successful incremental checkpoint", () => {
    expect(plan(baseline(), { action: "full" }).mode).toBe("full");
    expect(plan(baseline(), { action: "restart" }).since).toBe("2026-12-05T12:00:00.000Z");
    expect(pipelinePublicationMeta(fresh())).toBeNull();
    expect(plan(baseline(), { connectionKey: "" }).mode).toBe("full");
  });
  it("reuses same-source names without renewing their age, keeping stale names only as a fallback", () => {
    const row = { blackbaud_constituent_id: "100", constituent_name: "Fictional Saved Name", nxt_name_checked_at: "2026-12-07T10:00:00.000Z" };
    const state = baseline({ published_rows: [row] });
    expect(plan(state)).toMatchObject({ names: { "100": row.constituent_name }, nameCheckedAt: { "100": row.nxt_name_checked_at } });
    expect(plan(state, { actorId: 2 }).names).toEqual({});
    expect(plan(state, { connectionKey: "different" }).names).toEqual({});
    for (const change of [{ not_seen: true }, { constituent_name: "Name unavailable" }, { constituent_name: "Name updating" },
      { nxt_name_checked_at: "invalid" }, { nxt_name_checked_at: "2099-01-01" }]) {
      expect(plan(baseline({ published_rows: [{ ...row, ...change }] })).names).toEqual({});
    }
    for (const checkedAt of [null, "2026-10-01T12:00:00Z"]) {
      const run = plan(baseline({ published_rows: [{ ...row, nxt_name_checked_at: checkedAt }] }));
      expect(run.names["100"]).toBe(row.constituent_name);
      expect(run.nameCheckedAt["100"]).toBe(checkedAt);
      expect(freshPipelineName(run, "100", now())).toBe(false);
    }
  });
});

describe("bounded read-only NXT pipeline scan", () => {
  it.each([undefined, null, "", "   "])("retains missing-status opportunities for review and completes the scan (%s)", async status => {
    const get = vi.fn().mockResolvedValue(page([remote("10", { status }), remote("11")]));
    const result = await advancePipelineNxtRun(fresh(), { get, names: async () => ({ "100": "Saved Donor" }), now });
    expect(result.status).toBe("complete");
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ status_missing: true, opportunity_status: "Needs review", current_stage: "Status not recorded",
      estimated_amount: 50000, expected_date: "2027-02-01" });
    expect(result.rows[1].status_missing).toBeUndefined();
    expect(finishPipelineNxtRows(result, [])[0].status_missing).toBe(true);
    expect(get).toHaveBeenCalledOnce();
  });
  it.each([{ status: 0 }, { status: {} }, { status: false }, { status: null, name: "" },
    { status: null, ask_amount: { value: -1 } }, { status: null, expected_date: "invalid" },
    { status: null, constituent_id: null }, { status: null, fundraisers: [{}] }])("still rejects malformed fields when status is absent", extra => {
    expect(() => normalizePipelineNxtRow(remote("10", extra), new Date(now()).toISOString())).toThrow();
  });
  it("does not infer a confirmed outcome from amounts or inactivity without a status", () => {
    for (const extra of [{ inactive: true }, { funded_amount: { value: 100 }, funded_date: "2026-11-01" }]) {
      expect(normalizePipelineNxtRow(remote("10", { status: undefined, ...extra }), new Date(now()).toISOString()))
        .toMatchObject({ status_missing: true, opportunity_status: "Needs review" });
    }
  });
  it("reads all pages, includes inactive opportunities, resolves names and completes only after names finish", async () => {
    const get = vi.fn().mockResolvedValueOnce({ ...page([remote()]), count: 2,
      next_link: "https://api.sky.blackbaud.com/opportunity/v1/opportunities?offset=1&limit=250" })
      .mockResolvedValueOnce({ ...page([remote("11", { inactive: true })]), count: 2 })
      .mockResolvedValueOnce({ id: "100", name: "Fictional Donor" });
    const result = await advancePipelineNxtRun(fresh(), { get, names: vi.fn().mockResolvedValue({}), now });
    expect(result.status).toBe("complete"); expect(result.rows).toHaveLength(2);
    expect(result.rows[1].opportunity_status).toBe("Inactive");
    expect(get.mock.calls[0]).toEqual(["/opportunity/v1/opportunities", { limit: 250, offset: 0, include_inactive: true }]);
    expect(get.mock.calls[1][1].offset).toBe(1);
    expect(finishPipelineNxtRows(result, [])[0].constituent_name).toBe("Fictional Donor");
  });
  it("uses saved names without extra NXT reads and preserves zero/null/unknown distinctions", async () => {
    const get = vi.fn().mockResolvedValue(page([remote("10", { ask_amount: { value: 0 }, expected_date: null, fundraisers: undefined })]));
    const result = await advancePipelineNxtRun(fresh(), { get, names: async () => ({ "100": "Saved Donor" }), now });
    expect(get).toHaveBeenCalledOnce();
    expect(result.rows[0]).toMatchObject({ estimated_amount: 0, expected_date: null, fundraiser_ids: null,
      available: { expected_date: true, funded_amount: false } });
    expect(result.status).toBe("complete");
  });
  it("reads count/offset pages without next links, including a short non-final page", async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ count: 252, value: Array.from({ length: 250 }, (_, index) => remote(String(index + 1))) })
      .mockResolvedValueOnce({ count: 252, value: [remote("251")] })
      .mockResolvedValueOnce({ count: 252, value: [remote("252")] });
    const result = await advancePipelineNxtRun(fresh(), { get, names: async () => ({ "100": "Saved Donor" }), now });
    expect(result).toMatchObject({ status: "complete", offset: 252 });
    expect(result.rows).toHaveLength(252);
    expect(get.mock.calls.map(([, params]) => params.offset)).toEqual([0, 250, 251]);
  });
  it.each(["?limit=250", "?offset=250&limit=250", "?offset=6"])("finishes an exhausted filtered page despite a redundant next link (%s)", suffix => {
    const value = Array.from({ length: 6 }, (_, i) => remote(String(i + 1)));
    expect(validatePipelinePage({ count: 6, value, next_link: `https://api.sky.blackbaud.com/opportunity/v1/opportunities${suffix}` }, fresh()))
      .toEqual({ nextOffset: 6, complete: true });
  });
  it("finishes both incremental streams with redundant terminal links without replaying either", async () => {
    const next_link = "https://api.sky.blackbaud.com/opportunity/v1/opportunities?limit=250";
    const get = vi.fn().mockResolvedValueOnce({ ...page([remote()]), next_link })
      .mockResolvedValueOnce({ ...page([]), next_link });
    const cached = baseline({ published_rows: [{ blackbaud_constituent_id: "100", constituent_name: "Saved Name", nxt_name_checked_at: "2026-12-05T12:00:00Z" }] });
    const run = await advancePipelineNxtRun(plan(cached), { get, names: vi.fn(), now });
    expect(run).toMatchObject({ status: "complete", opportunitiesReady: true, phase: "names" });
    expect(run.rows).toHaveLength(1); expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[0][1]).toHaveProperty("last_modified");
    expect(get.mock.calls[1][1]).toHaveProperty("date_added");
  });
  it("completes a multi-page full scan with a redundant link only on its final page", async () => {
    const get = vi.fn().mockResolvedValueOnce({ count: 2, value: [remote()] })
      .mockResolvedValueOnce({ count: 2, value: [remote("11")], next_link: "/opportunity/v1/opportunities?limit=250" });
    const run = await advancePipelineNxtRun(fresh(), { get, names: async () => ({ "100": "Saved Name" }), now });
    expect(run).toMatchObject({ status: "complete", offset: 2 });
    expect(get).toHaveBeenCalledTimes(2);
  });
  it("stops after eight calls and resumes without replaying processed pages", async () => {
    const get = vi.fn().mockImplementation(async (path, params) => path.includes("/constituents/")
      ? { id: path.split("/").at(-1), name: "Fictional Donor" }
      : { count: 10, value: [remote(String(params.offset + 1), { constituent_id: String(100 + params.offset) })],
        next_link: params.offset < 9 ? `https://api.sky.blackbaud.com/opportunity/v1/opportunities?offset=${params.offset + 1}` : null });
    const first = await advancePipelineNxtRun(fresh(), { get, names: async () => ({}), now });
    expect(first.status).toBe("running"); expect(first.offset).toBe(8); expect(get).toHaveBeenCalledTimes(8);
    await advancePipelineNxtRun(first, { get, names: async ids => Object.fromEntries(ids.map(id => [id, "Saved Name"])), now });
    expect(first.status).toBe("complete"); expect(get.mock.calls[8][1].offset).toBe(8);
  });
  it("reserves the request deadline and pauses on rate limits with a safe message", async () => {
    let clock = now();
    const get = vi.fn().mockImplementation(async () => { clock += 17_000; return { ...page([remote()]), count: 2,
      next_link: "https://api.sky.blackbaud.com/opportunity/v1/opportunities?offset=1" }; });
    const result = await advancePipelineNxtRun(fresh(), { get, names: async () => ({}), now: () => clock });
    expect(result.status).toBe("running"); expect(get).toHaveBeenCalledOnce();
    const limited = await advancePipelineNxtRun(result, { get: async () => { throw Object.assign(new Error("secret token"), { httpStatus: 429, retryAfterMs: 120000 }); }, names: async () => ({}), now });
    expect(limited).toMatchObject({ status: "paused", offset: 1, retryAt: "2026-12-07T12:02:00.000Z" });
    expect(limited.message).not.toContain("secret");
  });
  it.each([
    { value: null, count: 1 },
    { value: [], count: 2 },
    { value: [remote()], count: 20001 },
    { value: [remote()], count: 2, next_link: "https://attacker.test/opportunity/v1/opportunities?offset=1" },
    { value: [remote()], count: 2, next_link: "https://api.sky.blackbaud.com/opportunity/v1/opportunities?offset=0" },
    { value: [remote()], count: 2, next_link: "https://api.sky.blackbaud.com/opportunity/v1/opportunities?limit=250" },
    { value: [remote()], count: 1, next_link: "https://attacker.test/opportunity/v1/opportunities?limit=250" },
    { value: [remote()], count: 1, next_link: "https://api.sky.blackbaud.com/constituent/v1/constituents?limit=250" },
    { value: [remote()], count: 0 },
    { value: Array.from({ length: 251 }, () => remote()), count: 251 },
    { value: [remote()], count: 1.5 },
  ])("rejects incomplete, oversized or unsafe page metadata", payload => {
    expect(() => validatePipelinePage(payload, fresh())).toThrow();
  });
  it("does not publish a malformed page, repeated IDs, or a changing total", async () => {
    const run = fresh(); run.offset = 1; run.total = 2; run.rows = [normalizePipelineNxtRow(remote(), new Date(now()).toISOString())];
    const result = await advancePipelineNxtRun(run, { get: async () => ({ count: 2, value: [remote()] }), names: async () => ({}), now });
    expect(result).toMatchObject({ status: "paused", restartRequired: true, offset: 1 });
    expect(result.rows).toHaveLength(1);
    expect(() => validatePipelinePage({ count: 3, value: [] }, run)).toThrow();
    expect(() => normalizePipelineNxtRow(remote("10", { constituent_id: null }), new Date(now()).toISOString())).toThrow();
  });
  it("keeps a missing previous opportunity for review, never assumes it was closed or deleted", () => {
    const previous = normalizePipelineNxtRow(remote("9"), new Date(now()).toISOString());
    const run = fresh(); run.rows = [normalizePipelineNxtRow(remote(), new Date(now()).toISOString())]; run.names = { "100": "Fictional" };
    expect(finishPipelineNxtRows(run, [previous])[1]).toMatchObject({ blackbaud_opportunity_id: "9", not_seen: true });
  });
  it("records unavailable names without dropping their opportunities", async () => {
    const get = vi.fn().mockResolvedValueOnce(page([remote()])).mockRejectedValueOnce({ httpStatus: 403 });
    const result = await advancePipelineNxtRun(fresh(), { get, names: async () => ({}), now });
    expect(result).toMatchObject({ status: "complete", missingNames: 1 });
    expect(finishPipelineNxtRows(result, [])[0].constituent_name).toBe("Name unavailable");
  });
  it("checks modified and created streams, deduplicates overlap, and preserves unchanged rows", async () => {
    const get = vi.fn().mockResolvedValueOnce(page([remote("10")]))
      .mockResolvedValueOnce(page([remote("10", { name: "Newer title" }), remote("11")]));
    const cached = baseline({ published_rows: [{ blackbaud_constituent_id: "100", constituent_name: "Saved Name", nxt_name_checked_at: "2026-12-05T12:00:00Z" }] });
    const run = await advancePipelineNxtRun(plan(cached), { get, names: async () => ({}), now });
    expect(get.mock.calls.map(([, params]) => params)).toEqual([
      { limit: 250, offset: 0, include_inactive: true, last_modified: "2026-12-05T12:00:00.000Z" },
      { limit: 250, offset: 0, include_inactive: true, date_added: "2026-12-05T12:00:00.000Z" },
    ]);
    expect(run).toMatchObject({ status: "complete" }); expect(run.rows).toHaveLength(2);
    expect(run.rows[0].title).toBe("Newer title");
    const previous = { ...normalizePipelineNxtRow(remote("9"), "2026-12-01T12:00:00Z"), constituent_name: "Earlier Name" };
    const merged = finishPipelineNxtRows(run, [previous]);
    expect(merged).toHaveLength(3); expect(merged[2]).toEqual(previous);
    expect(merged[2].not_seen).toBeUndefined();
  });
  it("treats an empty incremental result as no changes, not missing or deleted opportunities", async () => {
    const get = vi.fn().mockResolvedValue(page([]));
    const names = vi.fn();
    const run = await advancePipelineNxtRun(plan(), { get, names, now });
    expect(get).toHaveBeenCalledTimes(2); expect(names).not.toHaveBeenCalled();
    expect(run.status).toBe("complete");
    const previous = [{ blackbaud_opportunity_id: "1", title: "Still active" }, { blackbaud_opportunity_id: "2", not_seen: true }];
    expect(finishPipelineNxtRows(run, previous)).toEqual(previous);
  });
  it("resumes the created stream after an interruption without replaying the modified stream", async () => {
    const get = vi.fn().mockResolvedValueOnce(page([remote()])).mockRejectedValueOnce({ httpStatus: 429 });
    const run = await advancePipelineNxtRun(plan(), { get, names: async () => ({}), now });
    expect(run).toMatchObject({ status: "paused", stream: "added", offset: 0, total: null });
    get.mockResolvedValueOnce(page([remote(), remote("11")]));
    await advancePipelineNxtRun(run, { get, names: async () => ({ "100": "Saved Name" }), now });
    expect(run).toMatchObject({ status: "running", opportunitiesReady: true, phase: "names" }); expect(run.rows).toHaveLength(2);
    expect(get.mock.calls[2][1]).toHaveProperty("date_added");
  });
  it("still rejects duplicate IDs within a stream and does not partially append a bad page", async () => {
    const get = vi.fn().mockResolvedValueOnce(page([])).mockResolvedValueOnce(page([remote(), remote()]));
    const run = await advancePipelineNxtRun(plan(), { get, names: async () => ({}), now });
    expect(run).toMatchObject({ status: "paused", restartRequired: true, stream: "added", offset: 0, rows: [] });
  });
  it("loads missing saved names even when the first name in a batch was already cached", async () => {
    const state = baseline({ published_rows: [{ blackbaud_constituent_id: "100", constituent_name: "Cached Name", nxt_name_checked_at: "2026-12-07T11:00:00Z" }] });
    const get = vi.fn().mockResolvedValueOnce(page([remote(), remote("11", { constituent_id: "101" })])).mockResolvedValueOnce(page([]))
      .mockResolvedValueOnce({ id: "101", name: "Fresh NXT Name" });
    const names = vi.fn().mockResolvedValue({ "101": "Another Saved Name" });
    const run = await advancePipelineNxtRun(plan(state), { get, names, now });
    expect(get).toHaveBeenCalledTimes(2); expect(run.opportunitiesReady).toBe(true);
    await advancePipelineNxtRun(run, { get, names, now });
    expect(get).toHaveBeenCalledTimes(3); expect(names).toHaveBeenCalledWith(["101"]);
    expect(run.names["101"]).toBe("Fresh NXT Name");
    expect(finishPipelineNxtRows(run, [])[0].nxt_name_checked_at).toBe("2026-12-07T11:00:00Z");
    expect(run.status).toBe("complete");
  });
});

describe("long-lived donor names and separate name enrichment", () => {
  const cached = (age, id = "100", name = "Fictional Saved Donor") => ({ blackbaud_constituent_id: id,
    constituent_name: name, nxt_name_checked_at: new Date(now() - age).toISOString() });
  const day = 24 * 60 * 60_000;
  const scan = async (state, values = [remote()]) => {
    const get = vi.fn().mockResolvedValueOnce(page(values)).mockResolvedValueOnce(page([]));
    const names = vi.fn().mockResolvedValue({});
    const run = await advancePipelineNxtRun(plan(state), { get, names, now });
    return { run, get, names };
  };
  it.each([day, 7 * day, PIPELINE_NAME_MAX_AGE - 1])("reuses names for 30 days without provider lookups or a renewed check date (%i)", async age => {
    const row = cached(age);
    const { run, get, names } = await scan(baseline({ published_rows: [row] }));
    expect(run).toMatchObject({ status: "complete", opportunitiesReady: true, namesReused: 1, namesUpdated: 0 });
    expect(get).toHaveBeenCalledTimes(2); expect(names).not.toHaveBeenCalled();
    expect(finishPipelineNxtRows(run, [])[0]).toMatchObject({ constituent_name: row.constituent_name, nxt_name_checked_at: row.nxt_name_checked_at });
  });
  it("makes a full 3,150-opportunity scan with cached names in just 13 list requests", async () => {
    const rows = Array.from({ length: 3150 }, (_, i) => remote(String(i + 1), { constituent_id: String(10000 + i % 1839) }));
    const state = baseline({ published_rows: Array.from({ length: 1839 }, (_, i) => cached(10 * day, String(10000 + i))) });
    const get = vi.fn(async (path, params) => {
      expect(path).toBe("/opportunity/v1/opportunities");
      return { count: rows.length, value: rows.slice(params.offset, params.offset + params.limit) };
    });
    const names = vi.fn(); const run = plan(state, { action: "full" });
    await advancePipelineNxtRun(run, { get, names, now });
    expect(get).toHaveBeenCalledTimes(8); expect(run.opportunitiesReady).toBeUndefined();
    await advancePipelineNxtRun(run, { get, names, now });
    expect(run).toMatchObject({ status: "complete", namesReused: 1839, namesUpdated: 0 });
    expect(get).toHaveBeenCalledTimes(13); expect(names).not.toHaveBeenCalled();
  });
  it("keeps a 30-day-old name visible until a separate name check completes", async () => {
    const row = cached(PIPELINE_NAME_MAX_AGE);
    const { run, get, names } = await scan(baseline({ published_rows: [row] }));
    expect(run).toMatchObject({ status: "running", phase: "names", opportunitiesReady: true, nameIds: ["100"] });
    expect(finishPipelineNxtRows(run, [])[0].constituent_name).toBe(row.constituent_name);
    expect(run.nameCheckedAt["100"]).toBe(row.nxt_name_checked_at);
    get.mockResolvedValueOnce({ id: "100", name: "Fictional Updated Name" });
    await advancePipelineNxtRun(run, { get, names, now });
    expect(run).toMatchObject({ status: "complete", namesUpdated: 1 });
    expect(get.mock.calls[2]).toEqual(["/constituent/v1/constituents/100"]);
    expect(finishPipelineNxtRows(run, [])[0]).toMatchObject({ constituent_name: "Fictional Updated Name", nxt_name_checked_at: new Date(now()).toISOString() });
  });
  it("shows an honest placeholder for a new constituent before checking their name", async () => {
    const { run, get, names } = await scan(baseline());
    expect(get).toHaveBeenCalledTimes(2);
    expect(finishPipelineNxtRows(run, [])[0]).toMatchObject({ constituent_name: "Name updating", nxt_name_checked_at: null });
    get.mockResolvedValueOnce({ id: "100", name: "Fictional New Donor" });
    await advancePipelineNxtRun(run, { get, names, now });
    expect(run.status).toBe("complete"); expect(run.names["100"]).toBe("Fictional New Donor");
  });
  it("does not mistake a local name read for a recent NXT check", async () => {
    const { run, get } = await scan(baseline());
    const names = vi.fn().mockResolvedValue({ "100": "Local Fallback", "999": "Not Requested" });
    get.mockRejectedValueOnce({ httpStatus: 429, retryAfterMs: 120000 });
    await advancePipelineNxtRun(run, { get, names, now });
    expect(run).toMatchObject({ status: "paused", opportunitiesReady: true, nameIndex: 0, retryAt: "2026-12-07T12:02:00.000Z" });
    expect(run.names).toEqual({ "100": "Local Fallback" });
    expect(run.nameCheckedAt["100"]).toBeNull();
    expect(run.message).toContain("Opportunity updates are saved");
  });
  it("prioritizes missing names and then the oldest stale name, without rechecking fresh names", async () => {
    const state = baseline({ published_rows: [cached(31 * day, "100"), cached(40 * day, "101"), cached(day, "102")] });
    const values = ["100", "101", "102", "103"].map((id, i) => remote(String(10 + i), { constituent_id: id }));
    const { run } = await scan(state, values);
    expect(run.nameIds).toEqual(["103", "101", "100"]); expect(run.namesReused).toBe(1);
  });
  it.each([429, 503])("resumes interrupted name checks without rereading opportunities or already checked names (%i)", async httpStatus => {
    const { run, get, names } = await scan(baseline(), [remote(), remote("11", { constituent_id: "101" })]);
    get.mockResolvedValueOnce({ id: "100", name: "Fictional One" }).mockRejectedValueOnce({ httpStatus });
    await advancePipelineNxtRun(run, { get, names, now });
    expect(run).toMatchObject({ status: "paused", nameIndex: 1, namesUpdated: 1 });
    const restored = JSON.parse(JSON.stringify(run));
    get.mockResolvedValueOnce({ id: "101", name: "Fictional Two" });
    await advancePipelineNxtRun(restored, { get, names, now });
    expect(restored).toMatchObject({ status: "complete", namesUpdated: 2 });
    expect(get.mock.calls.slice(2).map(([path]) => path)).toEqual([
      "/constituent/v1/constituents/100", "/constituent/v1/constituents/101", "/constituent/v1/constituents/101",
    ]);
  });
  it.each([403, 404])("clears a stale name when access is denied or the record no longer exists (%i)", async httpStatus => {
    const { run, get, names } = await scan(baseline({ published_rows: [cached(40 * day)] }));
    get.mockRejectedValueOnce({ httpStatus });
    await advancePipelineNxtRun(run, { get, names, now });
    expect(run).toMatchObject({ status: "complete", missingNames: 1 });
    expect(finishPipelineNxtRows(run, [])[0].constituent_name).toBe("Name unavailable");
  });
  it("keeps the eight-call and time limits on name-only batches", async () => {
    const values = Array.from({ length: 12 }, (_, i) => remote(String(i + 1), { constituent_id: String(100 + i) }));
    const { run, get, names } = await scan(baseline(), values);
    get.mockImplementation(async path => ({ id: path.split("/").at(-1), name: "Fictional Donor" }));
    await advancePipelineNxtRun(run, { get, names, now });
    expect(run.nameIndex).toBe(8); expect(get).toHaveBeenCalledTimes(10);
    let clock = now();
    get.mockImplementation(async path => { clock += 17000; return { id: path.split("/").at(-1), name: "Fictional Donor" }; });
    await advancePipelineNxtRun(run, { get, names, now: () => clock });
    expect(run.nameIndex).toBe(9); expect(get).toHaveBeenCalledTimes(11);
  });
  it("deduplicates spouse-independent donor identities and takes the newest genuine name date", () => {
    const old = cached(40 * day), recent = cached(day, "100", "Latest Name");
    for (const rows of [[old, recent], [recent, old]]) {
      const run = plan(baseline({ published_rows: rows }));
      expect(run.names["100"]).toBe("Latest Name"); expect(run.nameCheckedAt["100"]).toBe(recent.nxt_name_checked_at);
    }
  });
  it.each([false, true])("carries name corrections or access-denied results to unchanged opportunities without changing finances (%s)", async denied => {
    const prior = { ...normalizePipelineNxtRow(remote("9"), "2026-10-01T12:00:00Z"), ...cached(40 * day) };
    const state = baseline({ published_rows: [prior] });
    const { run, get, names } = await scan(state);
    if (denied) get.mockRejectedValueOnce({ httpStatus: 403 });
    else get.mockResolvedValueOnce({ id: "100", name: "Fictional Corrected Name" });
    await advancePipelineNxtRun(run, { get, names, now });
    const rows = finishPipelineNxtRows(run, [prior]);
    expect(rows.find(row => row.blackbaud_opportunity_id === "9")).toEqual({ ...prior,
      constituent_name: denied ? "Name unavailable" : "Fictional Corrected Name", nxt_name_checked_at: new Date(now()).toISOString() });
    expect(rows.every(row => row.constituent_name === (denied ? "Name unavailable" : "Fictional Corrected Name"))).toBe(true);
    if (denied) expect(plan(baseline({ published_rows: rows })).names).toEqual({});
  });
});

describe("query-assisted opportunity scope", () => {
  const targeted = ids => ({ ...plan(baseline(), { action: "query" }), phase: "list", queryConstituentIds: ids,
    queryBatch: 0, queryConstituentCount: ids.length });
  it("keeps the last query cohort through normal/full checks but never reuses another source's cohort", () => {
    const queryScope = { queryId: "-695249", constituentIds: ["100"], checkedAt: new Date(now() - 1000).toISOString() };
    const state = baseline({ published_meta: { ...metadata, queryScope } });
    for (const action of ["start", "full", "query"]) {
      const run = plan(state, { action });
      expect(run.priorQueryScope).toEqual(queryScope);
      if (action !== "query") expect(pipelinePublicationMeta(run).queryScope).toEqual(queryScope);
    }
    for (const options of [{ actorId: 2 }, { connectionKey: "another" }]) {
      const run = plan(state, { action: "query", ...options });
      expect(run.priorQueryScope).toBeUndefined();
      expect(pipelinePublicationMeta(run)).toMatchObject({ globalPublishedAt: null, watermark: null });
    }
  });
  it("saves the latest query cohort separately from the larger reconciliation scope", () => {
    const run = targeted(["100"]); run.queryScanConstituentIds = ["100", "101"];
    expect(pipelinePublicationMeta(run)).toMatchObject({ queryScope: { queryId: "-695249", constituentIds: ["100"] },
      queryCoverage: { "100": run.startedAt, "101": run.startedAt }, watermark: metadata.watermark, fullCheckedAt: metadata.fullCheckedAt });
  });
  it("does not date missing evidence after an app edit made during a long-paused scan", async () => {
    const run = targeted(["100"]);
    const startedAt = run.startedAt;
    const get = vi.fn().mockResolvedValueOnce({ count: 1, value: [remote()] });
    await advancePipelineNxtRun(run, { get, names: vi.fn(), now: () => now() + 3 * 60 * 60_000 });
    const absent = normalizePipelineNxtRow(remote("9"), "2026-01-01");
    expect(finishPipelineNxtRows(run, [absent])[1].not_seen_checked_at).toBe(startedAt);
    expect(pipelinePublicationMeta(run).queryCoverage["100"]).toBe(startedAt);
  });
  it("keeps linked-only absence evidence across repeated empty queries and intervening incremental checks", async () => {
    const local = buildPipelineReport([{ id: 1, user_id: 1, blackbaud_opportunity_id: "10", blackbaud_constituent_id: "100",
      title: "Fictional app ask", opportunity_status: "Active", estimated_amount: 100,
      expected_date: "2027-02-01", updated_at: "2026-12-06" }]);
    const first = targeted([]); first.queryScanConstituentIds = ["100"];
    await advancePipelineNxtRun(first, { get: async () => page([]), names: vi.fn(), now });
    let meta = pipelinePublicationMeta(first);
    for (const action of ["query", "start", "query"]) {
      const state = baseline({ published_meta: meta, published_at: new Date(now()).toISOString() });
      expect(mergePipelineNxtSnapshot(local, { ...state, rows: [] }).opportunities[0].fiscalYear).toBeNull();
      const next = plan(state, { action });
      if (action === "query") Object.assign(next, { phase: "list", queryConstituentIds: [], queryScanConstituentIds: [], queryBatch: 0 });
      const get = vi.fn().mockResolvedValue(page([]));
      await advancePipelineNxtRun(next, { get, names: vi.fn(), now });
      if (action === "query") expect(get).not.toHaveBeenCalled();
      meta = pipelinePublicationMeta(next);
      expect(meta.queryCoverage["100"]).toBe(first.startedAt);
    }
    expect(mergePipelineNxtSnapshot(local, { published_at: new Date(now()).toISOString(), published_meta: meta, rows: [] })
      .opportunities[0].fiscalYear).toBeNull();
    const full = plan(baseline({ published_meta: meta }), { action: "full" });
    expect(pipelinePublicationMeta(full)).not.toHaveProperty("queryCoverage");
  });
  it.each([undefined, null, "100", ["100", "100"], ["001"]].map(ids => ({ ids })))("never falls back to an unfiltered scan for an invalid query scope ($ids)", async ({ ids }) => {
    const run = targeted([]); run.queryConstituentIds = ids;
    const get = vi.fn();
    await advancePipelineNxtRun(run, { get, names: vi.fn(), now });
    expect(get).not.toHaveBeenCalled(); expect(run).toMatchObject({ status: "paused", restartRequired: true });
  });
  it("does not advance the global checkpoint after a targeted refresh", () => {
    const run = plan(baseline(), { action: "query" });
    expect(run).toMatchObject({ mode: "query", phase: "query", queryId: "-695249", query: { stage: "metadata" } });
    expect(pipelinePublicationMeta(run)).toEqual({ ...metadata, scope: "query", queryId: "-695249", queryCheckedAt: run.startedAt,
      globalPublishedAt: metadata.fullCheckedAt, absenceCheckedAt: metadata.fullCheckedAt });
    const next = plan(baseline({ published_meta: pipelinePublicationMeta(run) }));
    expect(next.since).toBe("2026-12-05T12:00:00.000Z");
    expect(pipelinePublicationMeta(plan(baseline(), { action: "query", actorId: 2 }))).toMatchObject({ watermark: null, fullCheckedAt: null });
    const again = plan(baseline({ published_meta: pipelinePublicationMeta(run), published_at: "2026-12-07T12:00:00Z" }), { action: "query" });
    expect(pipelinePublicationMeta(again).globalPublishedAt).toBe(metadata.fullCheckedAt);
  });
  it("uses bounded native filters and reads all opportunities, not the query's three slots", async () => {
    const ids = Array.from({ length: 51 }, (_, i) => String(i + 100));
    const run = targeted(ids);
    const get = vi.fn().mockImplementation(async (_path, params) => params.constituent_id === "150" ? page([remote("99", { constituent_id: "150" })])
      : params.offset === 0 ? { count: 4, value: [remote("1"), remote("2")] } : { count: 4, value: [remote("3"), remote("4")] });
    await advancePipelineNxtRun(run, { get, names: vi.fn(), now });
    expect(run).toMatchObject({ phase: "names", opportunitiesReady: true, queryBatch: 1 });
    expect(run.rows).toHaveLength(5);
    expect(get.mock.calls.map(([, params]) => [params.constituent_id, params.offset])).toEqual([[ids.slice(0, 50).join(","), 0], [ids.slice(0, 50).join(","), 2], ["150", 0]]);
    expect(get.mock.calls.every(([, params]) => params.include_inactive && params.limit === 250 && !params.last_modified)).toBe(true);
  });
  it("rejects ignored provider filters and preserves all previously saved rows", async () => {
    const run = targeted(["101"]);
    await advancePipelineNxtRun(run, { get: async () => page([remote()]), names: vi.fn(), now });
    expect(run).toMatchObject({ status: "paused", restartRequired: true, rows: [] });
    expect(run.opportunitiesReady).toBeUndefined();
  });
  it("rejects duplicate native IDs across constituent batches", async () => {
    const run = targeted(Array.from({ length: 51 }, (_, i) => String(i + 100)));
    const get = vi.fn().mockResolvedValueOnce(page([remote()])).mockResolvedValueOnce(page([remote("10", { constituent_id: "150" })]));
    await advancePipelineNxtRun(run, { get, names: vi.fn(), now });
    expect(run).toMatchObject({ status: "paused", restartRequired: true }); expect(run.opportunitiesReady).toBeUndefined();
    expect(run.rows).toHaveLength(1);
  });
  it("honors the eight-call budget across batches and resumes at the next constituent", async () => {
    const run = targeted(Array.from({ length: 451 }, (_, i) => String(i + 100)));
    const get = vi.fn().mockResolvedValue(page([]));
    await advancePipelineNxtRun(run, { get, names: vi.fn(), now });
    expect(get).toHaveBeenCalledTimes(8); expect(run.queryBatch).toBe(8); expect(run.opportunitiesReady).toBeUndefined();
    await advancePipelineNxtRun(run, { get, names: vi.fn(), now });
    expect(get).toHaveBeenCalledTimes(10); expect(run.status).toBe("complete");
  });
  it("treats an empty query as an empty scope, never an unfiltered NXT request or deletion", async () => {
    const run = targeted([]), get = vi.fn();
    await advancePipelineNxtRun(run, { get, names: vi.fn(), now });
    expect(run.status).toBe("complete"); expect(get).not.toHaveBeenCalled();
    const prior = normalizePipelineNxtRow(remote("9"), "2026-01-01");
    expect(finishPipelineNxtRows(run, [prior])).toEqual([prior]);
  });
  it("holds missing in-scope opportunities for review, preserving out-of-scope rows byte-for-byte", async () => {
    const run = targeted(["100"]); run.names = { "100": "Saved Name" }; run.nameCheckedAt = { "100": new Date(now()).toISOString() };
    await advancePipelineNxtRun(run, { get: async () => page([remote()]), names: vi.fn(), now });
    const prior = [normalizePipelineNxtRow(remote("9"), "2026-01-01"), normalizePipelineNxtRow(remote("8", { constituent_id: "777" }), "2026-01-01")];
    expect(finishPipelineNxtRows(run, prior).slice(1)).toEqual([
      { ...prior[0], not_seen: true, not_seen_checked_at: new Date(now()).toISOString() }, prior[1]]);
    expect(run.status).toBe("complete");
  });
  it("reconciles someone whose final opportunity was deleted even when the new query is empty", async () => {
    const run = targeted([]); run.queryScanConstituentIds = ["100"];
    const prior = normalizePipelineNxtRow(remote(), "2026-01-01");
    const get = vi.fn().mockResolvedValue(page([]));
    await advancePipelineNxtRun(run, { get, names: vi.fn(), now });
    expect(get).toHaveBeenCalledWith("/opportunity/v1/opportunities", { constituent_id: "100", limit: 250, offset: 0, include_inactive: true });
    expect(finishPipelineNxtRows(run, [prior])).toEqual([{ ...prior, not_seen: true, not_seen_checked_at: new Date(now()).toISOString() }]);
  });
  it("does not hide opportunities merely because their donor left the query", async () => {
    const run = targeted([]); run.queryScanConstituentIds = ["100"];
    run.names = { "100": "Saved Name" }; run.nameCheckedAt = { "100": new Date(now()).toISOString() };
    await advancePipelineNxtRun(run, { get: async () => page([remote()]), names: vi.fn(), now });
    expect(finishPipelineNxtRows(run, [normalizePipelineNxtRow(remote(), "2026-01-01")])[0].not_seen).toBeUndefined();
  });
  it.each([403, 404, 429, 500])("does not turn a failed list request (%s) into missing opportunities", async httpStatus => {
    const run = targeted(["100"]), prior = normalizePipelineNxtRow(remote(), "2026-01-01");
    await advancePipelineNxtRun(run, { get: async () => { throw { httpStatus }; }, names: vi.fn(), now });
    expect(run.status).toBe("paused"); expect(run.opportunitiesReady).toBeUndefined();
    expect(finishPipelineNxtRows(run, [prior])).toEqual([prior]);
  });
  it("never applies absence decisions from only a partial scan of the reconciliation cohort", async () => {
    const run = targeted([]); run.queryScanConstituentIds = Array.from({ length: 401 }, (_, i) => String(i + 100));
    const prior = normalizePipelineNxtRow(remote(), "2026-01-01");
    await advancePipelineNxtRun(run, { get: async () => page([]), names: vi.fn(), now });
    expect(run).toMatchObject({ status: "running", queryBatch: 8 });
    expect(finishPipelineNxtRows(run, [prior])).toEqual([prior]);
  });
  it("restores a previously missing opportunity when NXT returns it again", async () => {
    const run = targeted(["100"]); run.names = { "100": "Saved Name" }; run.nameCheckedAt = { "100": new Date(now()).toISOString() };
    const prior = { ...normalizePipelineNxtRow(remote(), "2026-01-01"), not_seen: true, not_seen_checked_at: "2026-12-01" };
    await advancePipelineNxtRun(run, { get: async () => page([remote()]), names: vi.fn(), now });
    const [restored] = finishPipelineNxtRows(run, [prior]);
    expect(restored.not_seen).toBeUndefined(); expect(restored.not_seen_checked_at).toBeUndefined();
  });
  it("exposes scope counts and timing without constituent IDs or signed URLs", () => {
    const run = targeted(["100"]); run.query.nextPollAt = "2026-12-07T12:00:03Z";
    const status = pipelineNxtStatus({ ...baseline(), run, published_meta: pipelinePublicationMeta(run) }, 1);
    expect(status).toMatchObject({ mode: "query", publicationScope: "query", queryConstituentCount: 1, globalCheckedAt: metadata.watermark });
    expect(status).not.toHaveProperty("queryConstituentIds"); expect(status).not.toHaveProperty("query");
  });
});

describe("pipeline source publication boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date, "now").mockReturnValue(now());
    mocks.claim.mockResolvedValue({ actor_id: 1, run: null, published_rows: [{ id: "saved" }] });
    mocks.connection.mockResolvedValue({ access_token: "never-output", connected_at: "2026-01-01" });
    mocks.get.mockResolvedValue(page([remote()]));
    mocks.names.mockResolvedValue({ "100": "Fictional Donor" });
    mocks.save.mockResolvedValue(true);
    mocks.saveNames.mockResolvedValue(true);
    mocks.read.mockResolvedValue({ actor_id: 1, run: { status: "complete", fetched: 1 }, published_rows: [] });
  });
  it("persists Pause without connecting to NXT or claiming a work batch", async () => {
    mocks.pause.mockResolvedValue(true);
    const result = await refreshPipelineNxtSource({ actor: { id: 1 }, origin: "https://app.test", action: "pause" });
    expect(result.accepted).toBe(true); expect(mocks.pause).toHaveBeenCalledWith(1);
    expect(mocks.claim).not.toHaveBeenCalled(); expect(mocks.connection).not.toHaveBeenCalled(); expect(mocks.get).not.toHaveBeenCalled();
  });
  it("does not claim a rejected Pause succeeded", async () => {
    mocks.pause.mockResolvedValue(false);
    expect((await refreshPipelineNxtSource({ actor: { id: 2 }, origin: "https://app.test", action: "pause" })).accepted).toBe(false);
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("calls NXT only with GET, the actor connection, zero retries and a bounded timeout", async () => {
    mocks.claim.mockResolvedValue({ actor_id: 1, run: null, published_rows: [] });
    await refreshPipelineNxtSource({ actor: { id: 1 }, origin: "https://app.test", action: "start" });
    expect(mocks.get).toHaveBeenCalledOnce();
    expect(mocks.get.mock.calls[0][1]).toMatchObject({ method: "GET", authUserId: 1, userId: 1, maxRetries: 0, timeoutMs: 8000 });
    expect(mocks.save.mock.calls[0][1]).toMatchObject({ status: "running", opportunitiesPublished: true });
    expect(mocks.save.mock.calls[0][2]).toHaveLength(1);
  });
  it("never publishes partial scans or exposes provider errors", async () => {
    mocks.get.mockRejectedValue(new Error("secret bearer token"));
    await refreshPipelineNxtSource({ actor: { id: 1 }, origin: "https://app.test", action: "start" });
    expect(mocks.save.mock.calls[0][2]).toBeNull();
    expect(mocks.save.mock.calls[0][1].status).toBe("paused");
    expect(JSON.stringify(mocks.save.mock.calls)).not.toContain("secret bearer");
  });
  it("publishes a complete snapshot with missing-status rows retained and flagged", async () => {
    mocks.claim.mockResolvedValue({ actor_id: 1, run: null, published_rows: [] });
    mocks.get.mockResolvedValue(page([remote("10", { status: undefined }), remote("11")]));
    await refreshPipelineNxtSource({ actor: { id: 1 }, origin: "https://app.test", action: "restart" });
    expect(mocks.save.mock.calls[0][1]).toMatchObject({ status: "running", phase: "names", opportunitiesPublished: true, mode: "full" });
    expect(mocks.save.mock.calls[0][2]).toHaveLength(2);
    expect(mocks.save.mock.calls[0][2][0]).toMatchObject({ status_missing: true, opportunity_status: "Needs review" });
  });
  it("does not call NXT if another request holds the lease or the connection changed", async () => {
    mocks.claim.mockResolvedValueOnce(null);
    expect((await refreshPipelineNxtSource({ actor: { id: 1 }, action: "start" })).accepted).toBe(false);
    expect(mocks.get).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValue({ run: { ...fresh(), connectionKey: "old connection" }, actor_id: 1 });
    await refreshPipelineNxtSource({ actor: { id: 1 }, action: "continue" });
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.save.mock.calls[0][1]).toMatchObject({ restartRequired: true, status: "paused" });
  });
  it("reports a lost lease without claiming publication succeeded", async () => {
    mocks.save.mockResolvedValue(false);
    expect((await refreshPipelineNxtSource({ actor: { id: 1 }, action: "start" })).accepted).toBe(false);
  });
  it("status omits donor payloads and disallows another user's resume", () => {
    const status = pipelineNxtStatus({ actor_id: 2, run: { ...fresh(), status: "running", rows: [remote()] } }, 1);
    expect(status.canResume).toBe(false);
    expect(JSON.stringify(status)).not.toMatch(/Fictional|50000/);
  });
  it("publishes incremental metadata with the merged snapshot, only after both streams complete", async () => {
    mocks.claim.mockResolvedValue(baseline());
    await refreshPipelineNxtSource({ actor: { id: 1 }, action: "start" });
    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[0][1]).toMatchObject({ mode: "incremental", status: "running", opportunitiesPublished: true,
      publicationMeta: { ...metadata, watermark: "2026-12-07T12:00:00.000Z" } });
    expect(mocks.save.mock.calls[0][2]).toHaveLength(1);
  });
  it("does not publish metadata or replace the saved report when the second stream fails", async () => {
    mocks.claim.mockResolvedValue(baseline());
    mocks.get.mockResolvedValueOnce(page([remote()])).mockRejectedValueOnce({ httpStatus: 429 });
    await refreshPipelineNxtSource({ actor: { id: 1 }, action: "start" });
    expect(mocks.save.mock.calls[0][1]).toMatchObject({ mode: "incremental", status: "paused", stream: "added" });
    expect(mocks.save.mock.calls[0][1].publicationMeta).toBeUndefined();
    expect(mocks.save.mock.calls[0][2]).toBeNull();
  });
  it("does a full scan for a different actor or explicit full-check request", async () => {
    for (const options of [{ actor: { id: 2 }, action: "start" }, { actor: { id: 1 }, action: "full" }]) {
      mocks.get.mockClear(); mocks.save.mockClear(); mocks.claim.mockResolvedValue(baseline());
      await refreshPipelineNxtSource(options);
      expect(mocks.get).toHaveBeenCalledOnce();
      expect(mocks.get.mock.calls[0][1].searchParams).toEqual({ limit: 250, offset: 0, include_inactive: true });
      expect(mocks.save.mock.calls[0][1].mode).toBe("full");
    }
  });
  it("saves name-only progress without advancing the financial-data publication timestamp or checkpoint", async () => {
    const run = plan();
    await advancePipelineNxtRun(run, { get: async () => page([remote()]), names: async () => ({}), now });
    run.opportunitiesPublished = true; run.publicationMeta = pipelinePublicationMeta(run);
    mocks.claim.mockResolvedValue({ ...baseline(), run, published_meta: run.publicationMeta });
    mocks.get.mockResolvedValue({ id: "100", name: "Fictional Updated Donor" });
    await refreshPipelineNxtSource({ actor: { id: 1 }, action: "continue" });
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.saveNames).toHaveBeenCalledOnce();
    expect(mocks.saveNames.mock.calls[0][1]).toMatchObject({ status: "complete", publicationMeta: run.publicationMeta, namesUpdated: 1 });
    expect(mocks.saveNames.mock.calls[0][2][0].constituent_name).toBe("Fictional Updated Donor");
  });
  it("retains the published opportunity update during a name cooldown", async () => {
    const run = plan();
    await advancePipelineNxtRun(run, { get: async () => page([remote()]), names: async () => ({}), now });
    run.opportunitiesPublished = true; run.publicationMeta = pipelinePublicationMeta(run);
    mocks.claim.mockResolvedValue({ ...baseline(), run }); mocks.get.mockRejectedValue({ httpStatus: 429 });
    await refreshPipelineNxtSource({ actor: { id: 1 }, action: "continue" });
    expect(mocks.saveNames.mock.calls[0][1]).toMatchObject({ status: "paused", opportunitiesPublished: true });
    expect(mocks.saveNames.mock.calls[0][2]).toHaveLength(1);
  });
  it("does not enrich names using a changed connection", async () => {
    mocks.claim.mockResolvedValue({ ...baseline(), run: { ...plan(), phase: "names", opportunitiesReady: true,
      opportunitiesPublished: true, connectionKey: "different" } });
    await refreshPipelineNxtSource({ actor: { id: 1 }, action: "continue" });
    expect(mocks.get).not.toHaveBeenCalled(); expect(mocks.saveNames).not.toHaveBeenCalled();
    expect(mocks.save.mock.calls[0][2]).toBeNull();
  });
  it("durably checkpoints query creation under the lease without publishing query rows", async () => {
    const run = plan(baseline(), { action: "query" }); run.query.stage = "create";
    mocks.claim.mockResolvedValue({ ...baseline(), run }); mocks.checkpoint.mockResolvedValue(true);
    mocks.create.mockResolvedValue({ id: "fixture-job" });
    await refreshPipelineNxtSource({ actor: { id: 1 }, origin: "https://app.test", action: "continue" });
    expect(mocks.checkpoint).toHaveBeenCalledOnce(); expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.get).not.toHaveBeenCalled(); expect(mocks.save.mock.calls[0][2]).toBeNull();
    expect(mocks.save.mock.calls[0][1].query).toMatchObject({ stage: "poll", jobId: "fixture-job" });
  });
  it("publishes targeted native rows with prior global freshness and removes temporary scope IDs", async () => {
    const run = plan(baseline(), { action: "query" });
    Object.assign(run, { phase: "list", queryConstituentIds: ["100"], queryConstituentCount: 1, queryBatch: 0,
      names: { "100": "Saved Name" }, nameCheckedAt: { "100": new Date(now()).toISOString() } });
    const prior = normalizePipelineNxtRow(remote("9", { constituent_id: "999" }), "2026-01-01");
    mocks.claim.mockResolvedValue({ ...baseline({ published_rows: [prior] }), run });
    await refreshPipelineNxtSource({ actor: { id: 1 }, origin: "https://app.test", action: "continue" });
    const [, saved, rows] = mocks.save.mock.calls[0];
    expect(rows).toHaveLength(2); expect(rows[1]).toEqual(prior);
    expect(saved).toMatchObject({ status: "complete", mode: "query", queryConstituentCount: 1, publicationMeta: { ...metadata, scope: "query" } });
    expect(saved).not.toHaveProperty("queryConstituentIds"); expect(saved).not.toHaveProperty("query");
  });
});
