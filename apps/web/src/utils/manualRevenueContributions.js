export const RECEIPT_STATUS_LABELS = Object.freeze({
  received: "Received",
  expected: "Expected",
  unclassified: "Needs review",
});

export const MANUAL_FUNDING_SOURCES = Object.freeze({
  prior_year: "Prior-Year Funds Available",
  other_current_year: "Other Current-Year Revenue",
});
export function contributionFundingSource(item) {
  return item?.fundingSource ?? "prior_year";
}
export function manualFundingSourceTotals(entries = [], scenario = "expected") {
  if (entries.some(item => !Object.hasOwn(MANUAL_FUNDING_SOURCES, contributionFundingSource(item))))
    return { prior_year: null, other_current_year: null };
  return Object.fromEntries(Object.keys(MANUAL_FUNDING_SOURCES).map(key => [key,
    manualScenarioTotal(entries.filter(item => contributionFundingSource(item) === key), scenario)]));
}

// Older entries were labeled received without an explicit receipt-status choice.
export function contributionReceiptStatus(item) {
  return item?.status === "received" || item?.status === "expected" ? item.status : "unclassified";
}

export function manualContributionTotals(entries = []) {
  const amounts = { received: 0n, expected: 0n, unclassified: 0n };
  let unclassifiedCount = 0;
  const invalid = { totalCents: null, receivedCents: null, expectedCents: null, unclassifiedCents: null, unclassifiedCount: 0, overflow: true };
  for (const item of entries) {
    if (item.archived) continue;
    if (!Number.isSafeInteger(item.cents) || item.cents < 0) return invalid;
    const status = contributionReceiptStatus(item);
    amounts[status] += BigInt(item.cents);
    if (status === "unclassified") unclassifiedCount++;
  }
  const total = amounts.received + amounts.expected + amounts.unclassified;
  if (!Number.isSafeInteger(Number(total))) return invalid;
  return { totalCents: Number(total), receivedCents: Number(amounts.received), expectedCents: Number(amounts.expected),
    unclassifiedCents: Number(amounts.unclassified), unclassifiedCount, overflow: false };
}

export function manualScenarioTotal(entries = [], scenario = "expected") {
  let total = 0n;
  for (const item of entries) {
    if (item.archived) continue;
    const amount = scenario === "conservative" ? item.conservativeCents ?? item.cents : scenario === "highEnd" ? item.highEndCents ?? item.cents : item.cents;
    if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(item.cents) ||
        (scenario === "conservative" && amount > item.cents) || (scenario === "highEnd" && amount < item.cents)) return null;
    total += BigInt(amount);
  }
  return Number.isSafeInteger(Number(total)) ? Number(total) : null;
}
