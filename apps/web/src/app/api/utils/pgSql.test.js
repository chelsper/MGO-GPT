import { describe, expect, it, vi } from "vitest";
import { createPgSql } from "./pgSql";

function fakePool({ failOn } = {}) {
  const calls = [];
  const run = async (text, values) => {
    calls.push({ text: text.trim(), values });
    if (failOn && text.includes(failOn)) throw new Error("boom");
    return { rows: [{ text: text.trim() }] };
  };
  const client = { query: vi.fn(run), release: vi.fn() };
  class Pool {
    constructor(options) { this.options = options; }
    on() {}
    query = vi.fn(run);
    connect = vi.fn(async () => client);
  }
  return { Pool, calls, client };
}

describe("pgSql", () => {
  it("turns template values into numbered parameters and returns rows", async () => {
    const { Pool, calls } = fakePool();
    const sql = createPgSql("postgres://example", { Pool });
    const rows = await sql`SELECT * FROM t WHERE a = ${1} AND b = ${"x"}`;
    expect(calls).toEqual([{ text: "SELECT * FROM t WHERE a = $1 AND b = $2", values: [1, "x"] }]);
    expect(rows).toEqual([{ text: "SELECT * FROM t WHERE a = $1 AND b = $2" }]);
  });

  it("accepts query text with a parameter array", async () => {
    const { Pool, calls } = fakePool();
    const sql = createPgSql("postgres://example", { Pool });
    await sql("SELECT $1::int", [7]);
    await sql("SELECT 1");
    expect(calls).toEqual([{ text: "SELECT $1::int", values: [7] }, { text: "SELECT 1", values: [] }]);
  });

  it("does not run a query until it is awaited, and runs it once", async () => {
    const { Pool, calls } = fakePool();
    const sql = createPgSql("postgres://example", { Pool });
    const query = sql`SELECT 1`;
    expect(calls).toHaveLength(0);
    await query;
    await query;
    expect(calls).toHaveLength(1);
  });

  it("runs a transaction on one connection, in order, with the requested mode", async () => {
    const { Pool, calls, client } = fakePool();
    const sql = createPgSql("postgres://example", { Pool });
    const results = await sql.transaction(
      [sql`SELECT ${1}`, sql`SELECT ${2}`],
      { isolationLevel: "RepeatableRead", readOnly: true },
    );
    expect(calls.map((call) => call.text)).toEqual([
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", "SELECT $1", "SELECT $1", "COMMIT",
    ]);
    expect(results).toEqual([[{ text: "SELECT $1" }], [{ text: "SELECT $1" }]]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("rolls back and releases the connection when a statement fails", async () => {
    const { Pool, calls, client } = fakePool({ failOn: "broken" });
    const sql = createPgSql("postgres://example", { Pool });
    await expect(sql.transaction([sql`SELECT 1`, sql`SELECT broken`, sql`SELECT 3`])).rejects.toThrow("boom");
    expect(calls.map((call) => call.text)).toEqual(["BEGIN", "SELECT 1", "SELECT broken", "ROLLBACK"]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("rejects unknown isolation levels and non-query entries", async () => {
    const { Pool } = fakePool();
    const sql = createPgSql("postgres://example", { Pool });
    await expect(sql.transaction([sql`SELECT 1`], { isolationLevel: "Chaos" })).rejects.toThrow("Unsupported isolation level");
    await expect(sql.transaction(["SELECT 1"])).rejects.toThrow("un-awaited sql queries");
  });
});
