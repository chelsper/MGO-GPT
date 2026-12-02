export const SAVINGS_CATEGORIES = Object.freeze({ operating: "Operating savings", salary: "Salary savings" });
export const SAVINGS_STATUSES = Object.freeze({ realized: "Realized", expected: "Expected" });

export function manualSavingsTotals(entries = []) {
  const amounts = { operating: { realized: 0n, expected: 0n }, salary: { realized: 0n, expected: 0n } };
  for (const item of entries) {
    if (item.archived) continue;
    if (!Object.hasOwn(SAVINGS_CATEGORIES, item.category) || !Object.hasOwn(SAVINGS_STATUSES, item.status) ||
        !Number.isSafeInteger(item.cents) || item.cents <= 0) throw new Error("Invalid saved savings entry.");
    amounts[item.category][item.status] += BigInt(item.cents);
  }
  const result = {};
  let all = 0n;
  for (const [category, values] of Object.entries(amounts)) {
    const total = values.realized + values.expected;
    all += total;
    if (!Number.isSafeInteger(Number(all))) throw new Error("Savings exceed the supported reporting range.");
    result[category] = { realizedCents: Number(values.realized), expectedCents: Number(values.expected), totalCents: Number(total) };
  }
  return result;
}

export function goalSavings(config, savings) {
  if (savings === undefined) return { available: true, ...manualSavingsTotals() };
  if (!savings || savings.period?.startsOn !== config.startsOn || savings.period?.endsOn !== config.endsOn || !Array.isArray(savings.entries))
    return { available: false };
  try { return { available: true, ...manualSavingsTotals(savings.entries) }; }
  catch { return { available: false }; }
}
