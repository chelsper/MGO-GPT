// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("./sql", () => ({ default: vi.fn(() => { throw new Error("Live database forbidden"); }) }));
import { adjustmentAmount, manualGoalConfig, saveManualGoalEntry, saveRevenueGoalTargets } from "./fyRevenueAdjustments";
import { countableInstallment, publicBudgetPledgeState, savePledgeAdjustment, savePledgeAllocation, startBudgetPledgeRefresh, continueBudgetPledgeRefresh } from "./fyBudgetPledges";
import { unrestrictedExpectedGoal, suggestPledgeColumns } from "@/utils/fyBudgetPledges";
import { unrestrictedRevenueGoal } from "@/utils/unrestrictedRevenueGoal";
const now = new Date("2026-10-19T15:00:00Z"), user = { id: 7, name: "Test Administrator" };
const period = { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" };
const cashInput = { key: null, label: "Example receipt A", amount: "125.01", status: "received", receivedDate: "2026-10-18", reason: "Separate receipt verified", confirmed: true };
const row = { key: "1:11", giftId: "1", installmentId: "11", name: "Fictional Donor", fundName: "Example fund", dueDate: "2026-12-01", scheduledCents: 100000, outstandingCents: 100000 };
function fixture(state = { revision: null }) {
  let stored = structuredClone(state);
  const db = vi.fn(async (strings, ...args) => {
    if (strings[0].startsWith("SELECT")) return [{ payload: structuredClone(stored) }];
    stored = JSON.parse(strings[0].startsWith("INSERT") ? args[1] : args[0]); return [{ report_key: "saved" }];
  });
  return { db, user, now, revision: stored.revision, state: () => stored };
}
it("parses cents exactly, including zero, without accepting exponent, negative or excessive precision", () => {
  expect(adjustmentAmount("125.01")).toBe(12501); expect(adjustmentAmount("0")).toBe(0); expect(adjustmentAmount("1.2")).toBe(120);
  for (const value of [1, "-1", "1e3", "1.001", "", "Infinity", "0x10", "99999999999999", "$1,000"]) expect(() => adjustmentAmount(value)).toThrow();
});
it("reclassifies an entry by funding source without changing its amount, scenario amounts, status, or history", async () => {
  const entry = { key: "fictional-endowment", label: "Fictional Endowment Revenue", cents: 12501, conservativeCents: 10000, highEndCents: 20000,
    status: "received", receivedDate: "2026-10-18", origin: "manual", archived: false };
  const f = fixture({ revision: "one", period: period.startsOn, entries: [entry] });
  const initial = manualGoalConfig(f.state());
  expect(initial.fixedContributions[0].fundingSource).toBe("prior_year");
  const result = await saveManualGoalEntry({ ...f, operation: "save", input: { ...cashInput, key: entry.key, label: entry.label, fundingSource: "other_current_year" } });
  expect(result.fixedContributions[0]).toMatchObject({ cents: entry.cents, conservativeCents: entry.conservativeCents, highEndCents: entry.highEndCents,
    status: "received", fundingSource: "other_current_year" });
  expect(result.manual.history[0]).toMatchObject({ operation: "save", before: entry, after: { fundingSource: "other_current_year" } });
  const restored = manualGoalConfig(f.state()); expect(restored).toEqual(result);
  expect(restored.manual.entries[0].receivedDate).toBe(entry.receivedDate);
});
it.each(["", "gift", "constructor", null])("rejects an invalid funding source %j without writing", async fundingSource => {
  const f = fixture(); await expect(saveManualGoalEntry({ ...f, operation: "save", input: { ...cashInput, fundingSource } })).rejects.toThrow("Choose Prior-Year");
  expect(f.db).toHaveBeenCalledTimes(1);
});
it("preserves the three original cash entries and adds a new receipt exactly once", async () => {
  const f = fixture(); const initial = manualGoalConfig(f.state());
  expect(initial.fixedContributions.reduce((sum, item) => sum + item.cents, 0)).toBe(303000000); expect(f.db).not.toHaveBeenCalled();
  const goal = await saveManualGoalEntry({ ...f, operation: "save", input: cashInput });
  expect(goal.fixedContributions).toHaveLength(4); expect(goal.manual.historyCount).toBe(1);
  expect(goal.manual.history[0]).toMatchObject({ userId: 7, by: user.name, reason: cashInput.reason, before: null });
  expect(manualGoalConfig(f.state())).toEqual(goal);
  const rollup = unrestrictedRevenueGoal(goal, { receivedCents: 10000 }, { receivedCents: 20000, groups: [{ key: "impact", receivedCents: 0 }] }, now);
  expect(rollup.totalCents).toBe(303032501);
  await expect(saveManualGoalEntry({ ...f, operation: "save", input: cashInput })).rejects.toMatchObject({ status: 409 });
});
it("edits, archives, and restores the same original entry with retained history", async () => {
  const f = fixture();
  let goal = await saveManualGoalEntry({ ...f, operation: "save", input: { ...cashInput, key: "lovett", label: "Lovett Trust", amount: "240000", receivedDate: "" } });
  expect(goal.fixedContributions.find(item => item.key === "lovett").cents).toBe(24000000);
  goal = await saveManualGoalEntry({ ...f, revision: goal.manual.revision, operation: "archive", input: { key: "lovett", reason: "Now included in source", confirmed: false } });
  expect(goal.fixedContributions.some(item => item.key === "lovett")).toBe(false);
  expect(goal.manual.entries.find(item => item.key === "lovett").archived).toBe(true);
  goal = await saveManualGoalEntry({ ...f, revision: goal.manual.revision, operation: "restore", input: { key: "lovett", status: "received", receivedDate: "", reason: "Receipt remains separate", confirmed: true } });
  expect(goal.fixedContributions.find(item => item.key === "lovett").cents).toBe(24000000); expect(goal.manual.historyCount).toBe(3);
});
it.each([{ confirmed: false }, { status: undefined }, { status: "" }, { status: "unclassified" }, { status: "other" }, { expectedDate: "2026-11-01" }, { label: " " }, { label: "PARMELEE ESTATE" }, { amount: "0" }, { amount: "-1" },
  { receivedDate: "2026-10-20" }, { receivedDate: "" }, { reason: "" }, { userId: 123 }, { key: "missing" }])("rejects unsafe cash entry %j without writing", async changes => {
  const f = fixture(); await expect(saveManualGoalEntry({ ...f, operation: "save", input: { ...cashInput, ...changes } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it("saves and audits goal changes while retaining manual entries, then preserves goals through manual edits", async () => {
  const f = fixture();
  const result = await saveRevenueGoalTargets({ ...f, input: { unrestrictedAmount: "7000000", salaryAmount: "900000", confirmed: true, reason: "Updated approved budget" } });
  expect(result).toMatchObject({ cents: 700000000, salaryGoal: { cents: 90000000 } });
  expect(result.fixedContributions).toHaveLength(3); expect(result.manual.history[0].operation).toBe("goals");
  const edited = await saveManualGoalEntry({ ...f, revision: result.manual.revision, operation: "save", input: { ...cashInput, receivedDate: "2025-10-01", conservativeAmount: "0", highEndAmount: "150" } });
  expect(edited).toMatchObject({ cents: 700000000, salaryGoal: { cents: 90000000 } });
  expect(edited.fixedContributions.at(-1)).toMatchObject({ cents: 12501, conservativeCents: 0, highEndCents: 15000 });
  expect(edited.manual.entries.at(-1).receivedDate).toBe("2025-10-01");
  await expect(saveRevenueGoalTargets({ ...f, input: { unrestrictedAmount: "1", salaryAmount: "1", confirmed: true, reason: "Stale" } })).rejects.toMatchObject({ status: 409 });
});
it.each([{ conservativeAmount: "126" }, { highEndAmount: "124" }, { conservativeAmount: "-1" }, { highEndAmount: "1e9" }])("rejects invalid manual scenario amounts %j without writes", async patch => {
  const f = fixture(); await expect(saveManualGoalEntry({ ...f, operation: "save", input: { ...cashInput, ...patch } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it.each([{ unrestrictedAmount: "0" }, { salaryAmount: "-1" }, { salaryAmount: "0" }, { confirmed: false }, { reason: "" }, { userId: 9 }])("rejects invalid goal inputs %j", async patch => {
  const f = fixture(); await expect(saveRevenueGoalTargets({ ...f, input: { unrestrictedAmount: "6500000", salaryAmount: "850000", confirmed: true, reason: "Budget", ...patch } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it("leaves older contributions unclassified without changing stored values or history", () => {
  const original = { revision: "old", period: period.startsOn, entries: [{ key: "existing", label: "Existing contribution", cents: 25000, receivedDate: "2026-10-01", reason: "Old note" }], history: [] };
  const before = structuredClone(original), goal = manualGoalConfig(original);
  expect(goal.manual.entries[0]).toMatchObject({ status: "unclassified", receivedDate: "2026-10-01", reason: "Old note" });
  expect(goal.fixedContributions[0]).toMatchObject({ cents: 25000, status: "unclassified" });
  expect(original).toEqual(before);
});
it.each(["", "2026-10-01", "2027-06-30"])("accepts an expected contribution with optional/in-year expected date %s", async expectedDate => {
  const f = fixture();
  const goal = await saveManualGoalEntry({ ...f, operation: "save", input: { ...cashInput, status: "expected", receivedDate: "", expectedDate } });
  const added = goal.manual.entries.at(-1);
  expect(added).toMatchObject({ status: "expected", receivedDate: null, expectedDate: expectedDate || null, cents: 12501 });
  expect(manualGoalConfig(f.state())).toEqual(goal);
  const rollup = unrestrictedRevenueGoal(goal, { receivedCents: 0 }, { receivedCents: 20000, groups: [{ key: "impact", receivedCents: 0 }] }, now);
  expect(rollup).toMatchObject({ totalCents: 303032501, receivedCents: 20000, manual: { expectedCents: 12501, unclassifiedCents: 303000000 } });
});
it.each([{ expectedDate: "2026-06-30" }, { expectedDate: "2027-07-01" }, { expectedDate: "2027-02-30" }, { receivedDate: "2026-10-01" }])("rejects inconsistent expected details %j without writing", async patch => {
  const f = fixture();
  await expect(saveManualGoalEntry({ ...f, operation: "save", input: { ...cashInput, status: "expected", receivedDate: "", expectedDate: "", ...patch } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it("moves the same item from expected to received without increasing its counted amount and audits the change", async () => {
  const f = fixture();
  let goal = await saveManualGoalEntry({ ...f, operation: "save", input: { ...cashInput, status: "expected", receivedDate: "", expectedDate: "2026-12-01" } });
  const entry = goal.manual.entries.at(-1), firstTotal = goal.fixedContributions.reduce((sum, item) => sum + item.cents, 0);
  goal = await saveManualGoalEntry({ ...f, revision: goal.manual.revision, operation: "save", input: { ...cashInput, key: entry.key } });
  expect(goal.manual.entries.at(-1)).toMatchObject({ key: entry.key, status: "received", receivedDate: cashInput.receivedDate, expectedDate: null });
  expect(goal.fixedContributions.reduce((sum, item) => sum + item.cents, 0)).toBe(firstTotal);
  expect(goal.manual.history[0]).toMatchObject({ before: { status: "expected", expectedDate: "2026-12-01" }, after: { status: "received", expectedDate: null }, userId: user.id });
  await expect(saveManualGoalEntry({ ...f, revision: goal.manual.revision, operation: "save", input: { ...cashInput, key: entry.key, status: undefined } })).rejects.toThrow("Choose Received or Expected");
});
it("archives without reclassifying, restores the expected status explicitly and retains its audit history", async () => {
  const f = fixture();
  const input = { ...cashInput, status: "expected", receivedDate: "", expectedDate: "2027-05-01" };
  let goal = await saveManualGoalEntry({ ...f, operation: "save", input });
  const key = goal.manual.entries.at(-1).key;
  goal = await saveManualGoalEntry({ ...f, revision: goal.manual.revision, operation: "archive", input: { key, status: "received", reason: "Temporary removal" } });
  expect(goal.fixedContributions).toHaveLength(3);
  expect(goal.manual.entries.at(-1)).toMatchObject({ archived: true, status: "expected" });
  goal = await saveManualGoalEntry({ ...f, revision: goal.manual.revision, operation: "restore", input: { ...input, key } });
  expect(goal.manual.entries.at(-1)).toMatchObject({ archived: false, status: "expected", expectedDate: "2027-05-01" });
  expect(goal.manual.historyCount).toBe(3);
});
it("refuses wrong-fiscal-year entries, overflow and out-of-date goal configuration", async () => {
  expect(() => manualGoalConfig({ revision: null, period: "2025-07-01", entries: [] })).toThrow("another fiscal year");
  expect(() => manualGoalConfig({ period: period.startsOn, entries: [{ cents: Number.MAX_SAFE_INTEGER }, { cents: 1 }] })).toThrow("range");
  const f = fixture(); await expect(saveManualGoalEntry({ ...f, now: new Date("2027-07-02"), operation: "save", input: cashInput })).rejects.toThrow("fiscal-year goal");
});
it("stores a reduction separately, preserves payments conservatively, and permits a reset", async () => {
  const f = fixture({ revision: "initial", snapshot: { period, rows: [row], outstandingCents: 100000 } });
  const state = await savePledgeAdjustment({ ...f, operation: "adjust", input: { key: row.key, amount: "600", reason: "Only part is eligible" } });
  expect(state.snapshot.outstandingCents).toBe(100000); expect(state.adjustmentHistory).toHaveLength(1);
  let view = publicBudgetPledgeState(state); expect(view.snapshot.countableCents).toBe(60000); expect(view.rows[0].adjustment.excludedCents).toBe(40000);
  const saved = state.adjustments[`${period.startsOn}:${row.key}`];
  expect(countableInstallment({ ...row, outstandingCents: 80000 }, saved).countableCents).toBe(40000);
  expect(countableInstallment({ ...row, outstandingCents: 30000 }, saved).countableCents).toBe(0);
  expect(countableInstallment({ ...row, outstandingCents: 150000 }, saved).countableCents).toBe(60000);
  expect(unrestrictedExpectedGoal({ ...period, cents: 1000000 }, { activeFiscalYear: true, totalCents: 10000 }, view.snapshot).totalCents).toBe(70000);
  const restored = await savePledgeAdjustment({ ...f, revision: state.revision, operation: "reset-adjustment", input: { key: row.key, reason: "Full amount now eligible" } });
  view = publicBudgetPledgeState(restored); expect(view.snapshot.countableCents).toBe(100000); expect(restored.adjustmentHistory).toHaveLength(2);
});
it("requires review when the installment's underlying fund, schedule or date changes", () => {
  const adjustment = { approvedCents: 60000, excludedCents: 40000, dueDate: row.dueDate, fundName: row.fundName, scheduledCents: row.scheduledCents };
  for (const changes of [{ fundName: "Another fund" }, { dueDate: "2026-12-02" }, { scheduledCents: 110000 }])
    expect(countableInstallment({ ...row, ...changes }, adjustment)).toMatchObject({ countableCents: 0, adjustment: { needsReview: true } });
});
it("returns adjusted fund totals from all installments regardless of search or pagination", () => {
  const rows = Array.from({ length: 60 }, (_, index) => ({ ...row, key: `1:${index + 1}`, installmentId: String(index + 1),
    fundName: index < 55 ? "Future. Made. Impact Fund" : "Other Scholarship", outstandingCents: 100000 }));
  const adjustment = { approvedCents: 60000, excludedCents: 40000, dueDate: row.dueDate,
    fundName: rows[0].fundName, scheduledCents: row.scheduledCents };
  const state = { snapshot: { period, rows, outstandingCents: 6000000 }, adjustments: { [`${period.startsOn}:${rows[0].key}`]: adjustment } };
  for (const options of [{page:2},{search:"Other Scholarship"},{search:"not found"}]) {
    const view = publicBudgetPledgeState(state, options);
    expect(view.snapshot.countableCents).toBe(5960000);
    expect(view.snapshot.fundTotals).toEqual([{fundName:"Future. Made. Impact Fund",countableCents:5460000,automaticCents:5460000,manualSalaryCents:0,manualRevenueCents:0},
      {fundName:"Other Scholarship",countableCents:500000,automaticCents:500000,manualSalaryCents:0,manualRevenueCents:0}]);
  }
});
it.each([{ amount: "1000.01" }, { amount: "-1" }, { reason: "" }, { key: "missing" }, { userId: 1 }])("rejects invalid adjustment %j", async changes => {
  const f = fixture({ revision: "initial", snapshot: { period, rows: [row], outstandingCents: 100000 } });
  await expect(savePledgeAdjustment({ ...f, operation: "adjust", input: { key: row.key, amount: "600", reason: "Partial", ...changes } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it("rejects adjustments during refreshes and after fiscal rollover", async () => {
  const f = fixture({ revision: "initial", snapshot: { period, rows: [row] }, job: { status: "paused" } });
  await expect(savePledgeAdjustment({ ...f, operation: "adjust", input: { key: row.key, amount: "0", reason: "None" } })).rejects.toThrow("Finish");
  const g = fixture({ revision: "initial", snapshot: { period, rows: [row] } });
  await expect(savePledgeAdjustment({ ...g, now: new Date("2027-07-02"), operation: "adjust", input: { key: row.key, amount: "0", reason: "None" } })).rejects.toThrow("current fiscal year");
});
it("keeps adjustments and audit history across an actual refresh and uses filtered totals globally", async () => {
  const f = fixture({ revision: "initial", snapshot: { period, rows: [row], outstandingCents: 100000 } });
  const saved = await savePledgeAdjustment({ ...f, operation: "adjust", input: { key: row.key, amount: "600", reason: "Partial" } });
  const fields = ["System Record ID", "Name", "Installment Amount Due", "Installment Date Due", "Fund Description"];
  const source = { queryId: "31076", queryName: "Pledges", columns: suggestPledgeColumns(fields), confirmed: true };
  const transport = { metadata: async () => ({ id: "31076", name: "Pledges", type: "Gift", select_fields: fields.map(name => ({ query_field: { selected_field_name: name } })) }),
    execute: async () => ({ body: new TextEncoder().encode(`${fields.join(",")}\n1,Fictional Donor,1000,12/01/2026,Example fund`), contentType: "text/csv", queryJobRowCount: 1 }),
    pledge: async (id, section) => section === "gift" ? { id, type: "Pledge", constituent_id: "5", amount: { value: 1000 }, balance: { value: 800 }, gift_splits: [{ fund_id: "10" }] }
      : { installments: [{ id: "11", date: "2026-12-01", amount: { value: 1000 }, balance: 800 }] } };
  const allocated = await savePledgeAllocation({ ...f, revision: saved.revision, operation: "allocate", input: { key: row.key, salaryAmount: "150", reason: "25 percent salary" } });
  const pending = await startBudgetPledgeRefresh({ ...f, revision: allocated.revision, input: source, transport });
  const result = await continueBudgetPledgeRefresh({ ...f, revision: pending.revision, transport });
  expect(result.adjustmentHistory).toEqual(allocated.adjustmentHistory); expect(result.adjustments).toEqual(saved.adjustments);
  expect(result.allocations).toEqual(allocated.allocations);
  const view = publicBudgetPledgeState(result, { search: "no match" });
  expect(view.rows).toEqual([]); expect(view.snapshot).toMatchObject({ outstandingCents: 80000, countableCents: 40000, adjustedCount: 1 });
  expect(view.snapshot.fundTotals[0]).toMatchObject({ manualSalaryCents: 10000, manualRevenueCents: 30000, automaticCents: 0 });
});
it("saves an audited goal split, preserves percentages through payments and resets without changing the source", async () => {
  const f = fixture({ revision: "initial", snapshot: { period, rows: [row], outstandingCents: 100000 } });
  const state = await savePledgeAllocation({ ...f, operation: "allocate", input: { key: row.key, salaryAmount: "250", reason: "Approved split" } });
  expect(state.snapshot.rows[0]).toEqual(row);
  expect(state.adjustmentHistory[0]).toMatchObject({ operation: "allocate", userId: user.id, reason: "Approved split" });
  for (const balance of [100000, 80001, 1, 0]) {
    const view = publicBudgetPledgeState({ ...state, snapshot: { ...state.snapshot, outstandingCents: balance, rows: [{ ...row, outstandingCents: balance }] } });
    expect(view.rows[0].salaryAllocationCents).toBe(Math.round(balance / 4));
    expect(view.rows[0].salaryAllocationCents + view.rows[0].revenueAllocationCents).toBe(balance);
    expect(view.snapshot.allocationsNeedingReview).toBe(0);
  }
  await expect(savePledgeAllocation({ ...f, operation: "allocate", input: { key: row.key, salaryAmount: "0", reason: "Stale" } })).rejects.toMatchObject({ status: 409 });
  const reset = await savePledgeAllocation({ ...f, revision: state.revision, operation: "reset-allocation", input: { key: row.key, reason: "Restore rule" } });
  expect(publicBudgetPledgeState(reset).rows[0].allocation).toBeNull(); expect(reset.adjustmentHistory).toHaveLength(2);
});
it.each([{ salaryAmount: "1000.01" }, { salaryAmount: "-1" }, { salaryAmount: "1e2" }, { salaryAmount: "1.001" },
  { salaryAmount: 100 }, { reason: "" }, { key: "absent" }, { userId: 9 }])("rejects unsafe split %j before writing", async changes => {
  const f = fixture({ revision: "initial", snapshot: { period, rows: [row], outstandingCents: 100000 } });
  await expect(savePledgeAllocation({ ...f, operation: "allocate", input: { key: row.key, salaryAmount: "100", reason: "Test split", ...changes } })).rejects.toThrow();
  expect(f.db).toHaveBeenCalledTimes(1);
});
it("holds changed-source splits, supports reapproval, and never silently applies them to a later FY", async () => {
  const f = fixture({ revision: "initial", snapshot: { period, rows: [row], outstandingCents: 100000 } });
  const state = await savePledgeAllocation({ ...f, operation: "allocate", input: { key: row.key, salaryAmount: "250", reason: "Approved" } });
  for (const patch of [{ fundName: "Different fund" }, { dueDate: "2027-01-01" }, { scheduledCents: 110000 }, { outstandingCents: 110000 }]) {
    const view = publicBudgetPledgeState({ ...state, snapshot: { ...state.snapshot, rows: [{ ...row, ...patch }] } });
    expect(view.snapshot).toMatchObject({ countableCents: 0, allocationsNeedingReview: 1 });
  }
  const later = publicBudgetPledgeState({ ...state, snapshot: { ...state.snapshot, period: { startsOn: "2027-07-01" } } });
  expect(later.rows[0].allocation).toBeNull();
  const adjusted = await savePledgeAdjustment({ ...f, revision: state.revision, operation: "adjust", input: { key: row.key, amount: "600", reason: "Exclude campaign expenses" } });
  expect(publicBudgetPledgeState(adjusted).snapshot.allocationsNeedingReview).toBe(1);
  const approved = await savePledgeAllocation({ ...f, revision: adjusted.revision, operation: "allocate", input: { key: row.key, salaryAmount: "100", reason: "Reapprove new eligible amount" } });
  expect(publicBudgetPledgeState(approved).rows[0]).toMatchObject({ salaryAllocationCents: 10000, revenueAllocationCents: 50000 });
});
it("rejects a split during refresh, outside the current FY, or without a positive eligible amount", async () => {
  for (const changes of [{ job: { status: "paused" } }, { snapshot: { period: { ...period, endsOn: "2028-06-30" }, rows: [row] } },
    { snapshot: { period, rows: [{ ...row, outstandingCents: 0 }] } }]) {
    const f = fixture({ revision: "initial", snapshot: { period, rows: [row] }, ...changes });
    await expect(savePledgeAllocation({ ...f, operation: "allocate", input: { key: row.key, salaryAmount: "0", reason: "Test" } })).rejects.toThrow();
    expect(f.db).toHaveBeenCalledTimes(1);
  }
});
