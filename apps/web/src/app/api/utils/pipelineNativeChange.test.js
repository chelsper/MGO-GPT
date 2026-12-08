// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => Object.fromEntries(["provider", "read", "claim", "complete", "reject", "receipts", "gifts", "verifyGift"].map(key => [key, vi.fn()])));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: m.provider }));
vi.mock("./pipelineNativeStore", () => ({ readNativeContext: m.read, claimNativeChange: m.claim, completeNativeChange: m.complete, rejectNativeChange: m.reject, nativeFundingReceipts: m.receipts }));
vi.mock("./pipelineFundingGifts", () => ({ listPipelineFundingGifts: m.gifts, verifyPipelineFundingGift: m.verifyGift }));
import { nativePipelineOperation, nativePipelineFundingSummary } from "./pipelineNativeChange";
const row = { id: "nxt:900", blackbaud_opportunity_id: "900", blackbaud_constituent_id: "100", constituent_name: "Fictional donor", fundraiser_ids: ["1"], title: "Original", current_stage: "Cultivation" };
const remote = { id: "900", constituent_id: "100", name: "Original", status: "Cultivation", ask_amount: { value: 100 }, expected_date: "2027-05-01" };
const input = { id: "nxt:900", actor: { id: 1, role: "admin", active: true }, origin: "https://app.test", query: new URLSearchParams() };
beforeEach(() => {
  vi.clearAllMocks(); m.read.mockResolvedValue({ row, source: { run: { status: "complete" } }, pending: null });
  m.provider.mockReset().mockResolvedValue(remote); m.claim.mockResolvedValue(); m.complete.mockResolvedValue();
  m.verifyGift.mockResolvedValue(null); m.receipts.mockResolvedValue([]);
});
async function edit(extra = {}) {
  const context = await nativePipelineOperation(input, "read");
  return { ...input, body: { operation: "edit", version: context.version, fields: { name: "Changed" }, ...extra } };
}
it.each(["mgo", "advancement_services", "executive", "unknown"])("denies %s before reading donor data or calling NXT", async role => {
  await expect(nativePipelineOperation({ ...input, actor: { ...input.actor, role } }, "read")).rejects.toMatchObject({ status: 403 });
  expect(m.read).not.toHaveBeenCalled(); expect(m.provider).not.toHaveBeenCalled();
});
it("denies inactive administrators and incomplete refreshes without calling NXT", async () => {
  await expect(nativePipelineOperation({ ...input, actor: { ...input.actor, active: false } }, "read")).rejects.toMatchObject({ status: 403 });
  m.read.mockResolvedValueOnce({ row, source: { run: { status: "paused" } } });
  await expect(nativePipelineOperation(input, "read")).rejects.toThrow(/Finish the current/); expect(m.provider).not.toHaveBeenCalled();
});
it("reads by exact native identity, then claims intent before a single nonretrying PATCH and verifies", async () => {
  const request = await edit(); m.provider.mockClear();
  m.provider.mockResolvedValueOnce(remote).mockResolvedValueOnce({}).mockResolvedValueOnce({ ...remote, name: "Changed" });
  expect(await nativePipelineOperation(request, "save")).toMatchObject({ state: "complete" });
  expect(m.provider.mock.calls.map(call => call[1].method)).toEqual(["GET", "PATCH", "GET"]);
  expect(m.claim.mock.invocationCallOrder[0]).toBeLessThan(m.provider.mock.invocationCallOrder[1]);
  expect(m.provider.mock.calls[1][1]).toMatchObject({ maxRetries: 0, authUserId: 1, body: { name: "Changed" } });
  expect(m.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ title: "Changed", constituent_name: "Fictional donor", fundraiser_ids: ["1"] }));
});
it("rejects changed live values or changed snapshot revisions without claiming a write", async () => {
  const request = await edit(); m.provider.mockResolvedValueOnce({ ...remote, name: "Someone else's edit" });
  await expect(nativePipelineOperation(request, "save")).rejects.toThrow(/changed/); expect(m.claim).not.toHaveBeenCalled();
});
it("rejects a different constituent identity before saving", async () => {
  const request = await edit(); m.provider.mockResolvedValueOnce({ ...remote, constituent_id: "101" });
  await expect(nativePipelineOperation(request, "save")).rejects.toThrow(/different opportunity/); expect(m.claim).not.toHaveBeenCalled();
});
it.each(["timeout", "post-write-read", "database"])("holds uncertain %s results, and never replays a pending write", async failure => {
  const request = await edit(); m.provider.mockClear().mockResolvedValueOnce(remote);
  if (failure === "timeout") m.provider.mockRejectedValueOnce(new Error("timeout"));
  else { m.provider.mockResolvedValueOnce({}); if (failure === "post-write-read") m.provider.mockRejectedValueOnce(new Error("offline"));
    else { m.provider.mockResolvedValueOnce({ ...remote, name: "Changed" }); m.complete.mockRejectedValueOnce(new Error("db offline")); } }
  expect(await nativePipelineOperation(request, "save")).toMatchObject({ state: "pending" });
  const receipt = m.claim.mock.calls[0][0];
  m.read.mockResolvedValue({ row, source: {}, pending: receipt }); m.provider.mockClear().mockResolvedValue({ ...remote, name: "Changed" });
  expect(await nativePipelineOperation(request, "save")).toMatchObject({ state: "pending" }); expect(m.provider).not.toHaveBeenCalled();
  expect(await nativePipelineOperation(input, "verify")).toMatchObject({ state: "complete" });
  expect(m.provider.mock.calls.map(call => call[1].method)).toEqual(["GET"]); expect(m.reject).not.toHaveBeenCalled();
});
it("releases a definitely rejected write without modifying the saved source", async () => {
  const request = await edit(); m.provider.mockResolvedValueOnce(remote).mockRejectedValueOnce({ httpStatus: 422 });
  await expect(nativePipelineOperation(request, "save")).rejects.toMatchObject({ status: 422 });
  expect(m.reject).toHaveBeenCalledOnce(); expect(m.complete).not.toHaveBeenCalled();
});
it("lists gifts only after administrator and saved identity checks", async () => {
  m.gifts.mockResolvedValue({ gifts: [] });
  await nativePipelineOperation({ ...input, query: new URLSearchParams("gifts=1") }, "read");
  expect(m.gifts).toHaveBeenCalledWith(expect.objectContaining({ identity: { nxtId: "900", constituentId: "100" } }));
  expect(m.provider).not.toHaveBeenCalled();
});
it("can link a verified gift to an already-funded record without rewriting NXT", async () => {
  const funded = { ...remote, status: "Funded", funded_amount: { value: 100 }, funded_date: "2026-12-08" };
  m.provider.mockResolvedValue(funded); const request = await edit({ fields: {}, confirmFunding: true, fundingGift: { id: "500", version: "test" } });
  m.verifyGift.mockResolvedValue({ id: "500", amount: 100, appliedAmount: 100, constituentId: "100", date: "2026-12-08" }); m.provider.mockClear();
  expect(await nativePipelineOperation(request, "save")).toMatchObject({ state: "complete" });
  expect(m.provider.mock.calls.map(call => call[1].method)).toEqual(["GET", "GET"]);
  expect(m.claim.mock.calls[0][0].funding_gift.id).toBe("500");
});
it("does not show a completed confirmation badge for a later changed funding amount", async () => {
  m.read.mockResolvedValue({ row: { ...row, current_stage: "Funded", closed_amount: 90, close_date: "2026-12-08" }, source: {} });
  m.receipts.mockResolvedValue([{ id: "receipt", constituent_id: "100", state: "complete", before_remote: {}, patch: { status: "Funded", funded_amount: { value: 100 }, funded_date: "2026-12-08T00:00:00Z" }, completed_at: "2026-12-08" }]);
  expect((await nativePipelineFundingSummary("nxt:900")).confirmation.state).toBe("unverified"); expect(m.provider).not.toHaveBeenCalled();
});
it("holds a gift-only selection if NXT funding changes before verification", async () => {
  const funded = { ...remote, status: "Funded", funded_amount: { value: 100 }, funded_date: "2026-12-08" };
  m.provider.mockResolvedValue(funded); const request = await edit({ fields: {}, confirmFunding: true, fundingGift: { id: "500", version: "test" } });
  m.verifyGift.mockResolvedValue({ id: "500", amount: 100, appliedAmount: 100, constituentId: "100", date: "2026-12-08" });
  m.provider.mockClear().mockResolvedValueOnce(funded).mockResolvedValueOnce({ ...funded, funded_amount: { value: 90 } });
  expect(await nativePipelineOperation(request, "save")).toMatchObject({ state: "pending" });
  expect(m.complete).not.toHaveBeenCalled(); expect(m.reject).not.toHaveBeenCalled();
  expect(m.provider.mock.calls.map(call => call[1].method)).toEqual(["GET", "GET"]);
});
