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
  const source = { published_at: null, rows: [] };
  const db = vi.fn(async (strings, ...values) => {
    const query = strings.join("?");
    if (query.includes("DO $pipeline_nxt$") || query.includes("INSERT INTO pipeline_nxt_source")) return [];
    if (query.includes("FROM pipeline_nxt_source")) return [{ ...structuredClone(source), published_rows: structuredClone(source.rows) }];
    if (query.includes("FROM pipeline_native_changes")) return structuredClone(source.nativeLinks || []);
    if (query.includes("SELECT payload")) return [{ payload: structuredClone(states[values[0]]) }];
    if (query.includes("FROM prospect_opportunities")) return structuredClone(rows);
    if (query.includes("FROM users")) return [{ id: 2, name: "Fictional MGO" }];
    if (query.includes("FROM prospect_opportunity_gift_links")) return structuredClone(links);
    const insert = query.includes("INSERT"), key = insert ? values[0] : values[1];
    if ((insert && states[key]?.revision) || (!insert && states[key]?.revision !== values[2])) return [];
    states[key] = JSON.parse(insert ? values[1] : values[0]); writes.push(states[key]);
    return [{ report_key: key }];
  });
  const f = { db, now, rows, links, states, writes, source, user: { id: 7, name: "Test Manager" } };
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
it("splits the opportunity once across copies, rounding inherited campaign percentages to cents", async () => {
  const f = fixture();
  const result = await f.save({ amount: "100", campaignAmount: "50", conservativeAmount: "49.99", highEndAmount: "200", highEndCampaignAmount: "0" });
  expect(result).toMatchObject({ totalCents: 10000, campaignTotalCents: 5000, conservativeTotalCents: 4999,
    conservativeCampaignTotalCents: 2500, highEndTotalCents: 20000, highEndCampaignTotalCents: 0 });
  expect(result.entries).toHaveLength(1);
  expect((await f.read("2")).editor.entry).toMatchObject({ campaignCents: 5000, conservativeCampaignCents: null,
    countedConservativeCampaignCents: 2500, highEndCampaignCents: 0 });
  const legacySave = await f.save({ amount: "100" });
  expect(legacySave.campaignTotalCents).toBe(5000);
  expect(legacySave.history[0].after.campaignCents).toBe(5000);
  const allCampaign = await f.save({ amount: "100", campaignAmount: "100", highEndCampaignAmount: "" });
  expect(allCampaign).toMatchObject({ campaignTotalCents: 10000, conservativeCampaignTotalCents: 4999, highEndCampaignTotalCents: 20000 });
  const cleared = await f.save({ amount: "100", campaignAmount: "" });
  expect(cleared).toMatchObject({ campaignTotalCents: 0, conservativeCampaignTotalCents: 0, highEndCampaignTotalCents: 0 });
  expect(cleared.history[0]).toMatchObject({ before: { campaignCents: 10000 }, after: { campaignCents: null } });
});
it.each([{ campaignAmount: "100.26" }, { campaignAmount: "-1" }, { campaignAmount: "1.234" }, { campaignAmount: 0 },
  { conservativeAmount: "5", conservativeCampaignAmount: "5.01" }, { highEndCampaignAmount: "101" },
  { amount: "", campaignAmount: "1", include: false }, { campaignCents: 999 }])("rejects invalid opportunity splits %j", async changes => {
  const f = fixture(); await expect(f.save(changes)).rejects.toThrow(); expect(f.writes).toHaveLength(0);
});
it("excludes both portions on a linked pledge, and refuses a corrupt stored allocation", async () => {
  const f = fixture(); await f.save({ campaignAmount: "17.50" });
  f.links.push({ prospect_opportunity_id: 2, blackbaud_opportunity_id: "900", blackbaud_gift_id: "777" });
  f.states[BUDGET_PLEDGE_CACHE_KEY].snapshot.rows.push({ giftId: "777" });
  expect(await f.read()).toMatchObject({ totalCents: 0, campaignTotalCents: 0, conservativeCampaignTotalCents: 0, highEndCampaignTotalCents: 0 });
  f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries[0].campaignCents = 10026;
  await expect(f.read()).rejects.toThrow("No partial total");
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

function discovery(f, changes = {}) {
  f.source.published_at = now.toISOString();
  const found = { ...row, id: "nxt:901", blackbaud_opportunity_id: "901", blackbaud_constituent_id: "101",
    prospect_name: null, constituent_name: "Fictional New Donor", nxt_checked_at: now.toISOString(),
    fundraiser_ids: [], available: { ask_amount: true, expected_date: true }, ...changes };
  f.source.rows.push(found); return found;
}
async function saveDiscovery(f, changes = {}) {
  const view = await f.read("nxt:901");
  return saveOpportunityInstallment({ ...f, revision: view.revision, input: { opportunityId: "nxt:901",
    opportunityVersion: view.editor.version, amount: "2500", include: true, confirmed: true,
    reason: "Expected unrestricted funding", ...changes } });
}
it("keeps completed native gift selections in pledge-overlap checks after portfolio linking", async () => {
  const f = fixture(); discovery(f); await saveDiscovery(f);
  f.source.nativeLinks = [{ blackbaud_opportunity_id: "901", blackbaud_constituent_id: "101", blackbaud_gift_id: "777" }];
  f.states[BUDGET_PLEDGE_CACHE_KEY].snapshot.rows.push({ giftId: "777" });
  expect((await f.read()).entries[0]).toMatchObject({ countedCents: 0, issue: expect.stringContaining("already appears") });
  f.rows.push({ ...row, id: 3, blackbaud_opportunity_id: "901", blackbaud_constituent_id: "101" });
  expect((await f.read("3")).editor.issue).toContain("already appears");
  f.source.nativeLinks[0].blackbaud_constituent_id = "999";
  expect((await f.read("3")).editor.issue).toBe("");
});
it("holds a second selected opportunity using a completed native gift selection", async () => {
  const f = fixture(); discovery(f);
  f.source.rows.push({ ...row, id: "nxt:900", fundraiser_ids: [] });
  f.source.nativeLinks = [{ blackbaud_opportunity_id: "901", blackbaud_constituent_id: "101", blackbaud_gift_id: "777" }];
  await saveDiscovery(f);
  f.links.push({ prospect_opportunity_id: 1, blackbaud_opportunity_id: "900", blackbaud_gift_id: "777" });
  expect((await f.read("1")).editor.issue).toContain("same gift");
  await expect(f.save()).rejects.toThrow("same gift");
});
it("restores app-only planning for newly discovered NXT opportunities without creating portfolio records", async () => {
  const f = fixture(); f.rows.splice(0); discovery(f);
  const savedSource = structuredClone(f.source);
  expect((await f.read("nxt:901")).editor).toMatchObject({ opportunityId: "nxt:901", constituentName: "Fictional New Donor", issue: "" });
  const view = await saveDiscovery(f);
  expect(view.totalCents).toBe(250000);
  expect(view.entries).toHaveLength(1);
  expect(view.entries[0]).toMatchObject({ opportunityId: "nxt:901", nxtOpportunityId: "901", countedCents: 250000 });
  expect(f.rows).toEqual([]); expect(f.source).toEqual(savedSource);
  expect(f.writes).toHaveLength(1);
  expect(f.db.mock.calls.some(([strings]) => /(?:UPDATE|INSERT INTO)\s+(?:prospects\b|prospect_opportunities\b)/i.test(strings.join("?")))).toBe(false);
  expect((await saveDiscovery(f, { amount: "3000" })).totalCents).toBe(300000);
  expect(f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries).toHaveLength(1);
});
it("keeps a source planning reference usable after portfolio linking, without counting two entries", async () => {
  const f = fixture(); discovery(f); await saveDiscovery(f);
  f.rows.push({ ...row, id: 3, blackbaud_opportunity_id: "901", blackbaud_constituent_id: "101" });
  const linked = await f.read("nxt:901");
  expect(linked.editor).toMatchObject({ opportunityId: "3", entry: { cents: 250000 } });
  expect(linked.totalCents).toBe(0);
  expect(linked.editor.entry.issue).toContain("Review and save");
  const resaved = await saveDiscovery(f);
  expect(resaved.totalCents).toBe(250000); expect(resaved.entries).toHaveLength(1);
  expect((await f.read("3")).editor.entry.cents).toBe(250000);
});
it("preserves an existing forecast when only the donor name is refreshed", async () => {
  const f = fixture(), found = discovery(f); await saveDiscovery(f);
  found.constituent_name = "Fictional Updated Name"; found.nxt_name_checked_at = now.toISOString();
  const view = await f.read("nxt:901");
  expect(view.totalCents).toBe(250000); expect(view.editor.entry.issue).toBe("");
});
it.each([{ status_missing: true }, { not_seen: true }, { opportunity_status: "Archived" }])("holds unsafe source-only forecasts and permits removal %j", async changes => {
  const f = fixture(), found = discovery(f); await saveDiscovery(f); Object.assign(found, changes);
  const view = await f.read("nxt:901");
  expect(view.totalCents).toBe(0); expect(view.editor.issue).toBeTruthy();
  await expect(saveDiscovery(f)).rejects.toThrow();
  expect((await saveDiscovery(f, { include: false, confirmed: false })).entries).toEqual([]);
});
it("retains saved forecasts and audit history when reconciliation stops counting a missing opportunity", async () => {
  const f = fixture(), found = discovery(f);
  await saveDiscovery(f, { conservativeAmount: "2000", highEndAmount: "3000" });
  const stored = structuredClone(f.states[OPPORTUNITY_INSTALLMENTS_KEY]), writes = f.writes.length;
  found.not_seen = true; found.not_seen_checked_at = now.toISOString();
  f.source.published_meta = { scope: "query", queryCoverage: { "101": now.toISOString() } };
  const result = await f.read("nxt:901");
  expect(result).toMatchObject({ totalCents: 0, conservativeTotalCents: 0, highEndTotalCents: 0 });
  expect(result.entries[0]).toMatchObject({ cents: 250000, conservativeCents: 200000, highEndCents: 300000,
    issue: expect.stringContaining("Not returned by the latest NXT refresh") });
  expect(f.states[OPPORTUNITY_INSTALLMENTS_KEY]).toEqual(stored);
  expect(f.writes).toHaveLength(writes);
});
it("checks linked-pledge overlap for NXT discoveries even when there are no app portfolio rows", async () => {
  const f = fixture(); f.rows.splice(0); discovery(f);
  f.links.push({ prospect_opportunity_id: 999, blackbaud_opportunity_id: "901", blackbaud_gift_id: "777" });
  f.states[BUDGET_PLEDGE_CACHE_KEY].snapshot.rows.push({ giftId: "777" });
  await expect(saveDiscovery(f)).rejects.toThrow("already appears");
  expect(f.writes).toHaveLength(0);
  const linkCall = f.db.mock.calls.find(([strings]) => strings.join("?").includes("FROM prospect_opportunity_gift_links"));
  expect(linkCall[2]).toContain("901");
});
it("does not expose unpublished discoveries or accept forged NXT opportunity references", async () => {
  const f = fixture(); discovery(f); f.source.published_at = null;
  await expect(f.read("nxt:901")).rejects.toMatchObject({ status: 404 });
  f.source.published_at = now.toISOString();
  await expect(f.read("nxt:999")).rejects.toMatchObject({ status: 404 });
  for (const opportunityId of ["nxt:0", "nxt:-1", "nxt:901/2", "nxt:1e2", "NXT:901", "nxt:901 ", "nxt:99999999999999999"]) {
    await expect(saveDiscovery(f, { opportunityId })).rejects.toThrow("Invalid opportunity installment");
  }
  expect(f.writes).toHaveLength(0);
});
it("saves alternative scenarios once per opportunity, preserving zero and auditing before/after", async () => {
  const f = fixture(), result = await f.save({ conservativeAmount: "0", highEndAmount: "150.50" });
  expect(result).toMatchObject({ totalCents: 10025, conservativeTotalCents: 0, highEndTotalCents: 15050 });
  expect((await f.read("2")).editor.entry).toMatchObject({ conservativeCents: 0, highEndCents: 15050 });
  expect(result.history[0].after).toMatchObject({ conservativeCents: 0, highEndCents: 15050 });
  const edited = await f.save({ conservativeAmount: "50", highEndAmount: "200" });
  expect(edited.history[0]).toMatchObject({ before: { conservativeCents: 0, highEndCents: 15050 }, after: { conservativeCents: 5000, highEndCents: 20000 } });
  expect(f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries).toHaveLength(1);
});
it("preserves scenarios for older clients and clears only on explicit blank input", async () => {
  const f = fixture(); await f.save({ conservativeAmount: "50", highEndAmount: "200" });
  expect(await f.save({ amount: "150" })).toMatchObject({ totalCents: 15000, conservativeTotalCents: 5000, highEndTotalCents: 20000 });
  expect(await f.save({ conservativeAmount: "", highEndAmount: "" })).toMatchObject({ totalCents: 10025, conservativeTotalCents: 10025, highEndTotalCents: 10025 });
  const entry = f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries[0]; delete entry.conservativeCents; delete entry.highEndCents;
  expect(await f.read()).toMatchObject({ conservativeTotalCents: 10025, highEndTotalCents: 10025 });
});
it.each([{ conservativeAmount: "101" }, { highEndAmount: "100" }, { conservativeAmount: "-1" }, { highEndAmount: "1e3" },
  { conservativeAmount: 0 }, { highEndAmount: null }, { highEndAmount: "1.001" }, { amount: "", include: false, conservativeAmount: "0" },
  { highEndAmount: "9999999999999999" }, { conservativeAmount: "0", confirmed: false }])("rejects invalid or unconfirmed scenarios %j", async patch => {
  const f = fixture(); await expect(f.save(patch)).rejects.toThrow(); expect(f.writes).toHaveLength(0);
});
it("holds all three scenarios for changed details, overlap, exclusion and rollover", async () => {
  const f = fixture(); await f.save({ conservativeAmount: "50", highEndAmount: "200" });
  f.rows.forEach(row => { row.estimated_amount = 12000; });
  expect(await f.read()).toMatchObject({ totalCents: 0, conservativeTotalCents: 0, highEndTotalCents: 0 });
  await f.save();
  expect(await readOpportunityInstallments({ ...f, now: new Date("2027-07-02") })).toMatchObject({ totalCents: 0, conservativeTotalCents: 0, highEndTotalCents: 0 });
  f.links.push({ prospect_opportunity_id: 1, blackbaud_opportunity_id: "900", blackbaud_gift_id: "777" });
  f.states[BUDGET_PLEDGE_CACHE_KEY].snapshot.rows.push({ giftId: "777" });
  expect(await f.read()).toMatchObject({ totalCents: 0, conservativeTotalCents: 0, highEndTotalCents: 0 });
  const excluded = await f.save({ include: false });
  expect(excluded).toMatchObject({ totalCents: 0, conservativeTotalCents: 0, highEndTotalCents: 0, editor: { entry: { conservativeCents: 5000, highEndCents: 20000 } } });
});
it.each([{ conservativeCents: -1 }, { highEndCents: "20000" }, { highEndCents: 1 }, { conservativeCents: 10026 }])("refuses a corrupt saved scenario instead of a partial total %j", async corrupt => {
  const f = fixture(); await f.save(); Object.assign(f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries[0], corrupt);
  await expect(f.read()).rejects.toThrow("No partial total");
});
it("refuses aggregate scenario overflow without persisting a partial ledger", async () => {
  const f = fixture(); await f.save({ highEndAmount: "9999999999999" });
  const original = structuredClone(f.states[OPPORTUNITY_INSTALLMENTS_KEY]);
  for (let id = 901; id < 910; id++) {
    f.rows.push({ ...row, id: String(id), blackbaud_opportunity_id: String(id) });
    const view = await f.read(String(id));
    const save = saveOpportunityInstallment({ ...f, revision: view.revision, input: { opportunityId: String(id), opportunityVersion: view.editor.version,
      amount: "100", highEndAmount: "9999999999999", include: true, confirmed: true, reason: "Scenario range" } });
    if (id === 909) await expect(save).rejects.toThrow("supported range"); else await save;
  }
  expect(f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries).toHaveLength(9);
  expect(f.states[OPPORTUNITY_INSTALLMENTS_KEY].entries[0]).toEqual(original.entries[0]);
});
