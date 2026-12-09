// Fictional, fixed-date data only. Never load production fixtures in test runs.
export const exportTime = new Date("2026-12-07T15:00:00Z");
export function revenueExportFixture() {
  const period = { label: "FY27", startsOn: "2026-07-01", endsOn: "2027-06-30" };
  const refreshedAt = "2026-12-07T13:00:00Z";
  const history = { period: { startsOn: "2025-07-01", endsOn: "2026-06-30" }, coverageStartsOn: "2025-07-01", refreshedAt };
  return {
    data: { goal: { ...period, cents: 650000000,
      salaryGoal: { cents: 85000000, fundGroup: "impact", fundName: "Impact", includeReinvestment: true },
      fixedContributions: [{ key: "receipt", label: "Fictional estate", cents: 10000000, status: "received" },
        { key: "planned", label: "Fictional contribution", cents: 20000000, status: "expected" }],
    }, snapshot: { receivedCents: 100000000, projectedCents: 90000000, refreshedAt },
    contingency: { period, activeFiscalYear: true, revision: null, entries: [], history: [], historyCount: 0,
      totals: { unrestricted: { conservative: 0, expected: 0, highEnd: 0 }, salary: { conservative: 0, expected: 0, highEnd: 0 } } },
    savings: { period, entries: [{ key: "saving", label: "Fictional contract savings", cents: 1000000, category: "operating", status: "realized" },
      { key: "vacancy", label: "Fictional salary savings", cents: 2000000, category: "salary", status: "expected" }] } },
    cashData: { source: { fundNames: { impact: "Impact", other: "Other Scholarships" } }, snapshot: { receivedCents: 90000000, refreshedAt,
      groups: [{ key: "impact", receivedCents: 40000000 }, { key: "other", receivedCents: 50000000 }] } },
    pledgeData: { snapshot: { period, refreshedAt, outstandingCents: 30000000, countableCents: 30000000,
      fundTotals: [{ fundName: "Impact", countableCents: 20000000 }, { fundName: "Other", countableCents: 10000000 }] } },
    opportunityForecast: { period, activeFiscalYear: true, totalCents: 5000000, conservativeTotalCents: 0, highEndTotalCents: 10000000,
      pledgeRefreshedAt: refreshedAt, entries: [], history: [] },
    samePeriodData: {
      tax: { snapshot: { ...history, days: [{ date: "2025-12-08", cents: 100000000 }] } },
      cash: { snapshot: { ...history, days: [{ date: "2025-12-08", cents: 30000000, funds: [{ name: "Impact", cents: 10000000 }, { name: "Other", cents: 20000000 }] }] } },
    },
  };
}
