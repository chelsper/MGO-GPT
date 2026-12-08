import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ read: vi.fn(), actor: vi.fn(), pause: vi.fn(), refresh: vi.fn(), access: vi.fn() }));
vi.mock("@/app/api/utils/pipelineNxtSourceStore", () => ({ readPipelineNxtSource: mocks.read,
  pipelineRefreshActor: mocks.actor, pausePipelineNxtSource: mocks.pause, PIPELINE_BACKGROUND_TURNS: 24 }));
vi.mock("@/app/api/utils/pipelineNxtSource", () => ({ refreshPipelineNxtSource: mocks.refresh }));
vi.mock("@/app/api/utils/reportAccess", () => ({ getReportAccessForUser: mocks.access }));
import { GET } from "./route";
const request = (secret = "fixture-secret") => new Request("https://app.test/api/internal/pipeline-refresh", { headers: { authorization: `Bearer ${secret}` } });
const owner = { id: 7, active: true, role: "admin", email: "fictional@example.test" };
const state = () => ({ actor_id: 7, background_enabled: true, background_turns: 0,
  run: { status: "running", startedAt: new Date().toISOString() } });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("CRON_SECRET", "fixture-secret"); vi.stubEnv("REPORT_REFRESH_CRON_SECRET", "");
  mocks.read.mockResolvedValue(state()); mocks.actor.mockResolvedValue(owner); mocks.access.mockResolvedValue({ canView: true });
  mocks.refresh.mockResolvedValue({ status: "running", accepted: true, fetched: 20, backgroundEnabled: true, rows: [{ donor: "private" }] });
});
afterEach(() => vi.unstubAllEnvs());
describe("requested pipeline refresh background continuation", () => {
  it("requires the cron secret before reading saved data", async () => {
    expect((await GET(request("wrong"))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", ""); expect((await GET(request(""))).status).toBe(401);
    expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each([
    { background_enabled: false }, { run: null }, { background_turns: 24 },
    { run: { status: "complete" } }, { run: { status: "running", restartRequired: true } },
    { run: { status: "paused", connectionRequired: true } }, { run: { status: "running", startedAt: "invalid" } },
    { run: { status: "running", startedAt: "2000-01-01" } }, { lease_until: "2099-01-01" },
  ])("does not create new work or resume paused, expired, or capped work", async patch => {
    mocks.read.mockResolvedValue({ ...state(), ...patch });
    expect(await (await GET(request())).json()).toEqual({ status: "skipped" });
    expect(mocks.actor).not.toHaveBeenCalled(); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each([{ retryAt: "2099-01-01" }, { query: { nextPollAt: "2099-01-01" } }])("honors saved provider/query waits", async patch => {
    const saved = state(); mocks.read.mockResolvedValue({ ...saved, run: { ...saved.run, ...patch } });
    expect(await (await GET(request())).json()).toEqual({ status: "skipped" }); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it.each([null, { ...owner, active: false }, { ...owner, role: "mgo" }])("stops rather than borrowing another account", async actor => {
    mocks.actor.mockResolvedValue(actor);
    expect(await (await GET(request())).json()).toMatchObject({ status: "paused" });
    expect(mocks.pause).toHaveBeenCalledWith(7); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("rechecks report access and disables continuation after access removal", async () => {
    mocks.access.mockResolvedValue({ canView: false });
    expect(await (await GET(request())).json()).toMatchObject({ status: "paused" });
    expect(mocks.pause).toHaveBeenCalledWith(7); expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("runs one bounded turn using only the initiating user and returns no donor data", async () => {
    const response = await GET(request());
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "running", accepted: true, fetched: 20, backgroundEnabled: true });
    expect(mocks.actor).toHaveBeenCalledWith(7);
    expect(mocks.refresh).toHaveBeenCalledExactlyOnceWith({ actor: owner, origin: "https://app.test", action: "background" });
  });
  it("sanitizes failures and leaves saved reports intact", async () => {
    mocks.refresh.mockRejectedValue(new Error("private credential"));
    const response = await GET(request()); expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("credential"); expect(mocks.pause).not.toHaveBeenCalled();
  });
});
