import { getStandingsPeriods } from "./standingsPeriods";

const stamp = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const canonical = value => value && typeof value === "object" && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().filter(key => key !== "queryName").map(key => [key, canonical(value[key])])) : value;

// Save only two aggregate amounts, never copies of donor-level query results.
export function revenueSourceChange(before, after, beforeCents, afterCents, window = null) {
  const from = before?.snapshot?.refreshedAt, to = after?.snapshot?.refreshedAt;
  const prior = stamp(from) && Number.isSafeInteger(beforeCents) ? beforeCents : null;
  const current = stamp(to) && Number.isSafeInteger(afterCents) ? afterCents : null;
  const sameYear = stamp(from) && stamp(to) &&
    getStandingsPeriods(new Date(from)).fiscalYear.startsOn === getStandingsPeriods(new Date(to)).fiscalYear.startsOn;
  const settingsChanged = !!before?.source && JSON.stringify(canonical(before.source)) !== JSON.stringify(canonical(after.source));
  const comparable = prior !== null && current !== null && sameYear && !settingsChanged;
  const delta = comparable ? Number(BigInt(current) - BigInt(prior)) : null;
  return { from: stamp(from) ? from : null, to: stamp(to) ? to : null, beforeCents: prior, afterCents: current,
    deltaCents: Number.isSafeInteger(delta) ? delta : null, settingsChanged,
    reason: settingsChanged ? "Source settings changed; amounts are not directly comparable."
      : prior === null ? "No earlier verified total is available."
        : !sameYear ? "The earlier refresh belongs to a different fiscal year." : "",
    ...(window ? { window: { startsOn: window.startsOn, endsOn: window.endsOn } } : {}) };
}
