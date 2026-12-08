import { beforeEach, expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: vi.fn(() => { throw new Error("Live database forbidden"); }) }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: vi.fn(() => { throw new Error("NXT forbidden"); }) }));
const native = vi.hoisted(() => ({ receipts: [] }));
vi.mock("./pipelineNativeStore", () => ({ nativeFundingReceipts: async () => structuredClone(native.receipts) }));
import { readPipelineFundingSummary } from "./pipelineFundingSummary";
const now = new Date("2026-12-02T20:00:00Z");
let copies, links, receipts, db;
const gift = { date: "2026-12-02", amount: "500", appliedAmount: "250", type: "Pledge payment", fund: "Scholarship", identityMatches: true };
const completed = () => ({ id: "receipt", state: "complete", patch: { status: "Funded", funded_amount: { value: 250 }, funded_date: "2026-12-02T00:00:00Z" },
  completed_at: "2026-12-02T18:00:00Z", before_remote: {}, funding_gift: { id: "555", constituentId: "100", date: "2026-12-02", amount: 500, appliedAmount: 250 } });
beforeEach(() => {
  native.receipts = [];
  copies = [1, 2].map(id => ({ id, user_id: id, blackbaud_opportunity_id: "900", blackbaud_constituent_id: "100", current_stage: "Funded",
    opportunity_status: "Closed – Gift Secured", closed_amount: "250", close_date: "2026-12-02", revision: "2026-12-02 18:00:00+00", updated_at: "2026-12-02T18:00:00Z" }));
  links = [{ id: "555", versions: [gift] }]; receipts = [completed()];
  db = vi.fn(async parts => {
    const query = parts.join("?");
    if (query.includes("WITH RECURSIVE linked")) return structuredClone(copies);
    if (query.includes("FROM prospect_opportunity_gift_links")) return structuredClone(links);
    if (query.includes("FROM opportunity_change_receipts")) return structuredClone(receipts);
    throw new Error("Unexpected query");
  });
});
const read = () => readPipelineFundingSummary("1", { db, now });
it("retains native gift selections after portfolio linking without inventing copy confirmation", async () => {
  links = []; receipts = [];
  native.receipts = [{ ...completed(), constituent_id: "100" }];
  const summary = await read();
  expect(summary.gifts).toMatchObject([{ id: "555", amount: 500, appliedAmount: 250, needsReview: false }]);
  expect(summary.confirmation.state).toBe("unverified");
  native.receipts[0].constituent_id = "200";
  expect((await read()).gifts).toEqual([]);
});
it("flags conflicting native and portfolio gift allocations instead of guessing", async () => {
  native.receipts = [{ ...completed(), constituent_id: "100", funding_gift: { ...completed().funding_gift, appliedAmount: 300 } }];
  expect((await read()).gifts).toEqual([{ id: "555", needsReview: true }]);
});
it("shows verified funding, one gift and the partial applied amount using only saved reads", async () => {
  const summary = await read();
  expect(summary).toMatchObject({ source: "saved_app_records", fundedAmount: 250, fundedDate: "2026-12-02", confirmation: { state: "confirmed", confirmedAt: "2026-12-02T18:00:00.000Z" },
    gifts: [{ id: "555", amount: 500, appliedAmount: 250, selectedForFunding: true }] });
  expect(summary.gifts).toHaveLength(1);
  for (const [parts] of db.mock.calls) expect(parts.join("?")).not.toMatch(/\b(UPDATE|INSERT|DELETE|ALTER)\b/);
  expect(JSON.stringify(summary)).not.toMatch(/actor_id|before_remote|copies|user_id/);
});
it("keeps older records unverified rather than calling a last-checked date confirmation", async () => {
  receipts = []; copies.forEach(copy => { copy.nxt_checked_at = "2026-12-02T19:00:00Z"; });
  expect((await read()).confirmation).toEqual({ state: "unverified", confirmedAt: null });
  receipts = [completed()]; copies[1].closed_amount = "300";
  expect((await read()).confirmation.state).toBe("unverified");
});
it("does not reuse a confirmation for a different funded date or amount, or an undone funding", async () => {
  copies.forEach(copy => { copy.close_date = "2026-12-01"; });
  expect((await read()).confirmation.state).toBe("unverified");
  copies.forEach(copy => { copy.current_stage = "Cultivation"; copy.opportunity_status = "Active"; });
  expect(await read()).toMatchObject({ fundedAmount: null, fundedDate: null, confirmation: { state: "not_funded" } });
});
it("does not claim confirmation if a current copy has lost its constituent identity", async () => {
  copies[1].blackbaud_constituent_id = null;
  expect((await read()).confirmation.state).toBe("unverified");
});
it("shows a pending selected gift separately and never calls it confirmed or a completed link", async () => {
  const pending = { ...completed(), id: "pending-id", state: "pending", completed_at: null };
  copies.forEach(copy => { copy.pipeline_change_id = pending.id; copy.current_stage = "Cultivation"; copy.opportunity_status = "Active"; });
  receipts.push(pending); links = [];
  expect(await read()).toMatchObject({ confirmation: { state: "pending", confirmedAt: null }, gifts: [],
    pendingFunding: { amount: 250, date: "2026-12-02", gift: { id: "555", amount: 500, appliedAmount: 250 } } });
});
it("never substitutes the full gift for a missing applied amount", async () => {
  links[0].versions[0] = { ...gift, appliedAmount: null };
  expect((await read()).gifts[0]).toMatchObject({ amount: 500, appliedAmount: null });
});
it("normalizes equivalent amounts, but hides conflicting or mismatched saved links for review", async () => {
  links[0].versions = [gift, { ...gift, amount: "500.00", appliedAmount: "250.00" }];
  expect((await read()).gifts[0]).toMatchObject({ needsReview: false, amount: 500 });
  links[0].versions.push({ ...gift, appliedAmount: "350" });
  expect((await read()).gifts).toEqual([{ id: "555", needsReview: true }]);
  links[0].versions = [{ ...gift, identityMatches: false }];
  expect((await read()).gifts).toEqual([{ id: "555", needsReview: true }]);
});
it("holds inconsistent identities and oversized summaries rather than showing partial details", async () => {
  copies[1].blackbaud_constituent_id = "200";
  await expect(read()).rejects.toMatchObject({ status: 409 }); expect(db).toHaveBeenCalledTimes(1);
  copies[1].blackbaud_constituent_id = "100"; links = Array.from({ length: 201 }, (_, i) => ({ id: String(i + 1), versions: [gift] }));
  await expect(read()).rejects.toMatchObject({ status: 422 });
});
it("requires a fresh read if a save finishes while loading the summary", async () => {
  const implementation = db.getMockImplementation(); let loads = 0;
  db.mockImplementation(async (...args) => {
    if (args[0].join("?").includes("WITH RECURSIVE linked") && ++loads === 2) copies[0].revision = "changed";
    return implementation(...args);
  });
  await expect(read()).rejects.toThrow(/changed while loading/);
});
it("allows legacy local-only opportunities without inventing NXT confirmation", async () => {
  copies.forEach(copy => { copy.blackbaud_opportunity_id = null; copy.shared_opportunity_key = "same-local-opportunity"; }); receipts = [];
  links[0].versions = [{ ...gift, identityMatches: true }];
  expect((await read()).confirmation.state).toBe("unverified");
});
