// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("./ensureAppSchema", () => ({ default: vi.fn() }));
vi.mock("./getOrCreateUser", () => ({ default: vi.fn() }));
vi.mock("./listConfigurations", () => ({ getListRecord: vi.fn(), serializeList: vi.fn(), listError: (message, status) => Object.assign(new Error(message), { status }) }));
import { auth } from "@/auth";
import ensureAppSchema from "./ensureAppSchema";
import getOrCreateUser from "./getOrCreateUser";
import { getListRecord } from "./listConfigurations";
import { listContext } from "./constituentListContext";
import { poolWorkspace } from "./poolCallAssignments";
beforeEach(() => vi.clearAllMocks());
it.each(["GET", "POST", "PUT", "DELETE"])("rejects practice before authentication, DB, or any provider work (%s)", async method => {
  await expect(listContext(new Request("https://fictional.invalid/api/project-outreach/list-practice-outreach", { method }), "list-practice-outreach")).rejects.toMatchObject({ status: 403 });
  for (const fn of [auth, ensureAppSchema, getOrCreateUser, getListRecord]) expect(fn).not.toHaveBeenCalled();
});
it("rejects a practice-marked request even if it names a real list", async () => {
  await expect(listContext(new Request("https://fictional.invalid/api/project-outreach/list-real", { headers: { "x-ju-outreach-practice": "1" } }), "list-real")).rejects.toMatchObject({ status: 403 });
  expect(auth).not.toHaveBeenCalled(); expect(getListRecord).not.toHaveBeenCalled();
});
it("does not bypass authentication for ordinary lists", async () => {
  auth.mockResolvedValue(null);
  await expect(listContext(new Request("https://fictional.invalid/api/project-outreach/list-real"), "list-real")).rejects.toMatchObject({ status: 401 });
  expect(auth).toHaveBeenCalledOnce(); expect(ensureAppSchema).not.toHaveBeenCalled();
});
it("rejects practice reads and writes to pool calls before authentication", async () => {
  const request = new Request("https://fictional.invalid/api/reports/lists/prospect-pool/outreach", { headers: { "x-ju-outreach-practice": "1" } });
  for (const write of [false,true]) await expect(poolWorkspace(request,write)).rejects.toMatchObject({status:403});
  expect(auth).not.toHaveBeenCalled();
});
