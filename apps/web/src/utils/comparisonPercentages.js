import { revenueError } from "./fyRevenueGoals";

export const DEFAULT_COMPARISON_PERCENTAGES = Object.freeze({
  tax: Object.freeze({ conservativeBps: 8000, highEndBps: 10000 }),
  cash: Object.freeze({ conservativeBps: 8000, highEndBps: 10000 }),
});
export const COMPARISON_PERCENTAGE_FIELDS = [
  ["taxConservativePercent", "tax", "conservativeBps", "Gift tax: Conservative (%)"],
  ["taxHighEndPercent", "tax", "highEndBps", "Gift tax: High-end (%)"],
  ["cashConservativePercent", "cash", "conservativeBps", "Budget-relieving cash: Conservative (%)"],
  ["cashHighEndPercent", "cash", "highEndBps", "Budget-relieving cash: High-end (%)"],
];
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
export function validateComparisonPercentages(rates) {
  if (!object(rates) || Object.keys(rates).some(key => !["tax", "cash"].includes(key)) ||
      ["tax", "cash"].some(kind => !object(rates[kind]) || Object.keys(rates[kind]).some(key => !["conservativeBps", "highEndBps"].includes(key)) ||
        !Number.isSafeInteger(rates[kind].conservativeBps) || rates[kind].conservativeBps < 0 || rates[kind].conservativeBps > 10000 ||
        !Number.isSafeInteger(rates[kind].highEndBps) || rates[kind].highEndBps < 10000 || rates[kind].highEndBps > 100000))
    throw revenueError("Use 0-100% for Conservative and 100-1,000% for High-end, with up to two decimal places.");
  return rates;
}
export const comparisonPercentages = config => validateComparisonPercentages(
  config?.comparisonPercentages === undefined ? DEFAULT_COMPARISON_PERCENTAGES : config.comparisonPercentages?.rates);
export const percentageLabel = bps => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(bps / 100)}%`;
export function comparisonPercentageDraft(config) {
  const rates = comparisonPercentages(config);
  return Object.fromEntries(COMPARISON_PERCENTAGE_FIELDS.map(([field, kind, key]) => [field, String(rates[kind][key] / 100)]));
}
export function parseComparisonPercentages(input) {
  const rates = { tax: {}, cash: {} };
  for (const [field, kind, key] of COMPARISON_PERCENTAGE_FIELDS) {
    const value = input?.[field];
    if (typeof value !== "string" || !/^\d{1,4}(\.\d{1,2})?$/.test(value.trim()))
      throw revenueError("Enter all four percentages using numbers with up to two decimal places.");
    const [whole, fraction = ""] = value.trim().split(".");
    rates[kind][key] = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
  }
  return validateComparisonPercentages(rates);
}

// Apply a percentage to the net historical estimate, not to received funding or
// the overall goal. Round once in cents and retain the sign of refund balances.
export function scaleComparisonCents(value, bps) {
  if (!Number.isSafeInteger(value) || !Number.isSafeInteger(bps) || bps < 0 || bps > 100000) return null;
  const amount = BigInt(value), absolute = amount < 0n ? -amount : amount;
  const rounded = (absolute * BigInt(bps) + 5000n) / 10000n;
  const result = Number(amount < 0n ? -rounded : rounded);
  return Number.isSafeInteger(result) ? result : null;
}
export function comparisonForScenario(comparison, config, scenario) {
  if (comparison === undefined || scenario === "expected") return comparison;
  const rates = comparisonPercentages(config), key = scenario === "conservative" ? "conservativeBps" : "highEndBps";
  return { ...comparison,
    tax: { ...comparison?.tax, cents: scaleComparisonCents(comparison?.tax?.cents, rates.tax[key]) },
    cash: { ...comparison?.cash, cents: scaleComparisonCents(comparison?.cash?.cents, rates.cash[key]),
      impactCents: scaleComparisonCents(comparison?.cash?.impactCents, rates.cash[key]) } };
}
export function comparisonPercentageExplanation(config) {
  const rates = comparisonPercentages(config);
  return `Historical gift tax: Conservative ${percentageLabel(rates.tax.conservativeBps)}, High-end ${percentageLabel(rates.tax.highEndBps)}. Historical budget-relieving cash: Conservative ${percentageLabel(rates.cash.conservativeBps)}, High-end ${percentageLabel(rates.cash.highEndBps)}. Each percentage is applied to its Expected estimate after reviewed overlaps, before allocation between goals. Expected stays at 100%.`;
}
