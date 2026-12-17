import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ auth: vi.fn(), schema: vi.fn(), workspace: vi.fn(), cache: vi.fn(), sky: vi.fn(), save: vi.fn() }));
vi.mock("@/app/api/utils/pledgeReminderLogStore", () => ({ createReminderLogStore: () => ({ prepare: m.save }) }));
vi.mock("@/auth", () => ({ auth: m.auth }));
vi.mock("@/app/api/utils/ensureAppSchema", () => ({ default: m.schema }));
vi.mock("@/app/api/utils/getWorkspaceUser", () => ({ default: m.workspace }));
vi.mock("@/app/api/utils/blackbaud", () => ({ blackbaudApiFetch: m.sky }));
vi.mock("@/app/api/utils/pledgePaymentStore", () => ({ pledgeScope: (user, origin) => `${user}:${origin}`, readReminderSelection: m.cache }));
vi.mock("@/utils/standingsPeriods", () => ({ getStandingsPeriods: () => ({ asOf: "2026-11-18" }) }));
import { POST } from "./route";
const body = () => ({ operation: "prepare", jobId: "job", view: "pastDue", today: "2026-11-18", pledges: [{ id: "1", refreshedAt: "2026-11-18T12:00:00Z" }] });
const request = (b = body(), origin = "https://ju.test") => new Request("https://ju.test/api/pledge-payments/reminders", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(b) });
const cache = () => ({ source: { queryId: "12033" }, job: { id: "job", discoveryComplete: true, status: "completed" }, records: [{
  id: "1", constituentId: "10", lookupId: "P100", name: "Fictional Avery", stale: false, refreshedAt: "2026-11-18T12:00:00Z",
  totalCents: 10000, balanceCents: 8000, fundDescriptions: ["Scholarships"], payments: [{ amountCents: 2000, date: "2026-11-01" }],
  installments: [{ id: "11", date: "2026-11-01", amountCents: 10000, balanceCents: 8000 }],
}] });
const pdfBody = () => ({ ...body(), operation: "pdf", confirm: true, letterDate: "2026-11-18", fields: {
  Addressee: "Fictional Avery", Address_Line_1: "10 Test St", Address_Line_2: "", City: "Jacksonville", State: "FL", Zip: "01234",
} });
const gift = () => ({ id: "1", type: "Pledge", lookup_id: "P100", constituent_id: "10", amount: { value: 100 }, balance: { value: 80 } });
const schedule = () => ({ pledge_id: "1", installments: [{ id: "11", date: "2026-11-01", amount: { value: 100 }, balance: 80 }] });
let profile;
beforeEach(() => {
  vi.clearAllMocks(); m.save.mockResolvedValue({ snapshotId: "10000000-0000-4000-8000-000000000001" }); m.auth.mockResolvedValue({ user: { email: "staff@example.test" } });
  m.workspace.mockResolvedValue({ sessionUser: { id: 7, role: "advancement_services", active: true }, workspaceUser: { id: 99, role: "mgo" } });
  m.cache.mockResolvedValue(cache()); profile = { id: "10", name: "Fictional Avery", deceased: false, inactive: false, no_valid_address: false,
    address: { constituent_id: "10", address_lines: "10 Test St", city: "Jacksonville", state: "FL", postal_code: "32211", country: "United States", inactive: false, do_not_mail: false } };
  m.sky.mockImplementation(async path => {
    if (path === "/gift/v1/gifts/1") return gift();
    if (path === "/gft-gifts/v2/gifts/1/installments") return schedule();
    if (path === "/constituent/v1/constituents/10") return profile;
    throw new Error("Unexpected provider read");
  });
});
describe("pledge reminder preparation boundary", () => {
  it("checks the balance and schedule before recipient details with the reviewer's connection", async () => {
    const response = await POST(request()); expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.json()).draft.pledge.amountDueCents).toBe(8000);
    expect(m.cache).toHaveBeenCalledWith("7:https://ju.test", ["1"]);
    expect(m.sky.mock.calls.map(([path]) => path)).toEqual(["/gift/v1/gifts/1", "/gft-gifts/v2/gifts/1/installments", "/constituent/v1/constituents/10"]);
    for (const [, options] of m.sky.mock.calls) expect(options).toEqual({ userId: 7, authUserId: 7, origin: "https://ju.test", method: "GET", timeoutMs: expect.any(Number), maxRetries: 0 });
  });
  it("rechecks live balances for CSV without trusting client amounts or fetching addresses", async () => {
    const response = await POST(request({ ...body(), operation: "check", amountDueCents: 1 }));
    expect(await response.json()).toEqual({ verified: true, pledgeId: "1", refreshedAt: body().pledges[0].refreshedAt });
    expect(m.sky).toHaveBeenCalledTimes(2);
    expect(m.cache).toHaveBeenCalledTimes(2);
  });
  it("does not mistake the final selection check for live verification", async () => {
    const response = await POST(request({ ...body(), operation: "check_selection" }));
    expect(await response.json()).toEqual({ selectionCurrent: true });
    expect((await POST(request({ ...body(), operation: "check", pledges: [...body().pledges, { id: "2", refreshedAt: "now" }] }))).status).toBe(400);
    expect(m.sky).not.toHaveBeenCalled();
  });
  it.each(["prepare", "check", "pdf"])("holds a settled, partially paid, reassigned or rescheduled pledge during %s", async operation => {
    const data = { ...pdfBody(), operation };
    for (const change of [{ balance: { value: 0 } }, { balance: { value: 60 } }, { constituent_id: "12" }, { amount: { value: 150 } }]) {
      m.sky.mockResolvedValueOnce({ ...gift(), ...change });
      const result = await POST(request(data));
      expect(result.status).toBe(409);
      expect(await result.json()).toMatchObject({ changedPledgeId: "1" });
    }
    const moved = schedule(); moved.installments[0].date = "2026-12-12";
    m.sky.mockResolvedValueOnce(gift()).mockResolvedValueOnce(moved);
    expect((await POST(request(data))).status).toBe(409);
    expect(m.sky).toHaveBeenCalledTimes(6);
    expect(m.save).not.toHaveBeenCalled();
  });
  it("fails closed on unavailable or inconsistent NXT data, including an upcoming pledge", async () => {
    const data = cache(); data.records[0].installments[0].date = "2026-12-01"; m.cache.mockResolvedValue(data);
    for (const payload of [{}, { ...gift(), id: "3" }, gift()]) {
      m.sky.mockResolvedValueOnce(payload);
      if (payload.id === "1") m.sky.mockResolvedValueOnce({ installments: [] });
      const result = await POST(request({ ...pdfBody(), view: "upcoming" }));
      expect(result.status).toBe(503); expect(await result.text()).toContain("couldn't confirm");
    }
    expect(m.save).not.toHaveBeenCalled();
  });
  it("requires active reviewer access, never acting-MGO authority", async () => {
    m.auth.mockResolvedValueOnce(null); expect((await POST(request())).status).toBe(401);
    for (const user of [{ id: 7, role: "mgo", active: true }, { id: 7, role: "admin", active: false }]) {
      m.workspace.mockResolvedValue({ sessionUser: user, workspaceUser: { role: "admin", active: true } });
      expect((await POST(request())).status).toBe(403);
    }
    expect(m.cache).not.toHaveBeenCalled(); expect(m.sky).not.toHaveBeenCalled();
  });
  it("rejects cross-origin, invalid IDs, bulk preparation, repeats and excessive requests before NXT", async () => {
    expect((await POST(request(body(), "https://evil.test"))).status).toBe(403);
    for (const b of [{ ...body(), view: "all" }, { ...body(), pledges: [] }, { ...body(), pledges: [{ id: "1/../2", refreshedAt: "now" }] },
      { ...body(), pledges: [...body().pledges, ...body().pledges] }, { ...body(), operation: "check", pledges: Array.from({ length: 201 }, (_, i) => ({ id: String(i + 1), refreshedAt: "now" })) }])
      expect((await POST(request(b))).status).toBe(400);
    expect(m.sky).not.toHaveBeenCalled();
  });
  it.each(["running", "paused", "cancelled"])("holds %s jobs", async status => {
    const data = cache(); data.job.status = status; m.cache.mockResolvedValue(data);
    expect((await POST(request())).status).toBe(409); expect(m.sky).not.toHaveBeenCalled();
  });
  it("rejects stale, absent, changed, legacy, duplicate and wrong-day data", async () => {
    for (const mutate of [d => { d.records[0].stale = true; }, d => { d.records = []; }, d => { d.records[0].refreshedAt = "changed"; },
      d => { d.requiresQueryRefresh = true; }, d => { d.records.push(d.records[0]); }, d => { d.job.discoveryComplete = false; }]) {
      const data = cache(); mutate(data); m.cache.mockResolvedValue(data);
      expect((await POST(request())).status).toBe(409);
    }
    m.cache.mockResolvedValue(cache()); expect((await POST(request({ ...body(), today: "2026-11-17" }))).status).toBe(409);
    expect(m.sky).not.toHaveBeenCalled();
  });
  it("preserves ready pledges in completed-with-errors jobs and holds changed cache after reading", async () => {
    const data = cache(); data.job.status = "completed_with_errors"; m.cache.mockResolvedValue(data);
    expect((await POST(request())).status).toBe(200);
    m.cache.mockResolvedValueOnce(cache()).mockResolvedValueOnce({ ...cache(), job: { ...cache().job, id: "new" } });
    expect((await POST(request())).status).toBe(409);
  });
  it("returns a blocked draft for Do not mail and sanitizes upstream failures", async () => {
    profile.address.do_not_mail = true;
    expect((await (await POST(request())).json()).draft.blocked).toContain("Do not mail");
    m.sky.mockRejectedValueOnce(new Error("private token donor data")); const response = await POST(request());
    expect(response.status).toBe(503); expect(await response.text()).not.toContain("private token");
  });
  it("prepares one private PDF and primary-email handoff from server pledge data without any write or send", async () => {
    profile.email = { constituent_id: "10", address: "avery@example.test", inactive: false, do_not_email: false };
    const response = await POST(request({ ...pdfBody(), amountDueCents: 9999999, email: "attacker@example.test" }));
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
    const { handoff } = await response.json();
    expect(handoff).toMatchObject({ pledgeId: "1", refreshedAt: "2026-11-18T12:00:00Z", letterDate: "2026-11-18", email: { address: "avery@example.test", reason: "" } });
    expect(Buffer.from(handoff.pdf, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(m.sky).toHaveBeenCalledTimes(3); expect(m.sky.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
    expect(m.cache).toHaveBeenCalledTimes(2);
    expect(m.save).toHaveBeenCalledOnce(); expect(handoff.recording.snapshotId).toBe("10000000-0000-4000-8000-000000000001");
  });
  it("requires confirmation and bounded valid fields before reading NXT for PDFs", async () => {
    for (const change of [{ confirm: false }, { letterDate: "2026-02-30" }, { fields: null }, { fields: [] }, { fields: { ...pdfBody().fields, Addressee: "x".repeat(501) } }, { pledges: [body().pledges[0], { id: "2", refreshedAt: body().pledges[0].refreshedAt }] }]) {
      expect((await POST(request({ ...pdfBody(), ...change }))).status).toBe(400);
    }
    expect(m.sky).not.toHaveBeenCalled(); expect(m.cache).not.toHaveBeenCalled();
  });
  it("preserves the PDF and manual email handoff if local history cannot be saved", async () => {
    profile.email = { constituent_id: "10", address: "avery@example.test", inactive: false, do_not_email: false };
    m.save.mockRejectedValueOnce(new Error("private database failure"));
    const response = await POST(request(pdfBody()));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.handoff.recording).toBeNull();
    expect(result.handoff.email.address).toBe("avery@example.test");
    expect(Buffer.from(result.handoff.pdf, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(JSON.stringify(result)).not.toContain("private database failure");
    expect(m.sky.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
  });
  it("keeps a missing or restricted email out without preventing a valid postal PDF", async () => {
    const missing = await POST(request(pdfBody())); expect(missing.status).toBe(200);
    expect((await missing.json()).handoff.email.address).toBe("");
    profile.email = { constituent_id: "10", address: "avery@example.test", inactive: false, do_not_email: true };
    const restricted = await POST(request(pdfBody())); expect(restricted.status).toBe(200);
    expect((await restricted.json()).handoff.email).toMatchObject({ address: "", reason: expect.stringContaining("restricted") });
    expect(m.save).not.toHaveBeenCalled();
  });
  it("rejects stale cache, changed cache after generation and changed recipient restrictions", async () => {
    const data = cache(); data.records[0].stale = true; m.cache.mockResolvedValueOnce(data);
    expect((await POST(request(pdfBody()))).status).toBe(409); expect(m.sky).not.toHaveBeenCalled();
    m.cache.mockResolvedValueOnce(cache()).mockResolvedValueOnce({ ...cache(), job: { ...cache().job, id: "other" } });
    expect((await POST(request(pdfBody()))).status).toBe(409);
    profile.deceased = true;
    expect((await POST(request(pdfBody()))).status).toBe(400);
  });
  it("denies an unauthenticated or unauthorized PDF request before any provider read", async () => {
    m.auth.mockResolvedValueOnce(null); expect((await POST(request(pdfBody()))).status).toBe(401);
    m.workspace.mockResolvedValue({ sessionUser: { id: 7, role: "mgo", active: true }, workspaceUser: { role: "admin" } });
    expect((await POST(request(pdfBody()))).status).toBe(403); expect(m.sky).not.toHaveBeenCalled();
  });
});
