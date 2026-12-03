import { afterEach, expect, it, vi } from "vitest";
import { createOutreachPractice, PRACTICE_ENDPOINT as endpoint, PRACTICE_LIST_KEY } from "./outreachPractice";
import { requestProjectOutreach } from "./projectOutreachRequest";
import { result } from "../../test/fixtures/projectOutreach";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState({}, "", "/"); });
const post = (session, body) => session.request(endpoint, { method: "POST", body: JSON.stringify({ revision: "practice-v1", ...body }) });
const scope = state => ({ taskId: state.tasks[0].id, version: state.tasks[0].version, settingsVersion: state.settingsVersion, snapshotAt: state.snapshotAt });
it("uses isolated memory, immutable reads and no fetch or browser storage", async () => {
  const fetch = vi.fn(() => { throw new Error("Network forbidden"); }); vi.stubGlobal("fetch", fetch);
  const storage = vi.spyOn(Storage.prototype, "setItem");
  const first = createOutreachPractice("2026-12-03"), second = createOutreachPractice("2026-12-03");
  const saved = await first.request(endpoint);
  await post(first, { ...scope(saved), operation: "record", result: { ...result, taskId: saved.tasks[0].id, actionDate: saved.today } });
  await expect(post(first, { operation: "submit", eventId: result.eventId, confirm: false })).rejects.toThrow(/Confirm/);
  await post(first, { operation: "submit", eventId: result.eventId, confirm: true });
  const state = await first.request(endpoint);
  expect(state.tasks[0].events[0].state).toBe("confirmed");
  state.tasks[0].name = "Changed copy";
  expect((await first.request(endpoint)).tasks[0].name).toBe("Practice Avery");
  expect((await second.request(endpoint)).tasks[0].events).toEqual([]);
  expect(fetch).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled();
});
it("validates reasons, revisions, stale versions and duplicate submissions", async () => {
  const session = createOutreachPractice("2026-12-03"), state = await session.request(endpoint);
  await expect(post(session, { ...scope(state), operation: "closeWithoutAction", reason: "" })).rejects.toThrow();
  await expect(post(session, { ...scope(state), operation: "closeWithoutAction", reason: "Handled", revision: "old" })).rejects.toThrow();
  await post(session, { ...scope(state), operation: "record", result: { ...result, taskId: state.tasks[0].id, actionDate: state.today } });
  await expect(post(session, { ...scope(state), operation: "closeWithoutAction", reason: "Handled" })).rejects.toThrow(/changed/);
  const updated = await session.request(endpoint);
  await expect(post(session, { ...scope(updated), operation: "record", result: { ...result, version: 2, taskId: state.tasks[0].id, actionDate: state.today } })).rejects.toThrow(/already saved/);
});
it("closes and reopens without generating any action", async () => {
  const session = createOutreachPractice("2026-12-03"), state = await session.request(endpoint);
  await post(session, { ...scope(state), operation: "closeWithoutAction", reason: "Already handled" });
  const closed = await session.request(endpoint);
  expect(closed.tasks[0].events).toEqual([]); expect(closed.tasks[0].stage).toBe("complete");
  await post(session, { ...scope(closed), operation: "reopen" });
  expect((await session.request(endpoint)).tasks[0].noActionNeeded).toBeNull();
});
it.each(["/api/project-outreach/real", "https://api.sky.blackbaud.com/action", "practice:outreach-other"])("never falls back to a live transport: %s", async url => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  await expect(createOutreachPractice().request(url)).rejects.toThrow(/cannot access/);
  expect(fetch).not.toHaveBeenCalled();
});
it.each([endpoint, `/api/project-outreach/${PRACTICE_LIST_KEY}`])("the real client rejects a practice target: %s", async url => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  await expect(requestProjectOutreach(url)).rejects.toThrow(/Practice cannot/);
  expect(fetch).not.toHaveBeenCalled();
});
it("the real client blocks all outreach requests while on the practice route", async () => {
  window.history.replaceState({}, "", "/tasks/practice");
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  await expect(requestProjectOutreach("/api/project-outreach/list-real", { method: "POST" })).rejects.toThrow(/Practice cannot/);
  expect(fetch).not.toHaveBeenCalled();
});
