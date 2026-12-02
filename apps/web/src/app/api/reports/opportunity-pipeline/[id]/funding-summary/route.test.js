import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), schema: vi.fn(), user: vi.fn(), access: vi.fn(), summary: vi.fn() }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/app/api/utils/ensureAppSchema", () => ({ default: mocks.schema }));
vi.mock("@/app/api/utils/getOrCreateUser", () => ({ default: mocks.user }));
vi.mock("@/app/api/utils/reportAccess", () => ({ getReportAccessForUser: mocks.access }));
vi.mock("@/app/api/utils/pipelineFundingSummary", () => ({ readPipelineFundingSummary: mocks.summary }));
import { GET } from "./route";
const request = () => new Request("https://example.test/api/reports/opportunity-pipeline/1/funding-summary", { headers: { cookie: "workspace_acting_user_id=10" } });
const params = { params: { id: "1" } };
beforeEach(() => {
  vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { email: "viewer@example.test" } });
  mocks.user.mockResolvedValue({ id: 99, role: "mgo", active: true }); mocks.access.mockResolvedValue({ canView: true });
  mocks.summary.mockResolvedValue({ opportunityId: "1", source: "saved_app_records", gifts: [] });
});
it("uses the signed-in report audience, not workspace impersonation or editing rights", async () => {
  const response = await GET(request(), params);
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(mocks.access).toHaveBeenCalledWith("opportunity-pipeline", expect.objectContaining({ id: 99 }));
  expect(mocks.summary).toHaveBeenCalledWith("1");
});
it.each(["anonymous", "inactive", "report denied"])("blocks %s before reading funding details", async reason => {
  if (reason === "anonymous") mocks.auth.mockResolvedValue(null);
  if (reason === "inactive") mocks.user.mockResolvedValue({ id: 99, active: false });
  if (reason === "report denied") mocks.access.mockResolvedValue({ canView: false });
  const response = await GET(request(), params);
  expect(response.status).toBe(reason === "anonymous" ? 401 : 403);
  expect(response.headers.get("cache-control")).toBe("private, no-store"); expect(mocks.summary).not.toHaveBeenCalled();
});
it("rejects invalid IDs and sanitizes database failures", async () => {
  expect((await GET(request(), { params: { id: "1 OR 1=1" } })).status).toBe(400); expect(mocks.schema).not.toHaveBeenCalled();
  const logger = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.summary.mockRejectedValue(new Error("private donor data"));
  const response = await GET(request(), params); expect(response.status).toBe(500); expect(await response.text()).not.toContain("private donor"); logger.mockRestore();
});
