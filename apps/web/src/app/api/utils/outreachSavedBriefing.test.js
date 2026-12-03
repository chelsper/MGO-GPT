import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ sql: vi.fn(), giving: vi.fn(), pledges: vi.fn(), nxt: vi.fn() }));
vi.mock("./sql", () => ({ default: mocks.sql }));
vi.mock("./portfolioGivingSnapshots", () => ({ withPortfolioGivingSnapshot: mocks.giving }));
vi.mock("./prospectPledgeStatus", () => ({ readProspectPledgeStatus: mocks.pledges }));
vi.mock("./blackbaud", () => ({ blackbaudApiFetch: mocks.nxt }));
import { readOutreachSavedBriefing } from "./outreachSavedBriefing";
const input = { workspaceUserId: 8, authUserId: 7, constituentId: "123", name: "Fictional Avery", origin: "https://app.test", now: new Date("2026-12-03T18:00:00Z") };
let summaries, activities;
beforeEach(() => {
  vi.clearAllMocks();
  summaries = [{ payload: { constituentId: "123", mapped: { constituent: { id: "123" },
    primaryBusinessRelationship: { organizationName: "Fictional Business" }, lifetimeGiving: { totalGiving: 1000000 } } }, updated_at: "2026-12-02T12:00:00Z" }];
  const entry = { id:"909", date:"2026-09-30", checkedAt:"2026-12-03T12:00:00Z" };
  activities = [{kind:"action",bound:true,activity:{version:1,...entry,details:{version:1,kind:"action",...entry,summary:"Discussed scholarship plans"}}}];
  mocks.sql.mockImplementation(async (parts) => parts.join("").includes("SELECT summary_payload") ? summaries : activities);
  mocks.giving.mockImplementation(async (_workspace, _id, summary) => summary);
  mocks.pledges.mockResolvedValue({byConstituentId:{"123":{count:3,balanceCents:27250000,nextPaymentDueDate:"2027-01-30",verifiedAt:"2026-11-18T12:00:00Z"}}});
});
it("uses portfolio rules for connection, giving, full last-action description and pledges beyond the outreach deadline", async () => {
  const value = await readOutreachSavedBriefing(input);
  expect(value.sections.map(s => s.key)).toEqual(["relationship","giving","action","pledges"]);
  expect(value.sections.find(s=>s.key==="giving").text).toContain("$1,000,000.00");
  expect(value.sections.find(s=>s.key==="action").text).toContain("Discussed scholarship plans");
  expect(value.sections.find(s=>s.key==="pledges").text).toContain("3 active pledges with $272,500.00 remaining");
  expect(value.sections.find(s=>s.key==="pledges").text).toContain("Jan 30, 2027");
  expect(value.incomplete).toBe(false); expect(mocks.nxt).not.toHaveBeenCalled();
  for (const [parts, ...args] of mocks.sql.mock.calls) {
    expect(parts.join("")).not.toMatch(/INSERT|UPDATE|DELETE/);
    expect(parts.join("")).toContain("workspace_user_id =");
    expect(parts.join("")).toContain("auth_user_id =");
    expect(parts.join("")).toContain("constituent_id =");
    expect(args).toContain(8); expect(args).toContain(7); expect(args).toContain("123");
  }
  expect(mocks.pledges).toHaveBeenCalledWith({workspaceUserId:8,origin:input.origin});
});
it.each(["wrong-id","no-id","future"])("never borrows a summary with %s", async mode => {
  if (mode === "wrong-id") summaries[0].payload.mapped.constituent.id = "999";
  if (mode === "no-id") { delete summaries[0].payload.constituentId; delete summaries[0].payload.mapped.constituent; }
  if (mode === "future") summaries[0].updated_at = "2099-01-01T00:00:00Z";
  expect((await readOutreachSavedBriefing(input)).sections.map(s=>s.key)).not.toContain("giving");
});
it("does not attach details from a different action or resurrect activity after a newer empty check", async () => {
  activities[0].activity.details.id = "808";
  expect((await readOutreachSavedBriefing(input)).sections.find(s=>s.key==="action").text).not.toContain("Discussed");
  activities.push({kind:"action",bound:true,activity:{version:1,id:null,date:null,checkedAt:"2026-12-03T13:00:00Z"}});
  const value = await readOutreachSavedBriefing(input);
  expect(value.sections.map(s=>s.key)).not.toContain("action");
  expect(value.activityCheckedAt.action).toBe("2026-12-03T13:00:00.000Z");
});
it("retains available saved sources on partial failure without live fallback", async () => {
  mocks.sql.mockRejectedValue(new Error("Fictional database error"));
  const value = await readOutreachSavedBriefing(input);
  expect(value.incomplete).toBe(true); expect(value.sections.map(s=>s.key)).toEqual(["pledges"]);
  expect(mocks.nxt).not.toHaveBeenCalled(); expect(JSON.stringify(value)).not.toContain("database error");
});
it("returns no raw donor payloads, unrelated pledge records, or credentials", async () => {
  summaries[0].payload.raw = { secret:"do-not-return" };
  mocks.pledges.mockResolvedValue({byConstituentId:{"999":{count:7,balanceCents:11111}}});
  const value = await readOutreachSavedBriefing(input);
  expect(value.sections.map(s=>s.key)).not.toContain("pledges");
  expect(JSON.stringify(value)).not.toContain("do-not-return");
  expect(Object.keys(value)).toEqual(["sections","activityCheckedAt","incomplete"]);
});
