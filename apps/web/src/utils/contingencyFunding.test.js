import { expect, it } from "vitest";
import { contingencyDraftValues, contingencyFundingTotals, contingencyFundingComparison } from "./contingencyFunding";
import { contingencyEntry as item, contingencyFixture } from "../../test/fixtures/contingency.mjs";
const input = { label: " Reserve ", goal: "salary", amount: "12.01", conservativeAmount: "0", highEndAmount: "13.50", conditions: " Approval needed " };
it("parses exact cents, trims descriptions and defaults optional scenarios", () => {
  expect(contingencyDraftValues(input)).toEqual({ label: "Reserve", goal: "salary", cents: 1201, conservativeCents: 0, highEndCents: 1350, conditions: "Approval needed" });
  const totals = contingencyFundingTotals([{ ...item, conservativeCents: null, highEndCents: null }, { ...item, key: "salary", goal: "salary" }, { ...item, key: "archived", archived: true }]);
  expect(totals).toEqual({ unrestricted: { conservative: 100000, expected: 100000, highEnd: 100000 }, salary: { conservative: 50000, expected: 100000, highEnd: 150000 } });
});
it.each([{ amount: "0" }, { amount: "-1" }, { amount: "1e3" }, { amount: "2.001" }, { amount: 12 }, { amount: "Infinity" },
  { conservativeAmount: "13" }, { highEndAmount: "11" }, { conservativeAmount: "-1" }, { highEndAmount: {} },
  { label: "" }, { label: "a".repeat(151) }, { goal: "__proto__" }, { goal: "" }, { conditions: "" }, { conditions: "x".repeat(501) }])("rejects invalid draft %j", patch => {
  expect(() => contingencyDraftValues({ ...input, ...patch })).toThrow();
});
it("rejects invalid saved data, duplicate references and total overflow", () => {
  for (const entries of [null, [item, item], [{ ...item, cents: null }], [{ ...item, goal: "other" }], [{ ...item, archived: null }],
    [{ ...item, conservativeCents: item.cents + 1 }], [{ ...item, cents: Number.MAX_SAFE_INTEGER, conservativeCents: null, highEndCents: null }, { ...item, key: "second", goal: "salary" }]])
    expect(() => contingencyFundingTotals(entries)).toThrow();
});
const groups = () => ["unrestricted", "salary"].map(key => ({ key, targetCents: 200000, scenarios: Object.fromEntries(["conservative", "expected", "highEnd"].map(scenario => [scenario, { total: 120000 }])) }));
it("only adds contingency in the alternative, preserves the input, and moves only excess Campaign contingency to P&L", () => {
  const base = groups(), ledger = contingencyFixture([{ ...item, goal: "salary" }]); const before = structuredClone({ base, ledger });
  const result = contingencyFundingComparison(base, ledger, "2026-07-01");
  expect(result[0].scenarios.expected).toMatchObject({ mainCents: 120000, contingencyCents: 20000, combinedCents: 140000, remainingCents: 60000 });
  expect(result[1].scenarios.expected).toMatchObject({ mainCents: 120000, contingencyCents: 80000, combinedCents: 200000, remainingCents: 0, aboveCents: 0 });
  expect({ base, ledger }).toEqual(before);
});
it.each([null, undefined, { ...contingencyFixture(), period: { startsOn: "2025-07-01" } }, { ...contingencyFixture(), activeFiscalYear: false },
  { ...contingencyFixture(), entries: [{ ...item, cents: null }] }])("holds unavailable or wrong-year contingency without suppressing the main plan", ledger => {
  const result = contingencyFundingComparison(groups(), ledger, "2026-07-01");
  expect(result[0].scenarios.expected).toMatchObject({ mainCents: 120000, contingencyCents: null, combinedCents: null, remainingCents: null });
});
it("does not turn unknown base amounts or overflows into a partial or rounded total", () => {
  const base = groups(); base[0].scenarios.expected.total = null; base[0].scenarios.highEnd.total = Number.MAX_SAFE_INTEGER;
  const result = contingencyFundingComparison(base, contingencyFixture(), "2026-07-01")[0];
  expect(result.scenarios.expected.combinedCents).toBeNull(); expect(result.scenarios.highEnd.combinedCents).toBeNull();
});
