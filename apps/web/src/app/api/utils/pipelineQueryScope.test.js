import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ metadata: vi.fn(), create: vi.fn(), poll: vi.fn(), download: vi.fn() }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: mocks.metadata, createBlackbaudQueryJob: mocks.create,
  getBlackbaudQueryJob: mocks.poll, downloadBlackbaudQueryResultWithMetadata: mocks.download }));
import { advancePipelineScope, inspectPipelineScope, parsePipelineScope, pipelineScopeResultUrl, pipelineScopeTransport, savedPipelineQueryScope, mergePipelineQueryCoverage } from "./pipelineQueryScope";

const definition = () => ({ id: -695249, type: "Constituent", type_id: 18, can_execute: true, result_layout: "SingleRow", select_fields: [],
  child_selects: [{ select_fields: [{ query_field: { id: 349, available_field_name: "System Record ID", selected_field_name: "System Record ID",
    node_path: [{ id: "296", name: "Constituent Information" }] } }] }] });
const csv = text => ({ body: new Uint8Array(new TextEncoder().encode(text)), contentType: "text/csv" });
const now = () => Date.parse("2026-12-08T20:00:00Z");
const fresh = () => ({ queryId: "-695249", phase: "query", query: { stage: "metadata" } });
const completed = { id: "fictional-job", status: "Completed", row_count: 2, sas_uri: "https://nsa-pusa01.app.blackbaud.net/result?token=secret" };
beforeEach(() => {
  vi.clearAllMocks(); mocks.metadata.mockResolvedValue(definition()); mocks.create.mockResolvedValue({ id: "fictional-job" });
  mocks.poll.mockResolvedValue(completed); mocks.download.mockResolvedValue(csv("System Record ID,Opportunity Import ID\n100,not-an-api-id\n101,ignored\n"));
});
describe("verified query prospect scope", () => {
  it("retains older per-person evidence without renewing it during an empty query", () => {
    const earlier = "2026-12-01T00:00:00Z", later = "2026-12-08T00:00:00Z", prior = { "100": earlier };
    expect(mergePipelineQueryCoverage(prior)).toEqual(prior);
    expect(mergePipelineQueryCoverage(prior, ["101"], later)).toEqual({ "100": earlier, "101": later });
    expect(mergePipelineQueryCoverage({ "100": later }, ["100"], earlier)).toEqual({ "100": later });
    expect(prior).toEqual({ "100": earlier });
  });
  it.each([[], "bad", { "001": "2026-01-01" }, { "100": null }, { "100": "bad" }])("rejects malformed saved coverage (%j)", value => {
    expect(() => mergePipelineQueryCoverage(value)).toThrow();
  });
  it("accepts only a bounded, verified prior cohort for this query", () => {
    const scope = { queryId: "-695249", constituentIds: ["100"], checkedAt: new Date(now()).toISOString() };
    expect(savedPipelineQueryScope({})).toBeNull();
    expect(savedPipelineQueryScope({ queryScope: scope })).toEqual(scope);
    for (const change of [{ queryId: "-1" }, { constituentIds: ["100", "100"] }, { constituentIds: [100] },
      { constituentIds: ["001"] }, { constituentIds: null }, { checkedAt: "invalid" },
      { constituentIds: Array.from({ length: 5001 }, (_, i) => String(i + 1)) }]) {
      expect(() => savedPipelineQueryScope({ queryScope: { ...scope, ...change } })).toThrow();
    }
  });
  it("requires the constituent system ID by field provenance, not a misleading label", () => {
    expect(inspectPipelineScope(definition())).toMatchObject({ header: "System Record ID", fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) });
    for (const change of [{ id: 425 }, { available_field_name: "Constituent ID" }, { node_path: [{ id: "999" }] },
      { node_path: [{ id: "296" }, { id: "spouse" }] }]) {
      const query = definition(); Object.assign(query.child_selects[0].select_fields[0].query_field, change);
      expect(() => inspectPipelineScope(query)).toThrow();
    }
  });
  it.each([{ id: -1 }, { type_id: 1 }, { type: "Gift" }, { result_layout: "Unknown" }, { can_execute: false },
    { has_ask_fields: true }, { child_selects: [] }, { select_fields: {} }])("rejects invalid or interactive definitions", change => {
    expect(() => inspectPipelineScope({ ...definition(), ...change })).toThrow();
  });
  it("accepts multirow but rejects ambiguous own-ID outputs", () => {
    expect(inspectPipelineScope({ ...definition(), result_layout: "MultiRow" }).header).toBe("System Record ID");
    const query = definition(); query.child_selects.push(query.child_selects[0]);
    expect(() => inspectPipelineScope(query)).toThrow();
  });
  it("fingerprints criteria and single-row limits but ignores changing last-run timestamps", () => {
    const query = definition(), fingerprint = inspectPipelineScope(query).fingerprint;
    expect(inspectPipelineScope({ ...query, date_last_run: "later" }).fingerprint).toBe(fingerprint);
    expect(inspectPipelineScope({ ...query, filter_fields: [{ operator: "Equals", value: "changed" }] }).fingerprint).not.toBe(fingerprint);
    query.child_selects[0].count = 3;
    expect(inspectPipelineScope(query).fingerprint).not.toBe(fingerprint);
  });
  it("keeps only exact system IDs, deduplicating people without using any opportunity slot", () => {
    expect(parsePipelineScope(csv("System Record ID,Opportunity Import ID,Amount Asked\n100,abc,$999\n100,def,$123\n101,ghi,$0\n"), 3, "System Record ID"))
      .toEqual(["100", "101"]);
    expect(parsePipelineScope(csv("System Record ID\n"), 0, "System Record ID")).toEqual([]);
  });
  it.each(["0", "-1", "1.0", "1e3", "001", "abc", "", "10000000000000000"])("rejects unsafe IDs (%s)", id => {
    expect(() => parsePipelineScope(csv(`System Record ID,Name\n${id},Fictional\n`), 1, "System Record ID")).toThrow();
  });
  it("rejects truncated files, wrong MIME, duplicate headers, ambiguous counts and oversized scopes", () => {
    const file = csv("System Record ID\n100\n");
    for (const count of [null, -1, 1.2, 2, "1"]) expect(() => parsePipelineScope(file, count, "System Record ID")).toThrow();
    expect(() => parsePipelineScope({ ...file, contentType: "text/html" }, 1, "System Record ID")).toThrow();
    expect(() => parsePipelineScope(csv("System Record ID,System Record ID\n100,200"), 1, "System Record ID")).toThrow();
    expect(() => parsePipelineScope(file, 1, "Gift System Record ID")).toThrow();
    expect(() => parsePipelineScope(csv(`System Record ID\n${Array.from({ length: 5001 }, (_, i) => i + 1).join("\n")}`), 5001, "System Record ID")).toThrow();
  });
  it.each(["http://nsa-pusa01.app.blackbaud.net/file", "https://evil.test/file", "https://api.sky.blackbaud.com.evil.test/file",
    "https://user:secret@nsa-pusa01.app.blackbaud.net/file", "https://nsa-pusa01.app.blackbaud.net:444/file", "https://nsa-pusa01.app.blackbaud.net/file#hash"])("rejects unsafe download URLs", uri => {
    expect(() => pipelineScopeResultUrl(uri)).toThrow();
  });
});
describe("resumable bounded query reads", () => {
  const options = () => ({ query: pipelineScopeTransport({ id: 7 }, "https://app.test"), checkpoint: vi.fn().mockResolvedValue(true), now });
  it.each([{ current: ["101", "102"] }, { current: [] }])("also checks people who left the query, without equating query absence with deletion ($current)", ({ current }) => {
    const run = fresh(); Object.assign(run.query, inspectPipelineScope(definition()), { stage: "verify" });
    run.queryConstituentIds = current;
    run.priorQueryScope = { queryId: "-695249", constituentIds: ["100", "101"], checkedAt: new Date(now() - 1000).toISOString() };
    return advancePipelineScope(run, options()).then(() => {
      expect(run.queryConstituentIds).toEqual(current);
      expect(run.queryConstituentCount).toBe(current.length);
      expect(new Set(run.queryScanConstituentIds)).toEqual(new Set([...current, "100", "101"]));
      expect(run.phase).toBe("list");
      expect(run.queryRecheckedCount).toBe(current.length ? 1 : 2);
    });
  });
  it("fences one submission, spaces polls, verifies the result, and persists no names, amounts or signed URLs", async () => {
    const run = fresh(), deps = options();
    await advancePipelineScope(run, deps);
    expect(run.query.stage).toBe("create"); expect(mocks.create).not.toHaveBeenCalled();
    await advancePipelineScope(run, deps);
    expect(deps.checkpoint).toHaveBeenCalledOnce(); expect(mocks.create).toHaveBeenCalledOnce();
    expect(deps.checkpoint.mock.invocationCallOrder[0]).toBeLessThan(mocks.create.mock.invocationCallOrder[0]);
    await advancePipelineScope(run, deps); expect(mocks.poll).not.toHaveBeenCalled();
    deps.now = () => now() + 3000;
    await advancePipelineScope(run, deps); expect(run.query.stage).toBe("download");
    await advancePipelineScope(run, deps); expect(run.phase).toBe("query");
    await advancePipelineScope(run, deps);
    expect(run).toMatchObject({ phase: "list", queryConstituentIds: ["100", "101"], queryConstituentCount: 2, queryBatch: 0 });
    expect(JSON.stringify(run)).not.toMatch(/secret|not-an-api-id|sas_uri/);
    expect(mocks.metadata).toHaveBeenCalledTimes(2);
    expect(mocks.create).toHaveBeenCalledWith({ userId: 7, authUserId: 7, origin: "https://app.test", queryId: "-695249", timeoutMs: 8000, maxRetries: 0 });
    expect(mocks.download).toHaveBeenCalledWith(completed.sas_uri, expect.objectContaining({ maxBytes: 12 * 1024 * 1024, redirect: "error", authUserId: 7 }));
  });
  it("does not submit after a lease is lost, or silently resubmit an uncertain job", async () => {
    const deps = options(); deps.checkpoint.mockResolvedValue(false);
    const run = fresh(); run.query.stage = "create";
    await expect(advancePipelineScope(run, deps)).rejects.toMatchObject({ restartRequired: true });
    expect(mocks.create).not.toHaveBeenCalled();
    deps.checkpoint.mockResolvedValue(true); run.query.stage = "create";
    mocks.create.mockRejectedValue(new Error("secret timeout"));
    await expect(advancePipelineScope(run, deps)).rejects.toMatchObject({ restartRequired: true });
    expect(run.query.stage).toBe("creating");
    await expect(advancePipelineScope(run, deps)).rejects.toMatchObject({ restartRequired: true });
    expect(mocks.create).toHaveBeenCalledOnce();
  });
  it("preserves a provider pause for the outer worker without retrying immediately", async () => {
    const run = fresh(); run.query.stage = "create";
    mocks.create.mockRejectedValue({ httpStatus: 429, retryAfterMs: 120000 });
    await expect(advancePipelineScope(run, options())).rejects.toMatchObject({ httpStatus: 429 });
    expect(run.query.stage).toBe("create"); expect(mocks.create).toHaveBeenCalledOnce();
  });
  it("keeps a running job and enforces a finite polling budget", async () => {
    const run = fresh(); Object.assign(run.query, { stage: "poll", jobId: completed.id, polls: 0 });
    mocks.poll.mockResolvedValue({ id: completed.id, status: "Running" });
    await advancePipelineScope(run, options()); expect(run.query).toMatchObject({ stage: "poll", polls: 1, nextPollAt: "2026-12-08T20:00:03.000Z" });
    run.query.polls = 30; run.query.nextPollAt = null;
    await expect(advancePipelineScope(run, options())).rejects.toMatchObject({ restartRequired: true });
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it.each([{ id: "other-job" }, { status: "Failed" }, { status: "Unexpected" }])("rejects a different or failed job", change => {
    const run = fresh(); Object.assign(run.query, { stage: "poll", jobId: completed.id, polls: 0 });
    mocks.poll.mockResolvedValue({ ...completed, ...change });
    return expect(advancePipelineScope(run, options())).rejects.toMatchObject({ restartRequired: true });
  });
  it("refuses publication when the query changed while its job was running", async () => {
    const run = fresh(); Object.assign(run.query, inspectPipelineScope(definition()), { stage: "verify" }); run.queryConstituentIds = ["100"];
    mocks.metadata.mockResolvedValue({ ...definition(), filter_fields: [{ value: "changed" }] });
    await expect(advancePipelineScope(run, options())).rejects.toMatchObject({ restartRequired: true });
    expect(run.phase).toBe("query");
  });
  it("marks malformed downloads as requiring a fresh verified query, not an endless resume", async () => {
    const run = fresh(); Object.assign(run.query, { stage: "download", jobId: completed.id, header: "System Record ID" });
    mocks.download.mockResolvedValue(csv("System Record ID\n100\n"));
    await expect(advancePipelineScope(run, options())).rejects.toMatchObject({ restartRequired: true });
    expect(run.queryConstituentIds).toBeUndefined(); expect(run.phase).toBe("query");
  });
});
