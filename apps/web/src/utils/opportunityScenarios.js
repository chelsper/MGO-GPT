export function validOpportunityScenarios(entry) {
  const { cents, conservativeCents, highEndCents } = entry;
  if (![conservativeCents, highEndCents].every(value => value == null || (Number.isSafeInteger(value) && value >= 0))) return false;
  if (conservativeCents == null && highEndCents == null) return true;
  return Number.isSafeInteger(cents) && cents >= 0 &&
    (conservativeCents == null || conservativeCents <= cents) && (highEndCents == null || highEndCents >= cents);
}

export function opportunityScenarioDraftError(draft) {
  const amounts = {};
  for (const [input, saved] of [["amount", "cents"], ["conservativeAmount", "conservativeCents"], ["highEndAmount", "highEndCents"]]) {
    const value = draft[input];
    if (value === "" || value === undefined) { amounts[saved] = null; continue; }
    if (typeof value !== "string" || !/^\d{1,13}(\.\d{1,2})?$/.test(value)) return "Enter non-negative dollar amounts with up to two decimal places.";
    const [whole, fraction = ""] = value.split(".");
    amounts[saved] = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
  }
  if (!validOpportunityScenarios(amounts)) return "Enter an expected installment first. Conservative must be no more than expected; high-end must be at least expected.";
  return draft.include && !(amounts.cents > 0) ? "Enter a positive expected installment before including it in the projection." : "";
}

// Scenarios replace the opportunity component, never add another source of cash.
export function opportunityProjectionScenarios(projected, opportunities) {
  const unavailable = { conservativeTotalCents: null, highEndTotalCents: null };
  const base = projected.opportunityExpectedCents;
  if (!Number.isSafeInteger(projected.totalCents) || !Number.isSafeInteger(base) || base < 0) return unavailable;
  const low = opportunities?.conservativeTotalCents === undefined ? base : opportunities.conservativeTotalCents;
  const high = opportunities?.highEndTotalCents === undefined ? base : opportunities.highEndTotalCents;
  if (![low, high].every(value => Number.isSafeInteger(value) && value >= 0) || low > base || high < base) return unavailable;
  const conservative = BigInt(projected.totalCents) - BigInt(base) + BigInt(low);
  const highEnd = BigInt(projected.totalCents) - BigInt(base) + BigInt(high);
  if (![conservative, highEnd].every(value => Number.isSafeInteger(Number(value)))) return unavailable;
  return { conservativeTotalCents: Number(conservative), highEndTotalCents: Number(highEnd) };
}
