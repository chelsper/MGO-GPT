// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: vi.fn(() => { throw new Error("Live database forbidden"); }) }));
import { CONTINGENCY_KEY, publicContingencyState, readDashboardContingency, saveContingencyFunding } from "./fyRevenueContingency";
const now = new Date("2026-12-09T15:00:00Z"), user = { id: 7, name: "Fictional Administrator" };
const input = { key: null, label: "Fallback reserve", goal: "unrestricted", amount: "1000", conservativeAmount: "500", highEndAmount: "1500", conditions: "Finance approval required", reason: "Planning review", confirmed: true };
function fixture(state = { revision: null }) {
  let stored = structuredClone(state);
  const db = vi.fn(async (strings, ...values) => {
    if (strings[0].startsWith("SELECT")) { expect(values[0]).toBe(CONTINGENCY_KEY); return [{ payload: structuredClone(stored) }]; }
    expect(values).toContain(CONTINGENCY_KEY); stored = JSON.parse(strings[0].startsWith("INSERT") ? values[1] : values[0]);
    return [{ report_key: CONTINGENCY_KEY }];
  });
  return { db, now, user, revision: stored.revision, state: () => stored };
}
it("reads an empty ledger without seeding money or writing and redacts read failures", async () => {
  const f = fixture(); expect(publicContingencyState(f.state(), now)).toMatchObject({ entries: [], totals: { unrestricted: { expected: 0 }, salary: { expected: 0 } } });
  expect(f.db).not.toHaveBeenCalled(); const failed = await readDashboardContingency();
  expect(failed.contingency).toBeNull(); expect(failed.contingencyError).toContain("main totals"); expect(JSON.stringify(failed)).not.toContain("Live database");
});
it("saves to its isolated ledger, records the actor, and rejects stale revisions", async () => {
  const f = fixture(); const saved = await saveContingencyFunding({ ...f, operation: "save", input });
  expect(saved.entries[0]).toMatchObject({ cents: 100000, conservativeCents: 50000, highEndCents: 150000, goal: "unrestricted" });
  expect(saved.history[0]).toMatchObject({ before: null, userId: 7, by: user.name, reason: input.reason });
  expect(publicContingencyState(f.state(), now)).toEqual(saved);
  await expect(saveContingencyFunding({ ...f, operation: "save", input })).rejects.toMatchObject({ status: 409 });
});
it("edits goals, archives, and restores without losing history or changing amounts on restore", async () => {
  const f = fixture(); let saved = await saveContingencyFunding({ ...f, operation: "save", input }); const key = saved.entries[0].key;
  saved = await saveContingencyFunding({ ...f, revision: saved.revision, operation: "save", input: { ...input, key, goal: "salary" } });
  expect(saved.totals.unrestricted.expected).toBe(0); expect(saved.totals.salary.expected).toBe(100000);
  saved = await saveContingencyFunding({ ...f, revision: saved.revision, operation: "archive", input: { key, reason: "No longer available" } });
  expect(saved.totals.salary.expected).toBe(0);
  await expect(saveContingencyFunding({ ...f, revision: saved.revision, operation: "save", input: { ...input, key } })).rejects.toMatchObject({ status: 409 });
  saved = await saveContingencyFunding({ ...f, revision: saved.revision, operation: "restore", input: { key, reason: "Available again", confirmed: true, amount: "999999", goal: "unrestricted" } });
  expect(saved.totals.salary.expected).toBe(100000); expect(saved.totals.unrestricted.expected).toBe(0); expect(saved.historyCount).toBe(4);
});
it.each([{ amount: "0" }, { amount: "-1" }, { goal: "__proto__" }, { confirmed: false }, { reason: "" }, { label: "" }, { conditions: "" },
  { key: "missing" }, { key: 0 }, { key: {} }, { userId: 123 }, { conservativeAmount: "1001" }, { highEndAmount: "999" }])("rejects invalid command %j before writes", async patch => {
  const f = fixture(); await expect(saveContingencyFunding({ ...f, operation: "save", input: { ...input, ...patch } })).rejects.toThrow(); expect(f.db).toHaveBeenCalledTimes(1);
});
it("prevents duplicate descriptions even across goals", async () => {
  const f = fixture(); const saved = await saveContingencyFunding({ ...f, operation: "save", input });
  await expect(saveContingencyFunding({ ...f, revision: saved.revision, operation: "save", input: { ...input, label: "FALLBACK - RESERVE", goal: "salary" } })).rejects.toMatchObject({ status: 409 });
});
it("rejects wrong periods, fiscal rollover and concurrent publication", async () => {
  const f = fixture(); expect(() => publicContingencyState({ period: "2025-07-01", entries: [] }, now)).toThrow("another fiscal year");
  await expect(saveContingencyFunding({ ...f, now: new Date("2027-07-01T15:00:00Z"), operation: "save", input })).rejects.toMatchObject({ status: 409 });
  f.db.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
  await expect(saveContingencyFunding({ ...f, operation: "save", input })).rejects.toMatchObject({ status: 409 });
});
