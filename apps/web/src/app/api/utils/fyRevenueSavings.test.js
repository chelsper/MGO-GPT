// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: vi.fn(() => { throw new Error("Live database forbidden"); }) }));
import { MANUAL_SAVINGS_KEY, publicSavingsState, readDashboardSavings, saveManualSavings } from "./fyRevenueSavings";
const now = new Date("2026-12-02T15:00:00Z"), user = { id: 7, name: "Fictional Administrator" };
const input = { key: null, label: "Contract reduction", category: "operating", amount: "125.01", status: "realized",
  date: "2026-12-01", reason: "Approved expense reduction", confirmed: true };
it("redacts unexpected savings read errors without returning a zero ledger", async () => {
  const result = await readDashboardSavings();
  expect(result.savings).toBeNull();
  expect(result.savingsError).toContain("combined goals wait for savings");
  expect(JSON.stringify(result)).not.toContain("Live database forbidden");
});
function fixture(state = { revision: null }) {
  let stored = structuredClone(state);
  const db = vi.fn(async (strings, ...values) => {
    if (strings[0].startsWith("SELECT")) { expect(values[0]).toBe(MANUAL_SAVINGS_KEY); return [{ payload: structuredClone(stored) }]; }
    expect(values).toContain(MANUAL_SAVINGS_KEY);
    stored = JSON.parse(strings[0].startsWith("INSERT") ? values[1] : values[0]);
    return [{ report_key: MANUAL_SAVINGS_KEY }];
  });
  return { db, user, now, revision: stored.revision, state: () => stored };
}
it("opens an empty ledger without seeding cash or writing anything", () => {
  const f = fixture(), result = publicSavingsState(f.state(), now);
  expect(result.entries).toEqual([]); expect(result.historyCount).toBe(0);
  expect(result.totals.operating.totalCents).toBe(0); expect(f.db).not.toHaveBeenCalled();
});
it("saves exact cents and an audit record in the savings-only key", async () => {
  const f = fixture(); const saved = await saveManualSavings({ ...f, operation: "save", input });
  expect(saved.entries[0]).toMatchObject({ cents: 12501, category: "operating", status: "realized", date: input.date });
  expect(saved.history[0]).toMatchObject({ before: null, userId: 7, by: user.name, reason: input.reason });
  expect(publicSavingsState(f.state(), now)).toEqual(saved);
  await expect(saveManualSavings({ ...f, operation: "save", input })).rejects.toMatchObject({ status: 409 });
});
it("edits, archives and restores without destroying history or accepting amount changes on restore", async () => {
  const f = fixture(); let saved = await saveManualSavings({ ...f, operation: "save", input });
  const key = saved.entries[0].key;
  saved = await saveManualSavings({ ...f, revision: saved.revision, operation: "save", input: { ...input, key, category: "salary", status: "expected", date: "", amount: "200" } });
  expect(saved.totals.salary.expectedCents).toBe(20000); expect(saved.totals.operating.totalCents).toBe(0);
  saved = await saveManualSavings({ ...f, revision: saved.revision, operation: "archive", input: { key, reason: "No longer applies" } });
  expect(saved.totals.salary.totalCents).toBe(0); expect(saved.entries[0].status).toBe("expected");
  await expect(saveManualSavings({ ...f, revision: saved.revision, operation: "save", input: { ...input, key } })).rejects.toMatchObject({ status: 409 });
  saved = await saveManualSavings({ ...f, revision: saved.revision, operation: "restore", input: { key, reason: "Still applies", status: "realized", date: "2026-12-01", confirmed: true, amount: "9999" } });
  expect(saved.totals.salary.realizedCents).toBe(20000); expect(saved.historyCount).toBe(4);
});
it.each([{ amount: "0" }, { amount: "-1" }, { amount: "1e3" }, { amount: "1.001" }, { amount: 1 }, { amount: "Infinity" },
  { category: "__proto__" }, { category: "cash" }, { category: "" }, { status: "received" }, { status: "" }, { confirmed: false },
  { date: "2026-12-03" }, { date: "2026-06-30" }, { date: "2027-02-30" }, { date: "" }, { reason: "" }, { label: "" },
  { key: "missing" }, { key: 0 }, { key: {} }, { date: 0 }, { date: [] }, { userId: 123 }, { label: "x".repeat(151) }, { reason: "x".repeat(501) }])("rejects invalid input %j without writes", async patch => {
  const f = fixture(); await expect(saveManualSavings({ ...f, operation: "save", input: { ...input, ...patch } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it.each(["", "2026-07-01", "2027-06-30"])("allows an optional in-year expected date %s", async date => {
  const f = fixture(); const saved = await saveManualSavings({ ...f, operation: "save", input: { ...input, status: "expected", date } });
  expect(saved.entries[0]).toMatchObject({ status: "expected", date: date || null });
});
it("prevents the same description from being counted in both categories", async () => {
  const f = fixture(); const saved = await saveManualSavings({ ...f, operation: "save", input });
  await expect(saveManualSavings({ ...f, revision: saved.revision, operation: "save", input: { ...input, category: "salary", label: "CONTRACT - REDUCTION" } })).rejects.toMatchObject({ status: 409 });
});
it("holds old fiscal years, wrong-period storage and overflow", async () => {
  const f = fixture();
  await expect(saveManualSavings({ ...f, now: new Date("2027-07-01T15:00:00Z"), operation: "save", input })).rejects.toMatchObject({ status: 409 });
  expect(() => publicSavingsState({ period: "2025-07-01", entries: [] }, now)).toThrow("another fiscal year");
  expect(() => publicSavingsState({ period: "2026-07-01", entries: [
    { category: "operating", status: "realized", cents: Number.MAX_SAFE_INTEGER }, { category: "salary", status: "expected", cents: 1 },
  ] }, now)).toThrow("need review");
});
it("does not claim success when another writer wins publication", async () => {
  const f = fixture(); f.db.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
  await expect(saveManualSavings({ ...f, operation: "save", input })).rejects.toMatchObject({ status: 409 });
});
