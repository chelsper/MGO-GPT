import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), user: vi.fn(), access: vi.fn(), refresh: vi.fn() }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/app/api/utils/getOrCreateUser", () => ({ default: mocks.user }));
vi.mock("@/app/api/utils/reportAccess", () => ({ getReportAccessForUser: mocks.access }));
vi.mock("@/app/api/utils/pipelineNxtSource", () => ({ refreshPipelineNxtSource: mocks.refresh }));
import { POST } from "./route";
const request = (body = { action: "start" }, headers = {}) => new Request("https://app.test/api/reports/opportunity-pipeline/refresh", {
  method: "POST", headers: { Origin: "https://app.test", "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { email: "manager@example.test" } });
  mocks.user.mockResolvedValue({ id: 1, role: "admin", active: true }); mocks.access.mockResolvedValue({ canView: true });
  mocks.refresh.mockResolvedValue({ status: "running", accepted: true });
});
describe("NXT pipeline refresh authorization", () => {
  it("requires sign-in before accessing the source", async () => {
    mocks.auth.mockResolvedValue(null); expect((await POST(request())).status).toBe(401); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each(["mgo", "executive"])("does not grant %s global refresh access", async role => {
    mocks.user.mockResolvedValue({ id: 1, role, active: true });
    expect((await POST(request())).status).toBe(403); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("enforces inactivity and report audience restrictions", async () => {
    mocks.user.mockResolvedValueOnce({ id: 1, role: "admin", active: false });
    expect((await POST(request())).status).toBe(403);
    mocks.access.mockResolvedValue({ canView: false }); expect((await POST(request())).status).toBe(403);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each([{ Origin: "https://evil.test" }, { "Sec-Fetch-Site": "cross-site" }, { Origin: "" }])("rejects cross-site or missing-origin calls", async headers => {
    expect((await POST(request(undefined, headers))).status).toBe(403); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each([{ action: "invalid" }, { action: "background" }, { action: "start", actorId: 2 }, { action: "query", queryId: "another" }, null])("rejects invalid/client-selected targets", async body => {
    expect((await POST(request(body))).status).toBe(400); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each(["admin", "advancement_services"])("uses the signed-in %s actor, never the acting workspace", async role => {
    mocks.user.mockResolvedValue({ id: 1, role, active: true });
    const response = await POST(request({ action: "continue" }, { Cookie: "acting_user_id=99" }));
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.refresh).toHaveBeenCalledWith({ actor: { id: 1, role, active: true }, origin: "https://app.test", action: "continue" });
  });
  it("sanitizes failures without claiming completion", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.refresh.mockRejectedValue(new Error("credential details"));
    const response = await POST(request()); expect(response.status).toBe(503); expect(await response.text()).not.toContain("credential"); log.mockRestore();
  });
  it.each(["full", "query", "pause"])("allows an explicit %s check only through the same authorized route", async action => {
    expect((await POST(request({ action }))).status).toBe(200);
    expect(mocks.refresh).toHaveBeenCalledWith({ actor: { id: 1, role: "admin", active: true }, origin: "https://app.test", action });
    mocks.refresh.mockClear(); mocks.user.mockResolvedValue({ id: 2, role: "mgo", active: true });
    expect((await POST(request({ action }))).status).toBe(403);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
