import { useRef, useState } from "react";
import { buildPoolActionBody } from "@/utils/prospectPool";
import { POOL_DECISIONS } from "@/utils/poolCalls";
import { requestProjectOutreach } from "@/utils/projectOutreachRequest";
import RequestPortfolioAssignment from "./RequestPortfolioAssignment";

export default function PoolQualification({ task, blocked, readOnly, onSaved }) {
  const [decision, setDecision] = useState(task.qualification || "");
  const [notes, setNotes] = useState(task.qualificationNotes || "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function save() {
    if (pending.current || blocked || readOnly || !decision) return;
    pending.current = true;
    setBusy(true);
    setMessage("Saving qualification...");
    try {
      const body = buildPoolActionBody("save_outcome", { mgogptDispositionValue: decision, mgogptDispositionComment: notes });
      const query = new URLSearchParams({ call: task.id, revision: task.revision });
      const result = await requestProjectOutreach(`/api/prospect-pool/${task.poolId}?${query}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (String(result.id) !== task.poolId || result.mgogpt_disposition_value !== decision) throw new Error();
      setMessage(result.mgogpt_disposition_sync_state === "success" ? "Qualification saved to NXT."
        : "Qualification saved in the app. NXT is not confirmed. Please ask Advancement Services to check.");
      await onSaved();
    } catch {
      setMessage("We could not confirm the qualification. Reload saved outreach before trying again.");
    } finally { pending.current = false; setBusy(false); }
  }
  return <details>
    <summary>Qualification{task.qualification ? ": " + task.qualification : " (optional)"}</summary>
    <p>This is separate from the call. It does not change who manages this person.</p>
    {task.qualification && !message && <p>{task.qualificationState === "success"
      ? "Qualification saved to NXT." : "Qualification saved in the app. NXT not confirmed."}</p>}
    {readOnly || !task.assigneeAvailable ? <p>{task.qualificationNotes}</p> : <>
      <fieldset disabled={blocked || busy}>
        <label>Relationship with JU
          <select value={decision} onChange={e => { setDecision(e.target.value); setMessage(""); }}>
            <option value="">Choose a result</option>
            {POOL_DECISIONS.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label>Qualification notes
          <textarea rows={2} maxLength={2000} value={notes} onChange={e => { setNotes(e.target.value); setMessage(""); }} />
        </label>
        <button type="button" disabled={!decision} onClick={save}>Save qualification to NXT</button>
      </fieldset>
      {message && <p role="status">{message}</p>}
      {!blocked && !busy && task.qualification?.startsWith("Qualified - ") &&
        <RequestPortfolioAssignment constituentId={task.constituentId} constituentName={task.name}
          user={{ id: task.assigneeId, name: task.assigneeName }} />}
    </>}
  </details>;
}
