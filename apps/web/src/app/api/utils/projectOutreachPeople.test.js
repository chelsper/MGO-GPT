import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), get: vi.fn() }));
vi.mock("./blackbaud", () => ({
  blackbaudApiFetch: mocks.fetch,
  getBlackbaudConstituentById: mocks.get,
}));
import {
  searchOutreachPeople,
  checkOutreachPerson,
} from "./projectOutreachPeople";
const context = { user: { id: 7, role: "admin" }, origin: "https://app.test" };
beforeEach(() => {
  vi.resetAllMocks();
});
describe("manager-only outreach lookup", () => {
  it("does one bounded search and never substitutes a lookup ID for a system ID", async () => {
    mocks.fetch.mockResolvedValue({
      value: [
        { id: "123", name: "Fictional Avery", lookup_id: "0099" },
        { id: "123", name: "Fictional Avery" },
        { lookup_id: "456", name: "Not verified" },
      ],
    });
    expect((await searchOutreachPeople(context, "Avery")).people).toEqual([
      { constituentId: "123", name: "Fictional Avery", lookupId: "" },
    ]);
    expect(mocks.fetch).toHaveBeenCalledWith(
      "/constituent/v1/constituents/search",
      expect.objectContaining({
        method: "GET",
        authUserId: 7,
        searchParams: { search_text: "Avery", limit: 20 },
        maxRetries: 0,
      }),
    );
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
  it("verifies exact identity and fingerprints only minimal saved contact details", async () => {
    mocks.get.mockResolvedValue({
      name: "Fictional Avery",
      lookupId: "0099",
      raw: {
        id: "123",
        phone: { number: "555-0100", do_not_call: true },
        email: { address: "avery@example.test" },
        sensitive: "not saved",
      },
    });
    const checked = await checkOutreachPerson(context, "123");
    expect(checked.person).toMatchObject({
      constituentId: "123",
      phones: [],
      emails: ["avery@example.test"],
      restrictions: ["Do not call"],
    });
    expect(JSON.stringify(checked)).not.toContain("sensitive");
    expect(checked.fingerprint).toHaveLength(64);
    mocks.get.mockResolvedValue({
      name: "Fictional Avery",
      raw: { id: "999", lookup_id: "123" },
    });
    await expect(checkOutreachPerson(context, "123")).rejects.toThrow(/verify/);
    mocks.get.mockResolvedValue({
      name: "Fictional Avery",
      raw: { constituent_id: "123" },
    });
    await expect(checkOutreachPerson(context, "123")).rejects.toThrow(/verify/);
  });
  it("refuses callers and malformed input before making requests", async () => {
    await expect(
      searchOutreachPeople(
        { ...context, user: { id: 8, role: "mgo" } },
        "Avery",
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      checkOutreachPerson({ ...context, user: { id: 8, role: "mgo" } }, "123"),
    ).rejects.toMatchObject({ status: 403 });
    for (const query of [" ", {}, "a".repeat(101)])
      await expect(searchOutreachPeople(context, query)).rejects.toThrow();
    for (const id of ["../123", 123, "0", "", "9".repeat(20)])
      await expect(checkOutreachPerson(context, id)).rejects.toThrow();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("does not turn malformed provider results into an empty success", async () => {
    mocks.fetch.mockResolvedValue({});
    await expect(searchOutreachPeople(context, "Avery")).rejects.toMatchObject({
      status: 502,
    });
  });
});
