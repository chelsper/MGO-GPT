import { EXISTING_CASH_LABEL } from "./fyRevenueGoals";

// The screen and PDF share these allocations; neither recalculates source amounts.
export function unrestrictedProjectionRows(config, goal, expected) {
  const current = value => goal.activeFiscalYear ? value : null;
  return {
    countedRows: [
      { label: "Received cash", cents: goal.receivedCents, note: `Includes manual entries marked Received${goal.salary ? "; after salary allocation" : ""}.` },
      { label: `${EXISTING_CASH_LABEL}: expected`, cents: current(goal.manual.expectedCents), href: "#manual-cash-heading", note: "Already in the headline; not added again below." },
      ...(goal.manual.unclassifiedCount > 0 ? [{ label: "Manual cash: status needs review", cents: current(goal.manual.unclassifiedCents), href: "#manual-cash-heading", note: "Counted, but not confirmed as received or expected." }] : []),
      { label: "Realized operating savings", cents: current(goal.operatingSavingsCents), href: "#manual-savings" },
    ],
    expectedRows: [
      { label: "Pledge installments due", cents: current(expected.expectedCents), href: "#budget-pledge-heading", note: `After ${goal.salary ? "salary allocation and " : ""}saved installment adjustments.` },
      { label: "Opportunity forecasts", cents: current(expected.opportunityExpectedCents), href: "#opportunity-installments-heading" },
      { label: "Expected operating savings", cents: current(expected.operatingSavingsExpectedCents), href: "#manual-savings" },
    ],
    estimateRows: [
      { label: "Budget-relieving cash estimate", cents: current(expected.samePeriodCashCents), href: "#same-period-heading", note: goal.salary ? "After any Impact Fund estimate allocated to salaries." : undefined },
      ...(!config.salaryGoal?.includeReinvestment ? [{ label: "Gift tax estimate (10%)", cents: current(expected.samePeriodTaxCents), href: "#same-period-heading" }] : []),
    ],
  };
}

export function salaryGoalDisplay(goal, expected) {
  const salary = goal.salary;
  if (!salary) return { ready: false, counted: null, projected: null };
  const counted = salary.countedCents ?? salary.allocatedCents;
  const ready = goal.activeFiscalYear && !salary.overflow && counted !== null;
  const value = ready && expected.salaryExpectedCents !== null
    ? BigInt(counted) + BigInt(expected.salaryExpectedCents) + BigInt(expected.salarySavingsExpectedCents || 0) + BigInt(expected.salarySamePeriodCents || 0) : null;
  const projected = value !== null && Number.isSafeInteger(Number(value)) ? Number(value) : null;
  return { ready, counted, projected };
}

export function salaryProjectionRows(config, goal, expected, ready) {
  const salary = goal.salary;
  const current = value => ready ? value : null;
  return {
    countedRows: [
      { label: "Impact Fund cash allocated to salaries", cents: current(salary.impactAllocatedCents), href: "#budget-cash-heading" },
      ...(config.salaryGoal.includeReinvestment ? [{ label: "Gift re-investment allocated to salaries", cents: current(salary.reinvestmentCents), href: "#reinvestment-totals", note: "Full 10% set-aside; not counted toward the unrestricted goal." }] : []),
      { label: "Realized salary savings", cents: current(salary.savingsCents), href: "#manual-savings" },
    ],
    expectedRows: [
      { label: "Pledge installments allocated to salaries", cents: current(expected.salaryExpectedCents), href: "#budget-pledge-heading", note: "Fills only the remaining salary need." },
      { label: "Expected salary savings", cents: current(expected.salaryExpectedCents !== null ? expected.salarySavingsExpectedCents : null), href: "#manual-savings", note: "Limited to the remaining need; excess is not transferred to unrestricted revenue." },
    ],
    estimateRows: [{ label: "Estimates allocated to salaries", cents: current(expected.salarySamePeriodCents), href: "#same-period-heading",
      note: `${config.salaryGoal.includeReinvestment ? "Projected gift tax and any" : "Any"} needed Impact Fund cash estimate.` }],
  };
}
