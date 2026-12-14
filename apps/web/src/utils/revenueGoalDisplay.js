import { unrestrictedCountedSources, UNRESTRICTED_PROGRESS_LABELS } from "./unrestrictedGoalProgress";

// Pledges are already allocated by the projection model. Never add forecasts here.
export function goalPledgedCoverage(target, counted, pledged) {
  if (![target, counted, pledged].every(Number.isSafeInteger) || target <= 0 || pledged < 0) return null;
  const total = BigInt(counted) + BigInt(pledged), remaining = BigInt(target) - total;
  const values = { totalCents: Number(total), remainingCents: Number(remaining > 0n ? remaining : 0n),
    aboveGoalCents: Number(remaining < 0n ? -remaining : 0n) };
  return Object.values(values).every(Number.isSafeInteger) ? { ...values, pledgedCents: pledged } : null;
}

export function revenuePledgedCoverage(config, goal, expected) {
  const allocated = goal.activeFiscalYear && (!goal.salary || Number.isSafeInteger(expected.salaryExpectedCents));
  return {
    unrestricted: allocated ? goalPledgedCoverage(config.cents, goal.totalCents, expected.expectedCents) : null,
    salary: allocated && goal.salary && !goal.salary.overflow ? goalPledgedCoverage(goal.salary.targetCents,
      goal.salary.countedCents ?? goal.salary.allocatedCents, expected.salaryExpectedCents) : null,
  };
}

export function coverageWithExpectedSavings(target, coverage, savings) {
  if (!coverage) return null;
  return goalPledgedCoverage(target, coverage.totalCents, savings);
}

// The screen and PDF share these allocations; neither recalculates source amounts.
export function unrestrictedProjectionRows(config, goal, expected) {
  const current = value => goal.activeFiscalYear ? value : null;
  return {
    countedRows: unrestrictedCountedSources(goal).map(({ key, cents }) => ({ key, label: UNRESTRICTED_PROGRESS_LABELS[key], cents,
      ...{
        cash: { href: "#budget-cash-heading", note: `NXT cash gifts and any gift re-investment counted here${goal.salary ? ", after campaign funding allocation" : ""}. Excludes manually entered revenue.` },
        campaignSavings: { href: "#manual-savings", note: "Realized salary savings left after the Campaign goal was met. Not cash." },
        priorYear: { href: "#manual-cash-heading", note: "Unused prior-year funds approved by Finance; not new gifts this year." },
        otherCurrentYear: { href: "#manual-cash-heading", note: "Manually entered revenue for this year, such as endowment and LINE funding. Not new cash gifts from NXT; receipt status is shown in the entry details." },
        savings: { href: "#manual-savings", note: "Realized costs avoided, not cash received." },
      }[key],
    })),
    expectedRows: [
      { label: "Pledge installments due", cents: current(expected.expectedCents), href: "#budget-pledge-heading", note: `After ${goal.salary ? "campaign funding allocation and " : ""}saved installment adjustments.` },
      { label: "Opportunity forecasts", cents: current(expected.opportunityExpectedCents), href: "#opportunity-installments-heading", note: "Only the P&L portion of unpaid opportunities." },
      { label: "Expected operating savings", cents: current(expected.operatingSavingsExpectedCents), href: "#manual-savings" },
    ],
    estimateRows: [
      { label: "Budget-relieving cash estimate", cents: current(expected.samePeriodCashCents), href: "#same-period-heading", note: goal.salary ? "After any Impact Fund estimate allocated to campaign funding." : undefined },
      ...(!config.salaryGoal?.includeReinvestment ? [{ label: "Gift tax estimate (10%)", cents: current(expected.samePeriodTaxCents), href: "#same-period-heading" }] : []),
    ],
  };
}

export function salaryGoalDisplay(goal, expected) {
  const salary = goal.salary;
  if (!salary) return { ready: false, counted: null, projected: null };
  const counted = salary.countedCents ?? salary.allocatedCents;
  const ready = goal.activeFiscalYear && !salary.overflow && Number.isSafeInteger(counted);
  const value = ready && expected.salaryExpectedCents !== null && expected.salaryOpportunityCents !== null && expected.campaignTransferCents !== null
    ? BigInt(counted) + BigInt(expected.salaryExpectedCents) + BigInt(expected.salarySavingsProjectedCents ?? expected.salarySavingsExpectedCents ?? 0) +
      BigInt(expected.salarySamePeriodCents || 0) + BigInt(expected.salaryOpportunityCents ?? 0) - BigInt(expected.campaignTransferCents ?? 0) : null;
  const projected = value !== null && Number.isSafeInteger(Number(value)) ? Number(value) : null;
  return { ready, counted, projected };
}

export function campaignTransferRow({ campaignTransferCents: cents = 0 }, salary) {
  return { label: salary ? "Less: excess applied to P&L" : "Excess above the Campaign goal",
    cents: salary && cents > 0 ? -cents : cents,
    note: "Only the amount above the Campaign goal moves to P&L. This is not additional funding." };
}

// Funding coverage is not evidence of a Finance repayment or payroll transfer.
export function salaryObligationRows(config, goal, expected) {
  const salary = goal.salary;
  if (!salary) return [];
  const { ready, counted, projected } = salaryGoalDisplay(goal, expected);
  const gap = value => {
    if (!Number.isSafeInteger(value)) return null;
    const difference = BigInt(salary.targetCents) - BigInt(value);
    const cents = Number(difference > 0n ? difference : 0n);
    return Number.isSafeInteger(cents) ? cents : null;
  };
  return [
    { label: "Campaign funding obligation", cents: salary.targetCents },
    ...salaryProjectionRows(config, goal, expected, ready).countedRows,
    { label: "Still to cover with current funding", cents: gap(ready ? counted : null), emphasis: true },
    { label: "May need operating-budget support at year end", cents: gap(projected), emphasis: true,
      note: "Obligation less the Expected year-end funding. The operating budget is outside this report; this is not an additional contribution or a deduction from the revenue goal." },
  ];
}

export function campaignEstimateRows(config, expected) {
  if (!config.salaryGoal || expected.salarySamePeriodCents === undefined) return [];
  return [
    ...(config.salaryGoal.includeReinvestment ? [{
      label: "Projected gift re-investment (10%)", cents: expected.salarySamePeriodReinvestmentCents,
      note: "10% of estimated eligible gifts supports Campaign first. Excess goes to P&L.",
    }] : []),
    { label: "Projected Impact Fund cash", cents: expected.salarySamePeriodImpactCents,
      note: "Only the portion of estimated Impact Fund cash needed to cover the remaining campaign goal." },
  ];
}

export function salaryProjectionRows(config, goal, expected, ready) {
  const salary = goal.salary;
  const current = value => ready ? value : null;
  return {
    countedRows: [
      { label: "Impact Fund cash allocated to campaign funding", cents: current(salary.impactAllocatedCents), href: "#budget-cash-heading" },
      ...(config.salaryGoal.includeReinvestment ? [{ label: "Gift re-investment allocated to campaign funding", cents: current(salary.reinvestmentCents), href: "#reinvestment-totals", note: "The 10% set-aside supports Campaign up to its goal. Any excess goes to P&L." }] : []),
      { label: "Realized salary savings", cents: current(salary.savingsCents), href: "#manual-savings" },
    ],
    expectedRows: [
      { label: "Pledge installments allocated to campaign funding", cents: current(expected.salaryExpectedCents), href: "#budget-pledge-heading", note: "Saved splits take priority; unassigned Impact Fund installments fill the remaining campaign funding need." },
      { label: "Expected salary savings", cents: current(expected.salaryExpectedCents !== null ? expected.salarySavingsProjectedCents ?? expected.salarySavingsExpectedCents : null), href: "#manual-savings", note: "Savings above the Campaign goal support P&L, not cash received." },
      { label: "Campaign opportunity forecasts", cents: current(expected.salaryOpportunityCents === undefined ? 0 : expected.salaryOpportunityCents),
        href: "#opportunity-installments-heading", note: "Only the campaign portion of unpaid opportunities." },
    ],
    estimateRows: campaignEstimateRows(config, expected).map(row => ({ ...row, cents: current(row.cents), href: "#same-period-heading" })),
  };
}
