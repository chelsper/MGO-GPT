// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => Object.fromEntries(["auth", "user", "schema", "access", "read", "save", "exclude"].map(key => [key, vi.fn()])));
vi.mock("@/auth", () => ({ auth: m.auth }));
vi.mock("@/app/api/utils/getOrCreateUser", () => ({ default: m.user }));
vi.mock("@/app/api/utils/ensureAppSchema", () => ({ default: m.schema }));
vi.mock("@/app/api/utils/reportAccess", () => ({ getReportAccessForUser: m.access }));
vi.mock("@/app/api/utils/opportunityInstallments", () => ({ readOpportunityInstallments: m.read, saveOpportunityInstallment: m.save, excludeOpportunityInstallment: m.exclude }));
import { GET, POST } from "./route";
const url = "https://app.example/api/reports/fy-revenue-goals/opportunity-installments";
const get = (suffix = "") => GET(new Request(url + suffix));
const post = (patch = {}, headers = {}) => POST(new Request(url, { method: "POST", headers: { "Content-Type": "application/json", origin: "https://app.example", ...headers },
  body: JSON.stringify({ operation: "save", revision: null, input: {}, ...patch }) }));
beforeEach(() => {
  vi.clearAllMocks(); m.auth.mockResolvedValue({ user: { email: "test@example.org" } });
  m.user.mockResolvedValue({ id: 7, role: "admin", active: true }); m.access.mockResolvedValue({ canView: true });
  m.read.mockImplementation(async () => ({ entries: [], history: [{ reason: "Private audit" }] })); m.save.mockResolvedValue({ entries: [] });
  m.exclude.mockResolvedValue({ entries: [] });
});
it("requires sign-in and no-store for reads and writes", async () => {
  m.auth.mockResolvedValue(null);
  for (const response of [await get(), await post()]) { expect(response.status).toBe(401); expect(response.headers.get("Cache-Control")).toContain("no-store"); }
  expect(m.read).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
});
it.each(["mgo", "executive"])("allows authorized %s dashboard reads without audit or draft editing", async role => {
  m.user.mockResolvedValue({ id: 7, role, active: true });
  expect((await (await get()).json()).forecast.history).toEqual([]);
  expect((await get("?opportunityId=1")).status).toBe(403); expect((await post()).status).toBe(403);
  expect((await get("?opportunityId=nxt%3A901")).status).toBe(403);
  expect((await post({ operation: "exclude" })).status).toBe(403); expect(m.exclude).not.toHaveBeenCalled();
  m.access.mockResolvedValue({ canView: false }); expect((await get()).status).toBe(403);
});
it.each(["admin", "advancement_services"])("allows %s planning but also requires pipeline access", async role => {
  m.user.mockResolvedValue({ id: 7, role, active: true });
  expect((await get("?opportunityId=1")).status).toBe(200); expect((await post()).status).toBe(200);
  expect((await get("?opportunityId=nxt%3A901")).status).toBe(200);
  expect(m.read).toHaveBeenLastCalledWith({ opportunityId: "nxt:901" });
  expect(m.save).toHaveBeenLastCalledWith(expect.objectContaining({ user: { id: 7, role, active: true } }));
  expect((await post({ operation: "exclude" })).status).toBe(200); expect(m.exclude).toHaveBeenCalledOnce();
  m.access.mockResolvedValue({ canView: false }); expect((await get("?opportunityId=1")).status).toBe(403); expect((await post()).status).toBe(403);
});
it("rejects cross-site, missing origins, bad identifiers and forged actors", async () => {
  for (const headers of [{ origin: "https://other.example" }, { origin: "" }, { "sec-fetch-site": "cross-site" }]) expect((await post({}, headers)).status).toBe(403);
  expect((await post({ userId: 99 })).status).toBe(400);
  expect((await get("?opportunityId=../1")).status).toBe(400);
  for (const id of ["nxt:0", "nxt:-1", "nxt:901/2", "nxt:1e2", "NXT:901", "nxt:99999999999999999"])
    expect((await get(`?opportunityId=${encodeURIComponent(id)}`)).status).toBe(400);
  expect((await post({ input: "x".repeat(9000) })).status).toBe(413);
  expect(m.save).not.toHaveBeenCalled();
});
it("redacts unexpected failures and denies inactive users", async () => {
  m.read.mockRejectedValue(new Error("SECRET")); const response = await get(); expect(response.status).toBe(503); expect(await response.text()).not.toContain("SECRET");
  m.user.mockResolvedValue({ active: false, role: "admin" }); expect((await post()).status).toBe(403);
});
