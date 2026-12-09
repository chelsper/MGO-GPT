export const contingencyEntry = { key: "fallback-1", label: "Fictional reserve", goal: "unrestricted", cents: 100000,
  conservativeCents: 50000, highEndCents: 150000, conditions: "Finance approval required", archived: false, reason: "Planning review" };
export function contingencyFixture(entries = [contingencyEntry]) {
  const totals = Object.fromEntries(["unrestricted", "salary"].map(goal => [goal, Object.fromEntries(
    ["conservative", "expected", "highEnd"].map(scenario => [scenario, entries.filter(item => !item.archived && item.goal === goal)
      .reduce((sum, item) => sum + (scenario === "conservative" ? item.conservativeCents ?? item.cents : scenario === "highEnd" ? item.highEndCents ?? item.cents : item.cents), 0)]))]));
  return { period: { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" }, revision: "00000000-0000-0000-0000-000000000001", activeFiscalYear: true,
    entries: structuredClone(entries), totals, history: [], historyCount: 0 };
}
