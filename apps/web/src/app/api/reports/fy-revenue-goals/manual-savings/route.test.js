// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => Object.fromEntries(["auth", "user", "schema", "access", "read", "save"].map(key => [key, vi.fn()])));
vi.mock("@/auth", () => ({ auth: m.auth }));
vi.mock("@/app/api/utils/getOrCreateUser", () => ({ default: m.user }));
vi.mock("@/app/api/utils/ensureAppSchema", () => ({ default: m.schema }));
vi.mock("@/app/api/utils/reportAccess", () => ({ getReportAccessForUser: m.access }));
vi.mock("@/app/api/utils/fyRevenueSavings", () => ({ readManualSavings: m.read, saveManualSavings: m.save }));
import { GET, POST } from "./route";
const url = "https://app.example/api/reports/fy-revenue-goals/manual-savings";
const request = (body, headers = {}) => new Request(url, { method: "POST", headers: {
  "Content-Type": "application/json", origin: "https://app.example", ...headers,
}, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); m.auth.mockResolvedValue({ user: { email: "test@example.org" } });
  m.user.mockResolvedValue({ id: 7, role: "admin", active: true }); m.access.mockResolvedValue({ canView: true });
  m.read.mockResolvedValue({ entries: [{ label: "Private saving" }] }); m.save.mockResolvedValue({ entries: [] });
});
it("authenticates before reading savings or changing them", async () => {
  m.auth.mockResolvedValue(null);
  for (const response of [await GET(), await POST(request({}))]) { expect(response.status).toBe(401); expect(response.headers.get("Cache-Control")).toContain("no-store"); }
  expect(m.read).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
});
it.each(["mgo", "executive"])("permits shared %s viewers to read but not write", async role => {
  m.user.mockResolvedValue({ id: 7, role, active: true }); const response = await GET();
  expect(response.status).toBe(200); expect((await response.json()).canManage).toBe(false);
  for (const operation of ["save", "archive", "restore"]) expect((await POST(request({ operation, revision: null, input: {} }))).status).toBe(403);
  expect(m.save).not.toHaveBeenCalled();
  m.access.mockResolvedValue({ canView: false }); expect((await GET()).status).toBe(403);
});
it.each(["admin", "advancement_services"])("records the authenticated %s actor, not one supplied by the client", async role => {
  m.user.mockResolvedValue({ id: 7, role, active: true });
  for (const operation of ["save", "archive", "restore"]) expect((await POST(request({ operation, revision: null, input: {} }))).status).toBe(200);
  expect(m.save).toHaveBeenLastCalledWith({ operation: "restore", revision: null, input: {}, user: { id: 7, role, active: true } });
});
it("rejects unsafe origins, missing origins, forged identities and invalid commands before writes", async () => {
  expect((await POST(request({ operation: "save", revision: null }, { origin: "https://other.example" }))).status).toBe(403);
  expect((await POST(request({ operation: "save", revision: null }, { origin: "" }))).status).toBe(403);
  expect((await POST(request({ operation: "save", revision: null }, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
  expect((await POST(request({ operation: "save", revision: null, userId: 5 }))).status).toBe(400);
  expect((await POST(request({ operation: "save", revision: "old" }))).status).toBe(409);
  expect((await POST(request({ operation: "delete", revision: null }))).status).toBe(400);
  expect((await POST(request({ operation: "save", revision: null, input: "x".repeat(9000) }))).status).toBe(413);
  expect(m.save).not.toHaveBeenCalled();
});
it("redacts unexpected failures without blaming NXT and denies inactive accounts", async () => {
  m.read.mockRejectedValue(new Error("SECRET database")); const response = await GET();
  expect(response.status).toBe(503); const text = await response.text(); expect(text).not.toMatch(/SECRET|NXT/);
  m.user.mockResolvedValue({ role: "admin", active: false }); expect((await POST(request({}))).status).toBe(403);
});
