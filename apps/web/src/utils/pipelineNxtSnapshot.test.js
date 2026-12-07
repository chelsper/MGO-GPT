import { describe, expect, it } from "vitest";
import { buildPipelineReport, pipelineTotals } from "./pipelineReport";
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
