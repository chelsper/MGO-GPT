import { describe, expect, it } from "vitest";
import { buildPipelineReport, pipelineTotals, selectPipelineRows } from "./pipelineReport";
import { mergePipelineNxtSnapshot } from "./pipelineNxtSnapshot";
const checked = "2026-12-07T12:00:00Z";
const raw = (id, extra = {}) => ({ id, title: "Saved ask", user_id: 1, prospect_name: "Saved Donor", blackbaud_constituent_id: "100",
  blackbaud_opportunity_id: "900", current_stage: "Cultivation", opportunity_status: "Active", estimated_amount: 100,
  expected_date: "2027-01-01", updated_at: "2026-12-01", ...extra });
const remote = (extra = {}) => ({ ...raw("nxt:900"), title: "Updated ask", estimated_amount: 200, expected_date: "2028-01-01",
  nxt_checked_at: checked, fundraiser_ids: ["200"], available: { ask_amount: true, expected_date: true }, ...extra });
const users = [{ id: 1, name: "Fundraiser", blackbaud_constituent_id: "200" }];
const merge = (locals, remotes) => mergePipelineNxtSnapshot(buildPipelineReport(locals, users, new Date(checked), { id: 1, role: "admin" }),
  { published_at: checked, rows: remotes }, users);

describe("NXT report overlay and discovery", () => {
  it("holds a newly linked app copy while an earlier native edit is awaiting confirmation", () => {
    const result = merge([raw(1, { updated_at: checked })], [remote({ pipeline_change_id: "native-pending" })]);
    expect(result.opportunities[0]).toMatchObject({ pendingChange: true, canEdit: false, canArchive: false, fiscalYear: null,
      sourceWarning: expect.stringContaining("reconciliation") });
    expect(selectPipelineRows(result.opportunities, { year: "all", view: "active" })).toEqual([]);
  });
  it("only enables native edits for active administrators and preserves missing-record holds", () => {
    for (const viewer of [{role:'mgo',active:true},{role:'advancement_services',active:true},{role:'admin',active:false},null]) {
      expect(mergePipelineNxtSnapshot(buildPipelineReport([]),{published_at:checked,rows:[remote()]},users,viewer).opportunities[0].canEdit).toBe(false);
    }
    const admin={role:'admin',active:true};
    expect(mergePipelineNxtSnapshot(buildPipelineReport([]),{published_at:checked,rows:[remote()]},users,admin).opportunities[0].canEdit).toBe(true);
    for(const flags of [{not_seen:true},{status_missing:true}]) expect(mergePipelineNxtSnapshot(buildPipelineReport([]),{published_at:checked,rows:[remote(flags)]},users,admin).opportunities[0].canEdit).toBe(false);
  });
  it("uses a targeted absence check for linked app rows without claiming a new global check", () => {
    const report = buildPipelineReport([raw(1, { updated_at: "2026-12-05" })], users, new Date(checked), { id: 1, role: "admin" });
    const meta = { scope: "query", globalPublishedAt: "2026-12-01", queryCoverage: { "100": checked } };
    for (const rows of [[], [remote({ not_seen: true, not_seen_checked_at: checked })]]) {
      const result = mergePipelineNxtSnapshot(report, { published_at: checked, rows, published_meta: meta }, users);
      expect(result.opportunities[0]).toMatchObject({ fiscalYear: null, amount: 100, canEdit: false, canArchive: false });
      expect(selectPipelineRows(result.opportunities, { year: "all", view: "active" })).toEqual([]);
    }
    const untouched = mergePipelineNxtSnapshot(report, { published_at: checked, rows: [], published_meta: { ...meta, queryCoverage: { "101": checked } } }, users);
    expect(untouched.opportunities).toEqual(report.opportunities);
  });
  it.each([{ rows: [] }, { rows: [remote({ not_seen: true })] }])("does not renew old absence evidence during an incremental publication", ({ rows }) => {
    const report = buildPipelineReport([raw(1, { updated_at: "2026-12-06" })], users, new Date(checked), { id: 1, role: "admin" });
    const result = mergePipelineNxtSnapshot(report, { published_at: checked, rows,
      published_meta: { fullCheckedAt: "2026-12-01", watermark: checked } }, users);
    expect(result.opportunities).toEqual(report.opportunities);
  });
  it("preserves query-specific absence evidence after a later incremental publication", () => {
    const report = buildPipelineReport([raw(1, { updated_at: "2026-12-06" })], users, new Date(checked), { id: 1, role: "admin" });
    const result = mergePipelineNxtSnapshot(report, { published_at: "2026-12-08", rows: [],
      published_meta: { fullCheckedAt: "2026-12-01", absenceCheckedAt: "2026-12-01",
        queryCoverage: { "100": checked } } }, users);
    expect(result.opportunities[0]).toMatchObject({ fiscalYear: null, canEdit: false });
  });
  it("preserves recent writes and pending edits during a targeted absence check", () => {
    for (const extra of [{ updated_at: "2026-12-07T11:55:00Z" }, { pipeline_change_id: "pending" }]) {
      const report = buildPipelineReport([raw(1, extra)], users, new Date(checked), { id: 1, role: "admin" });
      const result = mergePipelineNxtSnapshot(report, { published_at: checked, rows: [remote({ not_seen: true, not_seen_checked_at: checked })],
        published_meta: { scope: "query", globalPublishedAt: "2026-12-01" } }, users);
      expect(result.opportunities).toEqual(report.opportunities);
    }
  });
  it("does not put unrelated app opportunities into review when the first source is query-scoped", () => {
    const report = buildPipelineReport([raw(1)], users, new Date(checked), { id: 1, role: "admin" });
    const result = mergePipelineNxtSnapshot(report, { published_at: checked, rows: [], published_meta: { scope: "query", globalPublishedAt: null } }, users);
    expect(result.opportunities).toEqual(report.opportunities);
  });
  it.each(["2026-12-01", "2026-12-07T12:01:00Z"])("keeps prior absence decisions unchanged for old or recently edited app rows (%s)", updated_at => {
    const report = buildPipelineReport([raw(1, { updated_at })], users, new Date(checked), { id: 1, role: "admin" });
    const prior = mergePipelineNxtSnapshot(report, { published_at: checked, rows: [] }, users);
    const later = mergePipelineNxtSnapshot(report, { published_at: "2026-12-09T12:00:00Z", rows: [],
      published_meta: { scope: "query", globalPublishedAt: checked } }, users);
    expect(later.opportunities).toEqual(prior.opportunities);
  });
  it("holds new missing-status opportunities outside active and closed totals without dropping their dates or amounts", () => {
    const report = merge([], [remote({ status_missing: true, opportunity_status: "Needs review", current_stage: "Status not recorded" })]);
    expect(report.opportunities[0]).toMatchObject({ status: "Needs review", fiscalYear: null, amount: 200,
      expectedDate: "2028-01-01", canEdit: false, canArchive: false, sourceWarning: expect.stringContaining("NXT has no status") });
    for (const view of ["active", "archive"]) expect(selectPipelineRows(report.opportunities, { year: "all", view })).toEqual([]);
    expect(selectPipelineRows(report.opportunities, { year: "all", view: "undated" })).toHaveLength(1);
  });
  it.each(["Active", "Funded", "Declined", "Archived"])("preserves a linked %s record's saved details while holding it for status review", status => {
    const local = raw(1, { opportunity_status: status, current_stage: status, closed_amount: 100 });
    const result = merge([local], [remote({ status_missing: true, opportunity_status: "Needs review", current_stage: "Status not recorded" })]);
    expect(result.opportunities).toHaveLength(1);
    expect(result.opportunities[0]).toMatchObject({ status, stage: status, amount: 100, expectedDate: "2027-01-01", fiscalYear: null,
      canEdit: false, canArchive: false, sourceWarning: expect.stringContaining("Previously saved details are retained") });
    expect(merge([local], [remote()]).opportunities[0]).toMatchObject({ fiscalYear: 2028, canEdit: true });
  });
  it("does not weaken pending-edit or identity-conflict safeguards for missing statuses", () => {
    const missing = remote({ status_missing: true });
    expect(merge([raw(1, { pipeline_change_id: "pending" })], [missing]).opportunities[0])
      .toMatchObject({ pendingChange: true, fiscalYear: 2027, amount: 100 });
    expect(merge([raw(1)], [{ ...missing, blackbaud_constituent_id: "999" }]).opportunities[0])
      .toMatchObject({ identityConflict: true, amount: null, canEdit: false });
  });
  it("updates linked values without duplicates and retains app editing identity", () => {
    const result = merge([raw(1), raw(2)], [remote()]);
    expect(result.opportunities).toHaveLength(1);
    expect(result.opportunities[0]).toMatchObject({ amount: 200, fiscalYear: 2028, canEdit: true, sourceOnly: false,
      fundraisers: [{ id: "1", name: "Fundraiser" }] });
    expect(result.opportunities[0].id).not.toContain("nxt:");
    expect(result.years).toContain(2028);
  });
  it("discovers unassigned and non-app fundraiser opportunities without granting mutation rights", () => {
    const result = merge([], [remote({ fundraiser_ids: [] }), remote({ id: "nxt:901", blackbaud_opportunity_id: "901", fundraiser_ids: ["999"] })]);
    expect(result.opportunities).toHaveLength(2);
    expect(result.opportunities.every(row => row.sourceOnly && !row.canEdit && !row.canArchive)).toBe(true);
    expect(pipelineTotals(result.opportunities).knownAmount).toBe(400);
    expect(result.opportunities[1].fundraisers[0].id).toBe("nxt:999");
  });
  it.each([{ pipeline_change_id: "pending" }, { updated_at: "2026-12-07T12:01:00Z" }, { updated_at: "2026-12-07T11:55:00Z" }])("preserves pending or recent app edits", extra => {
    expect(merge([raw(1, extra)], [remote()]).opportunities[0].amount).toBe(100);
  });
  it("does not resurrect locally archived prospects or clear omitted values", () => {
    const result = merge([raw(1, { prospect_status: "Archived" })], [remote({ available: {}, expected_date: null, estimated_amount: null, fundraiser_ids: null })]);
    expect(result.opportunities[0]).toMatchObject({ status: "Archived", amount: 100, expectedDate: "2027-01-01", fundraisers: [{ id: "1", name: "Fundraiser" }] });
  });
  it("honors explicit null and zero changes", () => {
    expect(merge([raw(1)], [remote({ expected_date: null, estimated_amount: 0 })]).opportunities[0]).toMatchObject({ amount: 0, fiscalYear: null, expectedDate: null });
  });
  it("holds constituent conflicts and never leaks a conflicting copy back in as a discovered row", () => {
    let result = merge([raw(1)], [remote({ blackbaud_constituent_id: "101" })]);
    expect(result.opportunities[0]).toMatchObject({ identityConflict: true, amount: null, fiscalYear: null, canEdit: false });
    result = merge([raw(1), raw(2, { blackbaud_constituent_id: "102" })], [remote()]);
    expect(result.opportunities).toHaveLength(1);
    expect(result.opportunities[0].identityConflict).toBe(true);
  });
  it("keeps missing links visible for review outside FY totals without deleting them", () => {
    const result = merge([raw(1)], []);
    expect(result.opportunities).toHaveLength(1);
    expect(result.opportunities[0]).toMatchObject({ fiscalYear: null, amount: 100, sourceWarning: expect.stringMatching(/Not returned/) });
  });
  it("does not merge by donor name or drop app-only opportunities", () => {
    const result = merge([raw(1, { blackbaud_opportunity_id: null })], [remote()]);
    expect(result.opportunities).toHaveLength(2);
  });
  it("leaves the saved report unchanged before the first complete source", () => {
    const report = buildPipelineReport([raw(1)]);
    expect(mergePipelineNxtSnapshot(report, { rows: [remote()] })).toBe(report);
  });
});
