// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => Object.fromEntries(["auth", "user", "schema", "access", "read", "refresh", "transport", "metadata", "savings"].map(k => [k, vi.fn()])));
vi.mock("@/auth", () => ({ auth: m.auth }));
vi.mock("@/app/api/utils/getOrCreateUser", () => ({ default: m.user }));
vi.mock("@/app/api/utils/ensureAppSchema", () => ({ default: m.schema }));
vi.mock("@/app/api/utils/reportAccess", () => ({ getReportAccessForUser: m.access }));
vi.mock("@/app/api/utils/fyRevenueGoals", async original => ({ ...await original(), readRevenueState: m.read, refreshRevenue: m.refresh, revenueTransport: m.transport }));
vi.mock("@/app/api/utils/fyRevenueSavings", () => ({ readDashboardSavings: m.savings }));
vi.mock("@/app/api/utils/fySamePeriod", () => ({ readSamePeriodStates: vi.fn(async () => ({ tax: { snapshot: null }, cash: { snapshot: null } })) }));
import { GET, POST } from "./route";
import { UNRESTRICTED_GOAL_CONFIG } from "@/app/api/utils/fyUnrestrictedGoal";
const url = "https://app.example/api/reports/fy-revenue-goals";
const request = (body, headers) => new Request(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
const input = { queryId: "31074", queryName: "Eligible gifts", columns: { giftId: "System Record ID", amount: "Gift Amount" }, projection: "remaining", confirmed: true };
beforeEach(() => {
  vi.clearAllMocks(); m.auth.mockResolvedValue({ user: { email: "test@example.org" } });
  m.user.mockResolvedValue({ id: 1, role: "admin", active: true }); m.access.mockResolvedValue({ canView: true });
  m.read.mockResolvedValue({ revision: null, source: null, snapshot: null, updatedBy: 3 });
  m.savings.mockResolvedValue({ savings: { revision: "saved-savings", entries: [] }, savingsError: "" });
  m.refresh.mockResolvedValue({ revision: "updated", source: input, snapshot: { receivedCents: 1000 } });
  m.transport.mockResolvedValue({ metadata: m.metadata });
  m.metadata.mockResolvedValue({ id: "31074", name: input.queryName, type: "Gift", select_fields: ["System Record ID", "Gift Amount"].map(name => ({ query_field: { selected_field_name: name } })) });
});
describe("FY Revenue Goals access and side effects", () => {
  it("authenticates before DB and NXT access", async () => {
    m.auth.mockResolvedValue(null);
    expect((await GET()).status).toBe(401); expect((await POST(request({}))).status).toBe(401);
    expect(m.schema).not.toHaveBeenCalled(); expect(m.transport).not.toHaveBeenCalled(); expect(m.savings).not.toHaveBeenCalled();
  });
  it("serves shared saved results without querying NXT or returning internal provenance", async () => {
    m.user.mockResolvedValue({ id: 2, role: "mgo", active: true });
    const response = await GET(); expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty("updatedBy");
    expect(m.transport).not.toHaveBeenCalled(); expect(m.refresh).not.toHaveBeenCalled();
  });
  it.each(["mgo", "executive"])("prevents %s from refreshing or reading metadata", async role => {
    m.user.mockResolvedValue({ id: 2, role, active: true });
    for (const operation of ["fields", "refresh"]) expect((await POST(request({ operation, input, revision: null }))).status).toBe(403);
    expect(m.transport).not.toHaveBeenCalled();
  });
  it("rejects inactive and unshared viewers", async () => {
    m.user.mockResolvedValue({ id: 2, role: "admin", active: false }); expect((await GET()).status).toBe(403);
    m.user.mockResolvedValue({ id: 2, role: "mgo", active: true }); m.access.mockResolvedValue({ canView: false }); expect((await GET()).status).toBe(403);
  });
  it.each(["admin", "advancement_services"])("allows %s to inspect fields without executing queries", async role => {
    m.user.mockResolvedValue({ id: 3, role, active: true });
    expect((await POST(request({ operation: "fields" }))).status).toBe(200); expect(m.refresh).not.toHaveBeenCalled();
  });
  it("requires confirmation and valid mappings before provider access", async () => {
    expect((await POST(request({ operation: "refresh", input: { ...input, confirmed: false }, revision: null }))).status).toBe(400);
    expect(m.transport).not.toHaveBeenCalled();
    expect((await POST(request({ operation: "refresh", input, revision: null }))).status).toBe(200);
    expect(m.refresh).toHaveBeenCalledWith(expect.objectContaining({ input, revision: null }));
  });
  it("rejects cross-origin, oversized, forged-user and unknown requests", async () => {
    expect((await POST(request({}, { origin: "https://other.example" }))).status).toBe(403);
    expect((await POST(request({ operation: "fields", userId: 2 }))).status).toBe(400);
    expect((await POST(request({ operation: "delete" }))).status).toBe(400);
    expect((await POST(request({ input: "x".repeat(8001) }))).status).toBe(413);
    expect(m.transport).not.toHaveBeenCalled();
  });
  it("does not expose SQL, donor data, or signed result URLs in unexpected failures", async () => {
    m.read.mockRejectedValue(new Error("secret signed URL")); const response = await GET();
    expect(response.status).toBe(503); expect(await response.text()).not.toContain("secret");
  });
  it("returns the fixed cash configuration only to authorized viewers, including after a refresh", async () => {
    const response = await GET();
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await response.json()).goal).toMatchObject(UNRESTRICTED_GOAL_CONFIG);
    const refreshed = await POST(request({ operation: "refresh", input, revision: null }));
    expect((await refreshed.json()).goal).toMatchObject(UNRESTRICTED_GOAL_CONFIG);
    m.auth.mockResolvedValue(null);
    const unauthorized = await GET();
    expect(unauthorized.status).toBe(401);
    expect(await unauthorized.text()).not.toContain("Parmelee");
  });
  it("includes independently saved savings on read and refresh without affecting NXT source totals", async () => {
    expect((await (await GET()).json()).savings.revision).toBe("saved-savings");
    const result = await (await POST(request({ operation: "refresh", input, revision: null }))).json();
    expect(result.savings.revision).toBe("saved-savings");
    expect(result.snapshot.receivedCents).toBe(1000);
    expect(m.savings).toHaveBeenCalledTimes(2);
  });
  it("keeps raw source data available when savings fail to load, without substituting zero savings", async () => {
    m.savings.mockResolvedValue({ savings: null, savingsError: "Savings unavailable." });
    m.read.mockResolvedValue({ snapshot: { receivedCents: 1000 } });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ snapshot: { receivedCents: 1000 }, savings: null, savingsError: "Savings unavailable." });
  });
  it("does not accept client overrides to fixed cash entries or the annual goal", async () => {
    expect((await POST(request({ operation: "refresh", input, revision: null, goal: { cents: 1 } }))).status).toBe(400);
    expect(m.transport).not.toHaveBeenCalled();
  });
});
