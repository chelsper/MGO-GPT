import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ provider: vi.fn(), load: vi.fn(), claim: vi.fn(), complete: vi.fn(), reject: vi.fn(), receipt: vi.fn() }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: mocks.provider }));
vi.mock("./pipelineOpportunityStore", async (original) => ({ ...(await original()), loadPipelineCopies: mocks.load, claimPipelineChange: mocks.claim,
  completePipelineChange: mocks.complete, rejectPipelineChange: mocks.reject, getPipelineReceipt: mocks.receipt }));
vi.mock("./sql", () => ({ default: vi.fn() }));
import { getPipelineEditor, savePipelineChange, verifyPipelineChange } from "./pipelineOpportunityChange";
import { buildPipelinePatch, pipelineVersion, remoteOpportunityValues, pipelineReceiptConfirmed } from "./pipelineOpportunityValues";
import { fundingGiftValues, fundingGiftVersion } from "./pipelineFundingGifts";

const copy = (id, user) => ({ id, user_id: user, blackbaud_opportunity_id: "900", blackbaud_constituent_id: "100", revision: "2026-09-01 10:00:00+00", checked_revision: null,
  current_stage: "Cultivation", opportunity_status: "Active", closed_amount: null, close_date: null });
const copies = [copy(1, 10), copy(2, 20)];
const remote = { id: "900", constituent_id: "100", name: "Scholarship", status: "Cultivation", purpose: "Campaign", ask_amount: { value: 1000 }, expected_date: "2027-05-01" };
const identity = { nxtId: "900", constituentId: "100" };
const values = () => remoteOpportunityValues(remote, identity);
const input = (extra = {}) => ({ id: "1", actor: { id: 10, role: "mgo" }, origin: "https://example.test",
  body: { operation: "edit", version: pipelineVersion(copies, values()), fields: { name: "Updated" } }, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.load.mockResolvedValue(copies); mocks.provider.mockReset().mockResolvedValue(remote);
  mocks.claim.mockResolvedValue(); mocks.complete.mockResolvedValue(); mocks.reject.mockResolvedValue();
});

describe("pipeline role and edit validation", () => {
  it.each(["executive", "advancement_services", "unknown"])("denies %s writes before any NXT call", async role => {
    await expect(getPipelineEditor(input({ actor: { id: 10, role } }))).rejects.toMatchObject({ status: 403 });
    expect(mocks.provider).not.toHaveBeenCalled();
  });
  it("denies nonowners and MGO archives, but allows an actual joint owner", async () => {
    await expect(savePipelineChange(input({ actor: { id: 99, role: "mgo" } }))).rejects.toMatchObject({ status: 403 });
    const archive = input(); archive.body.operation = "archive";
    await expect(savePipelineChange(archive)).rejects.toMatchObject({ status: 403 });
    expect(mocks.provider).not.toHaveBeenCalled();
    expect(await getPipelineEditor(input({ actor: { id: 20, role: "mgo" } }))).toMatchObject({ state: "ready", copyCount: 2 });
  });
  it("rejects unlinked or conflicting copies, never creates an opportunity", async () => {
    mocks.load.mockResolvedValue([{ ...copies[0], blackbaud_opportunity_id: null }]);
    await expect(getPipelineEditor(input())).rejects.toMatchObject({ status: 409 });
    mocks.load.mockResolvedValue([copies[0], { ...copies[1], blackbaud_constituent_id: "200" }]);
    await expect(getPipelineEditor(input())).rejects.toMatchObject({ status: 409 });
    expect(mocks.provider).not.toHaveBeenCalled();
  });
  it("rejects changed NXT values and never makes a write", async () => {
    mocks.provider.mockResolvedValue({ ...remote, name: "Someone else's new name" });
    await expect(savePipelineChange(input())).rejects.toMatchObject({ status: 409 });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.provider).toHaveBeenCalledTimes(1);
  });
  it.each([{ ask_amount: -1 }, { ask_amount: "1,000" }, { expected_date: "2027-02-30" }, { expected_date: "" }, { user_id: 99 }, { name: "" }])("rejects invalid edit %j", fields => {
    expect(() => buildPipelinePatch({ ...input().body, fields }, values())).toThrow();
  });
  it("keeps zero, normalizes dates, and sends only changed fields", () => {
    expect(buildPipelinePatch({ ...input().body, fields: { name: remote.name, ask_amount: "0", expected_date: "2028-01-01" } }, values()))
      .toEqual({ ask_amount: { value: 0 }, expected_date: "2028-01-01T00:00:00Z" });
  });
});

describe("durable NXT update and reconciliation", () => {
  it("requires matching funding even when a gift-only receipt has no changed fields", () => {
    const receipt = { patch: {}, before_remote: { funded_date: "2026-12-02" }, funding_gift: { appliedAmount: 250 } };
    const current = { status: "Funded", funded_amount: 250, funded_date: "2026-12-02" };
    expect(pipelineReceiptConfirmed(receipt, current)).toBe(true);
    for (const change of [{ status: "Cultivation" }, { funded_amount: 300 }, { funded_date: "2026-12-03" }])
      expect(pipelineReceiptConfirmed(receipt, { ...current, ...change })).toBe(false);
  });
  it("adds a gift to an already funded opportunity without resending unchanged NXT fields", async () => {
    const funded = { ...remote, status: "Funded", funded_amount: { value: 250 }, funded_date: "2026-12-02" };
    const rawGift = { id: "555", constituent_id: "100", amount: { value: 500 }, date: "2026-12-02", type: "PledgePayment" };
    const request = input(); request.body = { ...request.body, confirmFunding: true,
      version: pipelineVersion(copies, remoteOpportunityValues(funded, identity)),
      fundingGift: { id: "555", version: fundingGiftVersion(fundingGiftValues(rawGift, "100")) },
      fields: { status: "Funded", funded_amount: "250", funded_date: "2026-12-02" } };
    mocks.provider.mockResolvedValueOnce(funded).mockResolvedValueOnce(rawGift).mockResolvedValueOnce(funded);
    expect(await savePipelineChange(request)).toMatchObject({ state: "complete" });
    expect(mocks.claim.mock.calls[0][0]).toMatchObject({ patch: {}, funding_gift: { id: "555", appliedAmount: 250 } });
    expect(mocks.provider.mock.calls.every(call => call[1].method === "GET")).toBe(true);
    expect(mocks.complete).toHaveBeenCalledOnce();
  });
  it("persists the verified gift before funding and recovers it without a second NXT write", async () => {
    const rawGift = { id: "555", constituent_id: "100", amount: { value: 500 }, date: "2026-12-02", type: "PledgePayment" };
    const request = input(); request.body = { ...request.body, confirmFunding: true,
      fundingGift: { id: "555", version: fundingGiftVersion(fundingGiftValues(rawGift, "100")) },
      fields: { status: "Funded", funded_amount: "250", funded_date: "2026-12-02" } };
    mocks.provider.mockResolvedValueOnce(remote).mockResolvedValueOnce(rawGift).mockRejectedValueOnce(new Error("response lost"));
    expect(await savePipelineChange(request)).toMatchObject({ state: "pending" });
    const receipt = { ...mocks.claim.mock.calls[0][0], state: "pending" };
    expect(receipt.funding_gift).toMatchObject({ id: "555", amount: 500, appliedAmount: 250, constituentId: "100" });
    expect(receipt.patch).not.toHaveProperty("fundingGift");
    expect(mocks.claim.mock.invocationCallOrder[0]).toBeLessThan(mocks.provider.mock.invocationCallOrder[2]);
    mocks.load.mockResolvedValue(copies.map(copy => ({ ...copy, pipeline_change_id: receipt.id })));
    mocks.receipt.mockResolvedValue(receipt);
    mocks.provider.mockResolvedValue({ ...remote, status: "Funded", funded_amount: { value: 250 }, funded_date: "2026-12-02" });
    expect(await verifyPipelineChange(input())).toMatchObject({ state: "complete", message: expect.stringContaining("app only") });
    expect(mocks.complete).toHaveBeenCalledWith(receipt, expect.objectContaining({ closed_amount: 250 }));
    expect(mocks.provider.mock.calls.filter(call => call[1].method === "PATCH")).toHaveLength(1);
  });
  it("funds through the same one-PATCH verified workflow, without creating a gift", async () => {
    const request = input(); request.body = { ...request.body, confirmFunding: true, fields: { status: "Funded", funded_amount: "500", funded_date: "2026-12-02" } };
    mocks.provider.mockResolvedValueOnce(remote).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...remote, status: "Funded", funded_amount: { value: 500 }, funded_date: "2026-12-02" });
    expect(await savePipelineChange(request)).toMatchObject({ state: "complete" });
    expect(mocks.provider.mock.calls.map(call => call[1].method)).toEqual(["GET", "PATCH", "GET"]);
    expect(mocks.provider.mock.calls[1][1].body).toEqual({ status: "Funded", funded_amount: { value: 500 }, funded_date: "2026-12-02T00:00:00Z" });
    expect(mocks.complete.mock.calls[0][1]).toMatchObject({ current_stage: "Funded", closed_amount: 500, close_date: "2026-12-02" });
  });
  it("requires funding confirmation, amount and date before claiming or writing", async () => {
    for (const fields of [{ status: "Funded" }, { status: "Funded", funded_amount: 0, funded_date: "2026-12-02" }, { status: "Funded", funded_amount: 100 }]) {
      const request = input(); request.body = { ...request.body, confirmFunding: true, fields };
      await expect(savePipelineChange(request)).rejects.toMatchObject({ status: 400 });
    }
    const request = input(); request.body.fields = { status: "Funded", funded_amount: 100, funded_date: "2026-12-02" };
    await expect(savePipelineChange(request)).rejects.toMatchObject({ status: 400 });
    expect(mocks.claim).not.toHaveBeenCalled();
  });
  it("claims before one non-retrying PATCH, verifies then fans out", async () => {
    mocks.provider.mockResolvedValueOnce(remote).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...remote, name: "Updated" });
    expect(await savePipelineChange(input())).toMatchObject({ state: "complete" });
    expect(mocks.claim).toHaveBeenCalledOnce();
    const claim = mocks.claim.mock.calls[0][0];
    expect(claim.copies).toHaveLength(2); expect(claim.actor_id).toBe(10);
    expect(mocks.claim.mock.invocationCallOrder[0]).toBeLessThan(mocks.provider.mock.invocationCallOrder[1]);
    expect(mocks.provider.mock.calls.map(call => call[1].method)).toEqual(["GET", "PATCH", "GET"]);
    expect(mocks.provider.mock.calls[1][1]).toMatchObject({ body: { name: "Updated" }, maxRetries: 0, authUserId: 10 });
    expect(mocks.complete).toHaveBeenCalledWith(claim, expect.objectContaining({ title: "Updated", estimated_amount: 1000 }));
  });
  it("retains history for an Admin archive and sends only inactive:true", async () => {
    mocks.provider.mockResolvedValueOnce(remote).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...remote, inactive: true });
    const request = input({ actor: { id: 99, role: "admin" } });
    request.body = { ...request.body, operation: "archive", confirmArchive: true };
    expect(await savePipelineChange(request)).toMatchObject({ state: "complete" });
    expect(mocks.provider.mock.calls[1][1].body).toEqual({ inactive: true });
    expect(mocks.complete.mock.calls[0][1]).toMatchObject({ opportunity_status: "Archived", current_stage: "Cultivation" });
  });
  it("holds uncertain writes and verifies without replay", async () => {
    mocks.provider.mockResolvedValueOnce(remote).mockRejectedValueOnce(new Error("timeout"));
    expect(await savePipelineChange(input())).toMatchObject({ state: "pending" });
    expect(mocks.reject).not.toHaveBeenCalled(); expect(mocks.complete).not.toHaveBeenCalled();
    const receipt = { ...mocks.claim.mock.calls[0][0], state: "pending" };
    mocks.load.mockResolvedValue(copies.map(row => ({ ...row, pipeline_change_id: receipt.id })));
    mocks.receipt.mockResolvedValue(receipt);
    const count = mocks.provider.mock.calls.length;
    expect(await savePipelineChange(input())).toMatchObject({ state: "pending" });
    expect(mocks.provider).toHaveBeenCalledTimes(count);
    mocks.provider.mockResolvedValue({ ...remote, name: "Updated" });
    expect(await verifyPipelineChange(input())).toMatchObject({ state: "complete" });
    expect(mocks.provider.mock.calls.filter(call => call[1].method === "PATCH")).toHaveLength(1);
  });
  it("retains a successful-but-lagging write for read-only verification", async () => {
    expect(await savePipelineChange(input())).toMatchObject({ state: "pending" });
    expect(mocks.complete).not.toHaveBeenCalled(); expect(mocks.reject).not.toHaveBeenCalled();
  });
  it("releases only definitive NXT rejections and never changes local fields", async () => {
    mocks.provider.mockResolvedValueOnce(remote).mockRejectedValueOnce(Object.assign(new Error("private provider payload"), { httpStatus: 400 }));
    await expect(savePipelineChange(input())).rejects.toMatchObject({ status: 422, message: expect.stringContaining("NXT rejected") });
    expect(mocks.reject).toHaveBeenCalledOnce(); expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("keeps the receipt when local finalization fails after confirmed NXT success", async () => {
    mocks.provider.mockResolvedValueOnce(remote).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...remote, name: "Updated" });
    mocks.complete.mockRejectedValueOnce(new Error("database unavailable"));
    expect(await savePipelineChange(input())).toMatchObject({ state: "pending" });
    expect(mocks.reject).not.toHaveBeenCalled();
  });
});
