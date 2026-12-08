// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ context: vi.fn(), read: vi.fn(), refresh: vi.fn(), transport: vi.fn(), metadata: vi.fn() }));
vi.mock("@/app/api/utils/fyRevenueContext", async original => ({ ...await original(), requireRevenueContext: m.context }));
vi.mock("@/app/api/utils/fySamePeriod", async original => ({ ...await original(), readSamePeriodState: m.read, refreshSamePeriod: m.refresh }));
vi.mock("@/app/api/utils/fyRevenueGoals", async original => ({ ...await original(), revenueTransport: m.transport }));
import { GET, POST } from "./route";
import { revenueError } from "@/utils/fyRevenueGoals";
const url = "https://app.example/api/reports/fy-revenue-goals/same-period/tax";
const request = (body, origin = "https://app.example") => new Request(url, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });
const input = { queryId: "31162", queryName: "Tax", columns: { giftId: "System Record ID", amount: "Gift Amount", giftDate: "Gift Date", giftType: "Gift Type" }, projection: "set_aside", confirmed: true };
beforeEach(() => {
  vi.clearAllMocks(); m.context.mockResolvedValue({ user: { id: 1 }, canManage: true });
  m.read.mockResolvedValue({ revision: null, source: null, snapshot: null, updatedBy: 8 });
  m.refresh.mockResolvedValue({ revision: "new", source: input, snapshot: { days: [] } });
  m.transport.mockResolvedValue({ metadata: m.metadata });
  m.metadata.mockResolvedValue({ id: "31162", name: "Tax", type: "Gift", select_fields: Object.values(input.columns).map(selected_field_name => ({ query_field: { selected_field_name } })) });
});
it("authenticates before reading a source or contacting NXT", async () => {
  m.context.mockRejectedValue(revenueError("Sign in", 401));
  expect((await GET(new Request(url))).status).toBe(401); expect((await POST(request({ operation: "fields" }))).status).toBe(401);
  expect(m.read).not.toHaveBeenCalled(); expect(m.transport).not.toHaveBeenCalled();
});
it("returns only saved summaries to authorized viewers without NXT calls", async () => {
  m.context.mockResolvedValue({ canManage: false });
  const response = await GET(new Request(url));
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).not.toHaveProperty("updatedBy"); expect(m.transport).not.toHaveBeenCalled();
});
it("requires manager authorization, a known query, and valid mapping before provider access", async () => {
  m.context.mockRejectedValueOnce(revenueError("Forbidden", 403));
  expect((await POST(request({ operation: "fields" }))).status).toBe(403);
  expect((await POST(request({ operation: "refresh", input: { ...input, confirmed: false }, revision: null }))).status).toBe(400);
  expect((await POST(new Request(url.replace("tax", "unknown"), { method: "POST" }))).status).toBe(404);
  expect(m.transport).not.toHaveBeenCalled();
});
it("inspects fields without executing a query and refreshes only the fixed source", async () => {
  expect((await POST(request({ operation: "fields" }))).status).toBe(200); expect(m.refresh).not.toHaveBeenCalled();
  expect((await POST(request({ operation: "refresh", input, revision: null }))).status).toBe(200);
  expect(m.transport).toHaveBeenCalledWith("https://app.example", "31162");
  expect(m.context).toHaveBeenCalledWith(true); expect(m.refresh).toHaveBeenCalledWith(expect.objectContaining({ kind: "tax", input, revision: null }));
});
it("rejects cross-origin or forged requests and sanitizes unexpected provider errors", async () => {
  expect((await POST(request({ operation: "fields" }, "https://other.example"))).status).toBe(403);
  expect((await POST(request({ operation: "fields", userId: 10 }))).status).toBe(400);
  m.transport.mockRejectedValue(new Error("private signed URL"));
  const response = await POST(request({ operation: "fields" }));
  expect(response.status).toBe(503); expect(await response.text()).not.toContain("private signed URL");
});
