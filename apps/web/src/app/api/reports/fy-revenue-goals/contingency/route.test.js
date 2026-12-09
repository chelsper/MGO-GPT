// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => Object.fromEntries(["auth", "user", "schema", "access", "read", "save"].map(key => [key, vi.fn()])));
vi.mock("@/auth", () => ({ auth: m.auth }));
vi.mock("@/app/api/utils/getOrCreateUser", () => ({ default: m.user }));
vi.mock("@/app/api/utils/ensureAppSchema", () => ({ default: m.schema }));
vi.mock("@/app/api/utils/reportAccess", () => ({ getReportAccessForUser: m.access }));
vi.mock("@/app/api/utils/fyRevenueContingency", () => ({ readContingencyFunding: m.read, saveContingencyFunding: m.save }));
import { GET, POST } from "./route";
const request = (body, headers = {}) => new Request("https://app.example/api/reports/fy-revenue-goals/contingency", { method: "POST", headers: {
  "Content-Type": "application/json", origin: "https://app.example", ...headers,
}, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); m.auth.mockResolvedValue({ user: { email: "test@example.org" } });
  m.user.mockResolvedValue({ id: 7, role: "admin", active: true }); m.access.mockResolvedValue({ canView: true });
  m.read.mockResolvedValue({ entries: [] }); m.save.mockResolvedValue({ entries: [] });
});
it("authenticates before reading or changing contingency funding", async () => {
  m.auth.mockResolvedValue(null);
  for (const response of [await GET(), await POST(request({}))]) { expect(response.status).toBe(401); expect(response.headers.get("Cache-Control")).toContain("no-store"); }
  expect(m.read).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
});
it.each(["mgo", "executive"])("allows shared %s viewers to read but never write", async role => {
  m.user.mockResolvedValue({ id: 7, role, active: true }); const response = await GET();
  expect(response.status).toBe(200); expect((await response.json()).canManage).toBe(false);
  for (const operation of ["save", "archive", "restore"]) expect((await POST(request({ operation, revision: null, input: {} }))).status).toBe(403);
  expect(m.save).not.toHaveBeenCalled(); m.access.mockResolvedValue({ canView: false }); expect((await GET()).status).toBe(403);
});
it.each(["admin", "advancement_services"])("uses the authenticated %s actor for all operations", async role => {
  m.user.mockResolvedValue({ id: 7, role, active: true });
  for (const operation of ["save", "archive", "restore"]) expect((await POST(request({ operation, revision: null, input: {} }))).status).toBe(200);
  expect(m.save).toHaveBeenLastCalledWith({ operation: "restore", revision: null, input: {}, user: { id: 7, role, active: true } });
});
it("rejects cross-site, forged and invalid commands before writes", async () => {
  for (const headers of [{ origin: "https://other.example" }, { origin: "" }, { "sec-fetch-site": "cross-site" }, { "Content-Type": "text/plain" }])
    expect((await POST(request({ operation: "save", revision: null }, headers))).status).toBe(403);
  for (const [body, status] of [[{ operation: "save", revision: null, userId: 9 }, 400], [{ operation: "save", revision: "old" }, 409],
    [{ operation: "delete", revision: null }, 400], [{ operation: "save", revision: null, input: "x".repeat(9000) }, 413]])
    expect((await POST(request(body))).status).toBe(status);
  expect(m.save).not.toHaveBeenCalled();
});
it("redacts storage failures and denies inactive users", async () => {
  m.read.mockRejectedValue(new Error("SECRET database")); const result = await GET(); expect(result.status).toBe(503); expect(await result.text()).not.toContain("SECRET");
  m.user.mockResolvedValue({ role: "admin", active: false }); expect((await POST(request({}))).status).toBe(403);
});
