import { useState } from "react";
import { createPledgePlan, installmentScenario, PLEDGE_SCENARIOS, PLEDGE_SCENARIO_LABELS } from "@/utils/pledgePlanning";
import { revenueMoney } from "@/utils/fyRevenueGoals";
import RevenueChangePreview from "./RevenueChangePreview";
import styles from "./revenue.module.css";

export default function PledgePlanEditor({ row, revision, currentRevision, busy, unavailable, onSave, onCancel }) {
  const [scenarios, setScenarios] = useState(() => Object.fromEntries(PLEDGE_SCENARIOS.map(key => {
    const value = installmentScenario(row, key);
    return [key, { amount: ((value.countableCents ?? row.outstandingCents) / 100).toFixed(2),
      salaryAmount: Number.isSafeInteger(value.salaryAllocationCents) ? (value.salaryAllocationCents / 100).toFixed(2) : "" }];
  })));
  const [reason, setReason] = useState(""), [operation, setOperation] = useState("plan");
  let plan, validation;
  try { plan = createPledgePlan(row, scenarios); } catch (error) { validation = error.message; }
  const stale = revision !== currentRevision;
  const change = { kind: "pledge", operation, key: row.key, revision, scenarios };
  return <form className={`${styles.setup} ${styles.adjustmentForm}`} aria-label="Pledge payment plan" onSubmit={event => {
    event.preventDefault();
    if (!busy && !stale && reason.trim() && (plan || operation === "reset-plan")) onSave(operation, {
      revision, input: { key: row.key, reason, ...(operation === "plan" ? { scenarios } : {}) },
    });
  }}>
    <fieldset disabled={busy}><legend>Plan pledge payment: {row.name}</legend>
      <p>Unpaid balance: <strong>{revenueMoney(row.outstandingCents)}</strong>. These are alternative plans for the same payment, not additional gifts.</p>
      {operation === "plan" ? <>
        <p>For each scenario, enter the amount counted toward Future. Made. and how much supports campaign funding. The rest goes to the overall revenue goal. Enter 0 if none goes to campaign funding.</p>
        {PLEDGE_SCENARIOS.map((key, index) => {
          const label = PLEDGE_SCENARIO_LABELS[key], value = scenarios[key], parsed = plan?.scenarios[key];
          return <fieldset key={key} className={styles.pledgeScenario}><legend>{label}</legend><div className={styles.formGrid}>
            <label>Count toward Future. Made. ($)<input aria-label={`${label} amount counted`} autoFocus={index === 0} required inputMode="decimal" maxLength={16}
              pattern="[0-9]+([.][0-9]{1,2})?" value={value.amount} onChange={event => setScenarios({ ...scenarios, [key]: { ...value, amount: event.target.value } })} /></label>
            <label>Of that, campaign support ($)<input aria-label={`${label} campaign support`} required inputMode="decimal" maxLength={16}
              pattern="[0-9]+([.][0-9]{1,2})?" value={value.salaryAmount} onChange={event => setScenarios({ ...scenarios, [key]: { ...value, salaryAmount: event.target.value } })} /></label>
            <div>Remainder for overall revenue<output aria-label={`${label} overall revenue`}>{revenueMoney(parsed ? parsed.approvedCents - parsed.salaryCents : null)}</output></div>
          </div></fieldset>;
        })}
        {validation && <p role="status">{validation}</p>}
      </> : <p>This removes the scenario plan and restores the installment's previous counted amount and goal split. Review the preview before saving.</p>}
      <label>Reason for this plan<input required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} /></label>
      <p className={styles.help}>Expected is used in the main tallies. Conservative and High-end appear in their respective forecasts. Amounts cannot exceed the unpaid balance. As payments arrive, excluded dollars stay excluded and each scenario keeps its campaign-support percentage. This changes only this report, not NXT gifts or campaign credits.</p>
      <RevenueChangePreview change={change} unavailable={unavailable} />
      {stale && <p role="status">Saved installments changed. Cancel and reopen this plan to review the current amounts.</p>}
      <div className={styles.cashActions}>
        <button className={styles.primary} disabled={stale || !reason.trim() || (operation === "plan" && !plan)}>{operation === "plan" ? "Save pledge plan" : "Restore previous settings"}</button>
        {row.plan && <button type="button" onClick={() => setOperation(operation === "plan" ? "reset-plan" : "plan")}>{operation === "plan" ? "Preview previous settings" : "Keep scenario plan"}</button>}
        <button type="button" onClick={onCancel}>Cancel plan</button>
      </div>
    </fieldset>
  </form>;
}
