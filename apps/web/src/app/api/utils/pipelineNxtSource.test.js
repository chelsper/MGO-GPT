import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ claim: vi.fn(), read: vi.fn(), save: vi.fn(), names: vi.fn(), get: vi.fn(), connection: vi.fn() }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: mocks.get, getValidBlackbaudConnection: mocks.connection }));
vi.mock("./pipelineNxtSourceStore", () => ({ claimPipelineNxtSource: mocks.claim, readPipelineNxtSource: mocks.read,
  savePipelineNxtSource: mocks.save, savedPipelineConstituentNames: mocks.names }));
vi.mock("./sql", () => ({ default: vi.fn() }));
import { advancePipelineNxtRun, finishPipelineNxtRows, normalizePipelineNxtRow, pipelineNxtStatus, refreshPipelineNxtSource, validatePipelinePage } from "./pipelineNxtSource";

const remote = (id = "10", extra = {}) => ({ id, constituent_id: "100", name: "Fictional scholarship opportunity", status: "Cultivation",
  fundraisers: [{ constituent_id: "200" }], ask_amount: { value: 50000 }, expected_date: "2027-02-01", ...extra });
const fresh = () => ({ phase: "list", offset: 0, total: null, rows: [], names: {}, nameIds: [], nameIndex: 0, missingNames: 0 });
const now = () => Date.parse("2026-12-07T12:00:00Z");
const page = value => ({ value, count: value.length });

describe("bounded read-only NXT pipeline scan", () => {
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
    { value: [remote()], count: 2 },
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
});

describe("pipeline source publication boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.claim.mockResolvedValue({ actor_id: 1, run: null, published_rows: [{ id: "saved" }] });
    mocks.connection.mockResolvedValue({ access_token: "never-output", connected_at: "2026-01-01" });
    mocks.get.mockResolvedValue(page([remote()]));
    mocks.names.mockResolvedValue({ "100": "Fictional Donor" });
    mocks.save.mockResolvedValue(true);
    mocks.read.mockResolvedValue({ actor_id: 1, run: { status: "complete", fetched: 1 }, published_rows: [] });
  });
  it("calls NXT only with GET, the actor connection, zero retries and a bounded timeout", async () => {
    mocks.claim.mockResolvedValue({ actor_id: 1, run: null, published_rows: [] });
    await refreshPipelineNxtSource({ actor: { id: 1 }, origin: "https://app.test", action: "start" });
    expect(mocks.get).toHaveBeenCalledOnce();
    expect(mocks.get.mock.calls[0][1]).toMatchObject({ method: "GET", authUserId: 1, userId: 1, maxRetries: 0, timeoutMs: 8000 });
    expect(mocks.save.mock.calls[0][1]).toMatchObject({ status: "complete" });
    expect(mocks.save.mock.calls[0][2]).toHaveLength(1);
  });
  it("never publishes partial scans or exposes provider errors", async () => {
    mocks.get.mockRejectedValue(new Error("secret bearer token"));
    await refreshPipelineNxtSource({ actor: { id: 1 }, origin: "https://app.test", action: "start" });
    expect(mocks.save.mock.calls[0][2]).toBeNull();
    expect(mocks.save.mock.calls[0][1].status).toBe("paused");
    expect(JSON.stringify(mocks.save.mock.calls)).not.toContain("secret bearer");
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
});
