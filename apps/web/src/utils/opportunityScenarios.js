export function validOpportunityScenarios(entry) {
  const { cents, conservativeCents, highEndCents } = entry;
  if (![conservativeCents, highEndCents].every(value => value == null || (Number.isSafeInteger(value) && value >= 0))) return false;
  if (conservativeCents == null && highEndCents == null) return true;
  return Number.isSafeInteger(cents) && cents >= 0 &&
    (conservativeCents == null || conservativeCents <= cents) && (highEndCents == null || highEndCents >= cents);
}

const money = value => Number.isSafeInteger(value) && value >= 0;
export const opportunityCases = [
  { key: "expected", label: "Expected", amount: "amount", campaign: "campaignAmount", totalField: "cents", campaignField: "campaignCents" },
  { key: "conservative", label: "Conservative", amount: "conservativeAmount", campaign: "conservativeCampaignAmount", totalField: "conservativeCents", campaignField: "conservativeCampaignCents" },
  { key: "highEnd", label: "High-end", amount: "highEndAmount", campaign: "highEndCampaignAmount", totalField: "highEndCents", campaignField: "highEndCampaignCents" },
];

// Round each opportunity separately. A blank alternative follows Expected's
// percentage; an explicit zero assigns all of that alternative to P&L.
export function opportunitySplits(entry) {
  const basis = entry.cents, campaign = entry.campaignCents ?? 0;
  const splits = {};
  for (const { key, label, totalField, campaignField } of opportunityCases) {
    const total = entry[totalField] ?? basis;
    let part = entry[campaignField];
    if (total == null && part == null) continue;
    if (!money(total)) return { error: "Enter an annual installment amount before splitting it." };
    if (part == null) part = !basis ? 0 : Number((BigInt(total) * BigInt(campaign) + BigInt(basis) / 2n) / BigInt(basis));
    if (!money(part) || part > total) return { error: `${label} campaign funding cannot exceed the ${label.toLowerCase()} amount.` };
    splits[key] = { total, campaign: part, revenue: total - part };
  }
  return { splits };
}

export function opportunityDraftPreview(draft) {
  const amounts = {};
  for (const [input, saved] of opportunityCases.flatMap(s => [[s.amount, s.totalField], [s.campaign, s.campaignField]])) {
    const value = draft[input];
    if (value === "" || value === undefined) { amounts[saved] = null; continue; }
    if (typeof value !== "string" || !/^\d{1,13}(\.\d{1,2})?$/.test(value)) return { error: "Enter non-negative dollar amounts with up to two decimal places." };
    const [whole, fraction = ""] = value.split(".");
    amounts[saved] = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
  }
  if (!validOpportunityScenarios(amounts)) return { error: "Enter an expected installment first. Conservative must be no more than expected; high-end must be at least expected." };
  if (draft.include && !(amounts.cents > 0)) return { error: "Enter a positive expected installment before including it in the projection." };
  return opportunitySplits(amounts);
}

export function opportunityGoalAmounts(forecast, scenario = "expected") {
  const expected = scenario === "expected";
  const alternative = !expected && forecast[`${scenario}TotalCents`] !== undefined;
  const total = alternative ? forecast[`${scenario}TotalCents`] : forecast.totalCents;
  // Legacy forecasts have no splits. Never infer a missing scenario's split
  // from aggregate percentages: individual opportunities can differ.
  const hasSplits = ["campaignTotalCents", "conservativeCampaignTotalCents", "highEndCampaignTotalCents"]
    .some(field => forecast[field] !== undefined);
  const campaign = hasSplits ? forecast[alternative ? `${scenario}CampaignTotalCents` : "campaignTotalCents"] : 0;
  if (!money(total) || !money(campaign) || campaign > total) return null;
  return { campaign, revenue: total - campaign };
}

// Scenarios replace the opportunity component, never add another source of cash.
export function opportunityProjectionScenarios(projected, opportunities) {
  const unavailable = { conservativeTotalCents: null, highEndTotalCents: null };
  const base = projected.opportunityExpectedCents;
  if (!Number.isSafeInteger(projected.totalCents) || !Number.isSafeInteger(base) || base < 0) return unavailable;
  const forecast = { totalCents: base, ...opportunities };
  const low = opportunityGoalAmounts(forecast, "conservative"), high = opportunityGoalAmounts(forecast, "highEnd");
  if (!low || !high || forecast.conservativeTotalCents > forecast.totalCents || forecast.highEndTotalCents < forecast.totalCents) return unavailable;
  const conservative = BigInt(projected.totalCents) - BigInt(base) + BigInt(low.revenue);
  const highEnd = BigInt(projected.totalCents) - BigInt(base) + BigInt(high.revenue);
  if (![conservative, highEnd].every(value => Number.isSafeInteger(Number(value)))) return unavailable;
  return { conservativeTotalCents: Number(conservative), highEndTotalCents: Number(highEnd) };
}
