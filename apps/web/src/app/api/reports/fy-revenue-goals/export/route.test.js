// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => Object.fromEntries(["auth", "user", "access", "read", "manual", "savings", "cash", "pledges", "publicPledges", "opps", "comparison", "workbook"].map(key => [key, vi.fn()])));
vi.mock("@/auth", () => ({ auth: m.auth }));
vi.mock("@/app/api/utils/getOrCreateUser", () => ({ default: m.user }));
vi.mock("@/app/api/utils/ensureAppSchema", () => ({ default: vi.fn() }));
vi.mock("@/app/api/utils/reportAccess", () => ({ getReportAccessForUser: m.access }));
vi.mock("@/app/api/utils/fyRevenueGoals", () => ({ readRevenueState: m.read, publicRevenueState: value => value }));
vi.mock("@/app/api/utils/fyRevenueAdjustments", () => ({ readManualGoalConfig: m.manual }));
vi.mock("@/app/api/utils/fyRevenueSavings", () => ({ readDashboardSavings: m.savings }));
vi.mock("@/app/api/utils/fyBudgetCash", () => ({ readBudgetCashState: m.cash }));
vi.mock("@/app/api/utils/fyBudgetPledges", () => ({ readBudgetPledgeState: m.pledges, publicBudgetPledgeState: m.publicPledges }));
vi.mock("@/app/api/utils/opportunityInstallments", () => ({ readOpportunityInstallments: m.opps }));
vi.mock("@/app/api/utils/fySamePeriod", () => ({ readSamePeriodStates: m.comparison }));
vi.mock("@/app/api/utils/revenueGoalWorkbook", () => ({ revenueGoalWorkbook: m.workbook }));
import { GET } from "./route";
beforeEach(() => { vi.clearAllMocks(); m.auth.mockResolvedValue({ user: { email: "viewer@example.test" } });
  m.user.mockResolvedValue({ id: 4, role: "mgo", active: true }); m.access.mockResolvedValue({ canView: true });
  m.read.mockResolvedValue({ snapshot: {} }); m.manual.mockResolvedValue({ cents: 650000000 });
  m.savings.mockResolvedValue({ savings: { entries: [] } }); m.pledges.mockResolvedValue({ revision: "saved" });
  m.publicPledges.mockReturnValue({ rows: [{ name: "Fictional donor" }] });
  m.workbook.mockResolvedValue({ bytes: new Uint8Array([80, 75]), filename: "JU-FY27.xlsx" });
});
it.each(["signed-out", "inactive", "unshared"])("rejects %s before reading report details", async mode => {
  if (mode === "signed-out") m.auth.mockResolvedValue(null);
  if (mode === "inactive") m.user.mockResolvedValue({ id: 4, role: "mgo", active: false });
  if (mode === "unshared") m.access.mockResolvedValue({ canView: false });
  expect((await GET()).status).toBe(mode === "signed-out" ? 401 : 403);
  expect(m.read).not.toHaveBeenCalled(); expect(m.workbook).not.toHaveBeenCalled();
});
it("exports full authorized saved details and private attachment headers without refreshing", async () => {
  const response = await GET(); expect(response.status).toBe(200);
  expect(m.publicPledges).toHaveBeenCalledWith({ revision: "saved" }, { exportAll: true });
  expect(m.workbook).toHaveBeenCalledWith(expect.objectContaining({ pledgeData: { rows: [{ name: "Fictional donor" }] } }));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("content-type")).toContain("spreadsheetml.sheet");
  expect(response.headers.get("content-disposition")).toBe('attachment; filename="JU-FY27.xlsx"');
});
it("does not expose internal failures or produce a partial workbook", async () => {
  m.pledges.mockRejectedValueOnce(new Error("private SQL info")); const response = await GET();
  expect(response.status).toBe(503); expect(await response.text()).not.toContain("private SQL"); expect(m.workbook).not.toHaveBeenCalled();
});
