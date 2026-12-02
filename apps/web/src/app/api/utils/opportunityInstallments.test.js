// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: vi.fn(() => { throw new Error("Live DB forbidden"); }) }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: () => { throw new Error("NXT forbidden"); }, getBlackbaudConnection: () => { throw new Error("NXT forbidden"); } }));
import { readOpportunityInstallments, saveOpportunityInstallment, excludeOpportunityInstallment, OPPORTUNITY_INSTALLMENTS_KEY } from "./opportunityInstallments";
import { BUDGET_PLEDGE_CACHE_KEY } from "./fyBudgetPledges";
import { unrestrictedExpectedGoal } from "@/utils/fyBudgetPledges";

const now = new Date("2026-12-02T17:00:00Z"), period = { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" };
const row = { id: 1, user_id: 2, title: "Test scholarship", prospect_name: "Fictional Donor", current_stage: "Solicitation", opportunity_status: "Active",
  blackbaud_constituent_id: "100", blackbaud_opportunity_id: "900", expected_date: "2027-05-01", estimated_amount: 10000 };
function fixture() {
  const states = { [OPPORTUNITY_INSTALLMENTS_KEY]: { revision: null }, [BUDGET_PLEDGE_CACHE_KEY]: { revision: "p1", snapshot: { period, rows: [], refreshedAt: "first" } } };
  const rows = [structuredClone(row), { ...row, id: 2, user_id: 3 }], links = [], writes = [];
  const db = vi.fn(async (strings, ...values) => {
    const query = strings.join("?");
    if (query.includes("SELECT payload")) return [{ payload: structuredClone(states[values[0]]) }];
    if (query.includes("FROM prospect_opportunities")) return structuredClone(rows);
    if (query.includes("FROM users")) return [{ id: 2, name: "Fictional MGO" }];
    if (query.includes("FROM prospect_opportunity_gift_links")) return structuredClone(links);
    const insert = query.includes("INSERT"), key = insert ? values[0] : values[1];
    if ((insert && states[key]?.revision) || (!insert && states[key]?.revision !== values[2])) return [];
    states[key] = JSON.parse(insert ? values[1] : values[0]); writes.push(states[key]);
    return [{ report_key: key }];
  });
  const f = { db, now, rows, links, states, writes, user: { id: 7, name: "Test Manager" } };
  const read = id => readOpportunityInstallments({ ...f, opportunityId: id });
  const save = async (patch = {}, args = {}) => {
    const view = await read("1");
    return saveOpportunityInstallment({ ...f, revision: view.revision, input: { opportunityId: "1", opportunityVersion: view.editor.version,
      amount: "100.25", include: true, confirmed: true, reason: "Eligible annual amount", ...patch }, ...args });
  };
  return { ...f, read, save };
}
it("saves one annual amount for shared copies, audits it, and never writes an opportunity or calls NXT", async () => {
  const f = fixture(), result = await f.save();
  expect(result.totalCents).toBe(10025); expect(result.entries).toHaveLength(1);
  expect(result.entries[0]).toMatchObject({ nxtOpportunityId: "900", countedCents: 10025 });
  expect(f.writes[0].history[0]).toMatchObject({ by: "Test Manager", userId: 7, reason: "Eligible annual amount" });
  expect(f.rows[0]).toEqual(row);
  expect((await f.read("2")).editor.entry.cents).toBe(10025);
  expect((await f.save({ amount: "200" })).totalCents).toBe(20000);
  expect(f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries).toHaveLength(1);
});
it("allows an optional blank amount or a draft amount without adding it to the dashboard", async () => {
  const f = fixture();
  const empty = await f.save({ amount: "", include: false, confirmed: false });
  expect(empty.totalCents).toBe(0); expect(empty.entries).toEqual([]); expect(empty.editor.entry.cents).toBeNull();
  const draft = await f.save({ amount: "500", include: false });
  expect(draft.entries).toEqual([]); expect(draft.editor.entry.cents).toBe(50000);
});
it.each([{ amount: "" }, { amount: "0" }, { amount: "-1" }, { amount: "1.001" }, { amount: "1e3" }, { amount: 100 }, { confirmed: false }, { include: "true" }, { reason: "" }, { userId: 99 }, { opportunityVersion: "changed" }])("rejects unsafe inputs %j", async patch => {
  const f = fixture(); await expect(f.save(patch)).rejects.toThrow(); expect(f.writes).toHaveLength(0);
});
it("requires a current fiscal year, complete pledge snapshot, and stable saved revision", async () => {
  const f = fixture();
  await expect(f.save({}, { now: new Date("2027-07-02") })).rejects.toThrow("fiscal year");
  await expect(f.save({}, { revision: "stale" })).rejects.toThrow("changed");
  f.states[BUDGET_PLEDGE_CACHE_KEY].job = { status: "paused" };
  await expect(f.save()).rejects.toThrow("refreshing");
  delete f.states[BUDGET_PLEDGE_CACHE_KEY].job; f.states[BUDGET_PLEDGE_CACHE_KEY].snapshot = null;
  await expect(f.save()).rejects.toThrow("refreshing"); expect(f.writes).toHaveLength(0);
});
it("holds linked pledges without counting them twice, and allows unchecking a held amount", async () => {
  const f = fixture(); await f.save();
  f.links.push({ prospect_opportunity_id: 2, blackbaud_opportunity_id: "900", blackbaud_gift_id: "777" });
  f.states[BUDGET_PLEDGE_CACHE_KEY].snapshot.rows.push({ giftId: "777" });
  expect((await f.read()).entries[0]).toMatchObject({ countedCents: 0, issue: expect.stringContaining("already appears") });
  await expect(f.save()).rejects.toThrow("already appears");
  expect((await f.save({ include: false, confirmed: false })).totalCents).toBe(0);
});
it.each([{ current_stage: "Funded", opportunity_status: "Funded" }, { current_stage: "Declined" }, { opportunity_status: "Archived" }, { pipeline_change_id: "pending" }, { estimated_amount: 20000 }])("holds changed opportunity %j for review", async changes => {
  const f = fixture(); await f.save(); f.rows.forEach(row => Object.assign(row, changes));
  const view = await f.read(); expect(view.totalCents).toBe(0); expect(view.entries[0].issue).toBeTruthy();
});
it("holds identity conflicts, deleted rows, malformed ledgers and fiscal rollover", async () => {
  const f = fixture(); await f.save(); f.rows[1].blackbaud_constituent_id = "200";
  expect((await f.read()).totalCents).toBe(0);
  f.rows.splice(0); expect((await f.read()).entries[0].issue).toMatch(/link needs review/);
  f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries.push({ ...f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries[0] });
  await expect(f.read()).rejects.toThrow("No partial total");
  const g = fixture(); await g.save();
  expect((await readOpportunityInstallments({ ...g, now: new Date("2027-07-02") })).totalCents).toBe(0);
});
it("rejects a competing ledger write without losing the first entry", async () => {
  const f = fixture(), view = await f.read("1"); await f.save();
  await expect(saveOpportunityInstallment({ ...f, revision: view.revision, input: { opportunityId: "1", opportunityVersion: view.editor.version, amount: "999", include: true, confirmed: true, reason: "Another writer" } })).rejects.toMatchObject({ status: 409 });
  expect((await f.read()).totalCents).toBe(10025);
});
it("allows removing a held amount even after its opportunity was deleted, preserving the audit and value", async () => {
  const f = fixture(), saved = await f.save(); f.rows.splice(0);
  const args = { ...f, revision: saved.revision, input: { nxtOpportunityId: "900", reason: "Opportunity withdrawn" } };
  const result = await excludeOpportunityInstallment(args); expect(result.totalCents).toBe(0); expect(result.entries).toEqual([]);
  expect(f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries[0]).toMatchObject({ include: false, cents: 10025 });
  expect(result.history[0]).toMatchObject({ operation: "exclude", before: { include: true }, after: { include: false } });
  await expect(excludeOpportunityInstallment(args)).rejects.toMatchObject({ status: 409 });
});
it("rejects overlapping selected opportunities and missing constituent identities without guessing", async () => {
  const f = fixture(); f.links.push({ prospect_opportunity_id: 1, blackbaud_opportunity_id: "900", blackbaud_gift_id: "777" });
  await f.save();
  f.rows.push({ ...row, id: 3, blackbaud_opportunity_id: "901" });
  f.links.push({ prospect_opportunity_id: 3, blackbaud_opportunity_id: "901", blackbaud_gift_id: "777" });
  const view = await f.read("3"); expect(view.editor.issue).toContain("same gift");
  await expect(saveOpportunityInstallment({ ...f, revision: view.revision, input: { opportunityId: "3", opportunityVersion: view.editor.version, amount: "20", include: true, confirmed: true, reason: "Another plan" } })).rejects.toThrow("same gift");
  f.rows[0].blackbaud_constituent_id = "";
  expect((await f.read()).entries[0].issue).toContain("link needs review");
});
it("adds annual installments only to the projection and holds it for missing, stale or wrong-year data", () => {
  const config = { ...period, cents: 650000000 }, cash = { activeFiscalYear: true, totalCents: 100000 }, pledges = { period, outstandingCents: 50000, refreshedAt: "a" };
  const forecast = { period, activeFiscalYear: true, totalCents: 25000, pledgeRefreshedAt: "a" };
  expect(unrestrictedExpectedGoal(config, cash, pledges, forecast)).toMatchObject({ totalCents: 175000, opportunityExpectedCents: 25000 });
  expect(cash.totalCents).toBe(100000);
  for (const invalid of [null, { ...forecast, totalCents: -1 }, { ...forecast, activeFiscalYear: false }, { ...forecast, pledgeRefreshedAt: "old" }, { ...forecast, period: { startsOn: "2025-07-01" } }])
    expect(unrestrictedExpectedGoal(config, cash, pledges, invalid).totalCents).toBeNull();
});
