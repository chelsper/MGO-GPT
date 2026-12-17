import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), schema: vi.fn(), workspace: vi.fn(), readCache: vi.fn(), acquire: vi.fn(), sky: vi.fn(), batch: vi.fn() }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/app/api/utils/ensureAppSchema", () => ({ default: mocks.schema }));
vi.mock("@/app/api/utils/getWorkspaceUser", () => ({ default: mocks.workspace }));
vi.mock("@/app/api/utils/blackbaud", () => ({ blackbaudApiFetch: mocks.sky, downloadBlackbaudQueryResultWithMetadata: vi.fn() }));
vi.mock("@/app/api/utils/pledgePaymentStore", () => ({ pledgeScope: (userId, origin) => `${userId}:${origin}`, readPledgeCache: mocks.readCache, acquirePledgeStore: mocks.acquire }));
vi.mock("@/app/api/utils/pledgePaymentPipeline", async (original) => ({ ...await original(), runPledgeBatch: mocks.batch }));
import { GET, POST } from "./route";
const get = () => new Request("https://app.example/api/pledge-payments");
const post = (body = { action: "start" }, origin = "https://app.example") => new Request(get(), { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const reviewer = { id: 1, role: "advancement_services", active: true };
let store;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.sky.mockReset();
  mocks.auth.mockResolvedValue({ user: { email: "reviewer@example.com" } });
  mocks.workspace.mockResolvedValue({ sessionUser: reviewer, workspaceUser: { id: 99, role: "mgo" } });
  mocks.readCache.mockResolvedValue({ job: null, records: [], issues: [] });
  store = { job: null, saveJob: vi.fn(), retryFailed: vi.fn(), release: vi.fn().mockResolvedValue() };
  mocks.acquire.mockResolvedValue(store);
  mocks.batch.mockResolvedValue();
});

describe("restricted pledge payment route", () => {
  describe("individual pledge refresh", () => {
    const ref = { action: "refresh_one", jobId: "job", pledgeId: "17", refreshedAt: "2026-12-01T12:00:00Z" };
    const gift = { id: "17", type: "Pledge", constituent_id: "10", amount: { value: 100 }, balance: { value: 50 } };
    beforeEach(() => {
      store.job = { id: "job", discoveryComplete: true, status: "completed", source: "saved_query", queryId: "12033" };
      store.itemForRefresh = vi.fn().mockResolvedValue({ pledgeId: "17", runId: "job", status: "success",
        payload: { id: "17", constituentId: "10", refreshedAt: ref.refreshedAt } });
      store.saveItem = vi.fn();
      mocks.sky.mockImplementation(async path => {
        if (path.endsWith("/gifts/17")) return gift;
        if (path.endsWith("/17/installments")) return { installments: [{ id: "5", date: "2026-12-10", amount: { value: 100 }, balance: 50 }] };
        if (path.endsWith("/17/pledgepayments")) return { pledge_id: "17", pledge_payments: [{ installment_id: "5", payment_gift_id: "21", amount_applied: { value: 50 } }] };
        if (path.endsWith("/gifts/21")) return { id: "21", date: "2026-12-10", type: "PledgePayment" };
        if (path.endsWith("/constituents/10")) return { id: "10", name: "Fictional Avery" };
        throw new Error("Unexpected provider request");
      });
    });
    it("publishes only the selected verified row without restarting discovery or touching the full job", async () => {
      const response = await POST(post(ref));
      expect(response.status).toBe(200);
      expect(mocks.acquire).toHaveBeenCalledWith("1:https://app.example", 1);
      expect(store.itemForRefresh).toHaveBeenCalledWith("job", "17");
      expect(mocks.sky).toHaveBeenCalledTimes(5);
      for (const [, options] of mocks.sky.mock.calls)
        expect(options).toMatchObject({ method: "GET", userId: 1, authUserId: 1, maxRetries: 0 });
      expect(store.saveItem).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        status: "success", pledgeId: "17", runId: "job", draft: {},
        payload: expect.objectContaining({ balanceCents: 5000, payments: [{ date: "2026-12-10", amountCents: 5000, giftId: "21", installmentId: "5" }] }),
      }));
      expect(store.saveJob).not.toHaveBeenCalled(); expect(mocks.batch).not.toHaveBeenCalled();
      expect(store.release).toHaveBeenCalledOnce();
    });
    it("clears a fully settled pledge, including the last previously failed item", async () => {
      store.job.status = "completed_with_errors";
      store.counts = vi.fn().mockResolvedValue({ failed: 0 });
      store.itemForRefresh.mockResolvedValueOnce({ ...await store.itemForRefresh(), status: "failed" });
      mocks.sky.mockResolvedValueOnce({ ...gift, balance: { value: 0 } });
      expect((await POST(post(ref))).status).toBe(200);
      expect(store.saveItem).toHaveBeenCalledWith(expect.objectContaining({ pledgeId: "17", status: "success", payload: null }));
      expect(store.saveJob).toHaveBeenCalledWith({ ...store.job, status: "completed" });
      expect(mocks.sky).toHaveBeenCalledOnce();
    });
    it("rejects unlisted IDs, invalid input, old versions and concurrent jobs without NXT", async () => {
      expect((await POST(post({ ...ref, pledgeId: "1/2" }))).status).toBe(400);
      expect((await POST(post(ref, ""))).status).toBe(403);
      expect((await POST(post({ ...ref, jobId: "old" }))).status).toBe(409);
      expect((await POST(post({ ...ref, refreshedAt: "2026-11-01" }))).status).toBe(409);
      store.itemForRefresh.mockResolvedValueOnce(null);
      expect((await POST(post({ ...ref, pledgeId: "98" }))).status).toBe(409);
      for (const change of [{ status: "paused" }, { discoveryComplete: false }, { source: "legacy" }]) {
        const previous = store.job; store.job = { ...previous, ...change };
        expect((await POST(post(ref))).status).toBe(409); store.job = previous;
      }
      expect(mocks.sky).not.toHaveBeenCalled(); expect(store.saveItem).not.toHaveBeenCalled();
    });
    it("preserves the last good row on a changed donor, invalid schedule or NXT timeout", async () => {
      mocks.sky.mockResolvedValueOnce({ ...gift, constituent_id: "999", balance: { value: 0 } });
      expect((await POST(post(ref))).status).toBe(503);
      mocks.sky.mockResolvedValueOnce(gift).mockResolvedValueOnce({ installments: [] });
      expect((await POST(post(ref))).status).toBe(503);
      mocks.sky.mockResolvedValueOnce(gift).mockRejectedValueOnce(new Error("private donor data"));
      const failed = await POST(post(ref));
      expect(failed.status).toBe(503); expect(await failed.text()).not.toContain("private");
      expect(store.saveItem).not.toHaveBeenCalled(); expect(store.release).toHaveBeenCalledTimes(3);
    });
  });
  it("requires authentication and restricts both reads and refreshes", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await GET(get())).status).toBe(401);
    expect((await POST(post())).status).toBe(401);
    expect(mocks.schema).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValue({ user: { email: "mgo@example.com" } });
    for (const sessionUser of [{ ...reviewer, role: "mgo" }, { ...reviewer, active: false }]) {
      mocks.workspace.mockResolvedValue({ sessionUser, workspaceUser: reviewer });
      expect((await GET(get())).status).toBe(403);
      expect((await POST(post())).status).toBe(403);
    }
    expect(mocks.readCache).not.toHaveBeenCalled();
    expect(mocks.sky).not.toHaveBeenCalled();
  });
  it("reads only the signed-in reviewer's cache without a SKY call, even in an acting workspace", async () => {
    const response = await GET(get());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.readCache).toHaveBeenCalledWith("1:https://app.example");
    expect(mocks.sky).not.toHaveBeenCalled();
    expect(mocks.acquire).not.toHaveBeenCalled();
  });
  it("allows admins, starts a bounded batch using the session user's connection, and always releases the lease", async () => {
    mocks.workspace.mockResolvedValue({ sessionUser: { ...reviewer, role: "admin" }, workspaceUser: { id: 99 } });
    expect((await POST(post())).status).toBe(200);
    expect(store.saveJob).toHaveBeenCalledWith(expect.objectContaining({ status: "discovering" }));
    const options = mocks.batch.mock.calls[0][0];
    await options.read("https://api.sky.blackbaud.com/gift/v1/gifts/1");
    expect(mocks.sky).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ userId: 1, authUserId: 1, timeoutMs: 12000, maxRetries: 1 }));
    expect(store.release).toHaveBeenCalledOnce();
  });
  it("rejects concurrent batches, stale job commands, unsafe origins, and invalid actions", async () => {
    expect((await POST(post({ action: "start" }, "https://evil.example"))).status).toBe(403);
    expect((await POST(post({ action: "delete" }))).status).toBe(400);
    mocks.acquire.mockResolvedValueOnce(null);
    expect((await POST(post())).status).toBe(409);
    store.job = { id: "current", status: "running", source: "saved_query", queryId: "12033" };
    expect((await POST(post())).status).toBe(409);
    expect((await POST(post({ action: "resume", jobId: "old" }))).status).toBe(409);
    expect(mocks.batch).not.toHaveBeenCalled();
  });
  it("cancels without SKY calls and retries only failed items without replacing saved results", async () => {
    store.job = { id: "current", status: "running", discoveryComplete: true, source: "saved_query", queryId: "12033" };
    expect((await POST(post({ action: "cancel", jobId: "current" }))).status).toBe(200);
    expect(store.saveJob).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }));
    expect(mocks.batch).not.toHaveBeenCalled();
    expect((await POST(post({ action: "retry_failed", jobId: "current" }))).status).toBe(200);
    expect(store.retryFailed).toHaveBeenCalledWith("current");
  });
  it("sanitizes failures while releasing the lock for a later resume", async () => {
    mocks.batch.mockRejectedValueOnce(new Error("private database donor payload token"));
    const response = await POST(post());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private database");
    expect(store.release).toHaveBeenCalledOnce();
  });
  it("requires an explicit switch from legacy discovery, retaining cache rather than resuming the broad scan", async () => {
    store.job = { id: "old", status: "running", discoveryComplete: true };
    expect((await POST(post({ action: "resume", jobId: "old" }))).status).toBe(409);
    expect((await POST(post({ action: "retry_failed", jobId: "old" }))).status).toBe(409);
    expect(mocks.batch).not.toHaveBeenCalled();
    expect(store.retryFailed).not.toHaveBeenCalled();
    expect((await POST(post({ action: "start", jobId: "old" }))).status).toBe(200);
    expect(store.saveJob).toHaveBeenCalledWith(expect.objectContaining({ source: "saved_query", queryId: "12033", discoveryComplete: false }));
    expect(mocks.sky).not.toHaveBeenCalled();
  });
});
