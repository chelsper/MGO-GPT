import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn(), copies: vi.fn() }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: mocks.read, listBlackbaudGifts: mocks.list }));
vi.mock("./pipelineOpportunityStore", () => ({ loadPipelineCopies: mocks.copies }));
import { fundingGiftValues, fundingGiftVersion, getPipelineFundingGifts, verifyPipelineFundingGift } from "./pipelineFundingGifts";
const raw = { id: "555", constituent_id: "100", amount: { value: 500 }, date: "2026-12-02T00:00:00Z", type: "PledgePayment", gift_splits: [{ fund_id: "22" }] };
const copy = { id: 1, user_id: 10, blackbaud_opportunity_id: "900", blackbaud_constituent_id: "100" };
const input = (query = "") => ({ id: "1", actor: { id: 10, role: "mgo" }, origin: "https://example.test", query: new URLSearchParams(query) });
const saveInput = () => ({ ...input(), identity: { nxtId: "900", constituentId: "100" }, body: { operation: "edit", confirmFunding: true },
  patch: { status: "Funded", funded_amount: { value: 100 } }, before: { status: "Solicitation" } });
const choice = () => ({ id: "555", version: fundingGiftVersion(fundingGiftValues(raw, "100")) });
beforeEach(() => {
  vi.clearAllMocks(); mocks.copies.mockResolvedValue([copy]); mocks.read.mockResolvedValue(raw);
  mocks.list.mockResolvedValue({ gifts: [raw], hasMore: true });
});
it("authorizes real pipeline ownership before reading any gifts", async () => {
  for (const actor of [{ id: 99, role: "mgo" }, { id: 10, role: "executive" }]) {
    await expect(getPipelineFundingGifts({ ...input(), actor })).rejects.toMatchObject({ status: 403 });
  }
  expect(mocks.list).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled();
  expect((await getPipelineFundingGifts({ ...input(), actor: { id: 99, role: "admin" } })).gifts).toHaveLength(1);
});
it("lists one bounded page and exposes remaining pages instead of silently truncating", async () => {
  expect(await getPipelineFundingGifts(input("offset=25"))).toMatchObject({ nextOffset: 50, hasMore: true, gifts: [{ id: "555" }] });
  expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ userId: 10, authUserId: 10, maxPages: 1, maxRetries: 0, strictResponse: true,
    searchParams: { constituent_id: "100", offset: 25 } }));
  await expect(getPipelineFundingGifts(input("offset=-1"))).rejects.toMatchObject({ status: 400 });
});
it("looks up an older gift by exact ID, rejects unrelated gifts and pending changes", async () => {
  expect(await getPipelineFundingGifts(input("giftId=555"))).toMatchObject({ gift: { id: "555", amount: 500, version: choice().version } });
  mocks.read.mockResolvedValue({ ...raw, constituent_id: "200" });
  await expect(getPipelineFundingGifts(input("giftId=555"))).rejects.toMatchObject({ status: 400 });
  mocks.copies.mockResolvedValue([{ ...copy, pipeline_change_id: "pending" }]);
  await expect(getPipelineFundingGifts(input())).rejects.toMatchObject({ status: 409 });
});
it("uses authoritative gift fields, permits partial amounts, never writes to NXT", async () => {
  const gift = await verifyPipelineFundingGift({ ...choice(), amount: 99999, constituentId: "fake", fund: "fake" }, saveInput());
  expect(gift).toMatchObject({ id: "555", amount: 500, appliedAmount: 100, fund: "Fund ID 22", constituentId: "100" });
  expect(mocks.read).toHaveBeenCalledWith("/gift/v1/gifts/555", expect.objectContaining({ method: "GET", maxRetries: 0 }));
});
it("rejects altered gift values, excess allocations and unconfirmed selections", async () => {
  await expect(verifyPipelineFundingGift({ ...choice(), version: "a".repeat(64) }, saveInput())).rejects.toThrow(/changed in NXT/);
  await expect(verifyPipelineFundingGift(choice(), { ...saveInput(), patch: { status: "Funded", funded_amount: { value: 501 } } })).rejects.toThrow(/cannot exceed/);
  await expect(verifyPipelineFundingGift(choice(), { ...saveInput(), body: { operation: "archive" } })).rejects.toMatchObject({ status: 400 });
});
it("rejects wrong gift IDs, invalid amounts/dates, and never guesses from soft credits", async () => {
  for (const change of [{ constituent_id: "200", soft_credits: [{ constituent_id: "100" }] }, { amount: -1 }, { amount: true }, { amount: null }, { amount: 1.234 }, { date: "invalid" }]) {
    expect(fundingGiftValues({ ...raw, ...change }, "100")).toBeNull();
  }
  mocks.read.mockResolvedValue({ ...raw, id: "556" });
  await expect(verifyPipelineFundingGift(choice(), saveInput())).rejects.toMatchObject({ status: 400 });
});
