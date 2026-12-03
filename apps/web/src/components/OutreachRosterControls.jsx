import { useEffect, useRef, useState } from "react";
import { requestProjectOutreach } from "@/utils/projectOutreachRequest";
import styles from "./projectOutreach.module.css";

export function AddOutreachPerson({ endpoint, report, saved, busy, onSave }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState(null);
  const [checked, setChecked] = useState(null);
  const [caller, setCaller] = useState("");
  const [due, setDue] = useState(saved.settings?.deadline || "");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function read(body) {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setWorking(true);
    setError("");
    setChecked(null);
    try {
      const result = await requestProjectOutreach(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, revision: report.revision }),
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      if (body.operation === "searchPeople") setPeople(result.people);
      else setChecked(result);
    } catch (e) {
      if (!request.signal.aborted) setError(e.message);
    } finally {
      if (!request.signal.aborted) setWorking(false);
    }
  }
  const existing =
    checked &&
    saved.tasks.find(
      (task) => task.constituentId === checked.person.constituentId,
    );
  const disabled = busy || working;
  return (
    <section className={styles.brief} aria-label="Add person to outreach">
      {!open ? (
        <button type="button" disabled={busy} onClick={() => setOpen(true)}>
          Add person from NXT
        </button>
      ) : (
        <>
          <h3>Add a person to this outreach list</h3>
          <p>
            Search NXT, then choose a caller and due date. This adds an app-only
            assignment, not an NXT custom field or portfolio assignment.
          </p>
          <form
            className={styles.tools}
            onSubmit={(event) => {
              event.preventDefault();
              setPeople(null);
              read({ operation: "searchPeople", query });
            }}
          >
            <label>
              Name or constituent ID
              <input
                value={query}
                maxLength={100}
                disabled={disabled}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <button disabled={disabled || query.trim().length < 2}>
              Search NXT
            </button>
          </form>
          {working && <p role="status">Checking NXT...</p>}
          {error && <p role="alert">{error}</p>}
          {people?.length === 0 && (
            <p>No matching people found. Try another name or ID.</p>
          )}
          {people?.length > 0 && !checked && (
            <ul>
              {people.map((person) => (
                <li key={person.constituentId}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      read({
                        operation: "checkPerson",
                        constituentId: person.constituentId,
                      })
                    }
                  >
                    {person.name}
                    {person.lookupId
                      ? ` / Constituent ID ${person.lookupId}`
                      : ""}{" "}
                    / System ID {person.constituentId}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {checked && (
            <form
              className={styles.form}
              onSubmit={async (event) => {
                event.preventDefault();
                if (disabled || existing) return;
                await onSave({
                  operation: "addPerson",
                  constituentId: checked.person.constituentId,
                  fingerprint: checked.fingerprint,
                  assigneeId: Number(caller),
                  dueDate: due,
                  confirm: true,
                  settingsVersion: saved.settingsVersion,
                  snapshotAt: saved.snapshotAt,
                });
              }}
            >
              <strong>{checked.person.name}</strong>
              <p>
                System ID {checked.person.constituentId}.{" "}
                {checked.person.phones.join(" / ") ||
                  "No primary phone returned."}
              </p>
              {checked.person.restrictions.length > 0 && (
                <p className={styles.warning}>
                  {checked.person.restrictions.join(" / ")}
                </p>
              )}
              {existing ? (
                <p role="status">
                  {existing.removed
                    ? "This person was removed. Use the Removed filter to review their history and restore them."
                    : "This person already has an assignment. Use their existing row to change the caller or due date."}
                </p>
              ) : (
                <>
                  <label>
                    Assign to
                    <select
                      required
                      value={caller}
                      disabled={disabled}
                      onChange={(event) => setCaller(event.target.value)}
                    >
                      <option value="">Choose a caller</option>
                      {saved.callers.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Due date
                    <input
                      required
                      type="date"
                      value={due}
                      disabled={disabled}
                      onChange={(event) => setDue(event.target.value)}
                    />
                  </label>
                  <p>
                    They will stay on this app list when the NXT query is
                    refreshed. Review contact preferences before calling.
                  </p>
                  <button disabled={disabled || !caller || !due}>
                    Confirm app-only addition &amp; assignment
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={() => setChecked(null)}
              >
                Choose another person
              </button>
            </form>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              controller.current?.abort();
              setWorking(false);
              setOpen(false);
              setChecked(null);
              setPeople(null);
              setError("");
            }}
          >
            Cancel
          </button>
        </>
      )}
    </section>
  );
}

export function RemoveOutreachPerson({ task, saved, busy, onSave }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const pending = task.events.some((event) => event.state !== "confirmed");
  return (
    <section aria-label={`Manage assignment for ${task.name}`}>
      {task.removed && (
        <p>Removed from outreach: {task.removed.reason}. History kept.</p>
      )}
      {!open ? (
        <button
          type="button"
          disabled={
            busy || pending || (!!task.removed && !task.assigneeAvailable)
          }
          onClick={() => setOpen(true)}
        >
          {task.removed ? "Restore to outreach" : "Remove from outreach"}
        </button>
      ) : (
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || pending) return;
            await onSave({
              operation: task.removed ? "restorePerson" : "removePerson",
              taskId: task.id,
              version: task.version,
              settingsVersion: saved.settingsVersion,
              snapshotAt: saved.snapshotAt,
              ...(!task.removed ? { reason } : {}),
            });
          }}
        >
          <p>
            {task.removed
              ? `Restore ${task.name} to ${task.assigneeName}, due ${task.dueDate}, with their previous progress?`
              : `Remove ${task.name} from active outreach? Their saved history will remain available under Removed.`}{" "}
            NXT is unchanged.
          </p>
          {!task.removed && (
            <label>
              Reason for removal
              <textarea
                required
                maxLength={500}
                value={reason}
                disabled={busy}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          )}
          <button
            disabled={busy || pending || (!task.removed && !reason.trim())}
          >
            Confirm {task.removed ? "restore" : "removal"}
          </button>
          <button type="button" disabled={busy} onClick={() => setOpen(false)}>
            Cancel
          </button>
        </form>
      )}
      {pending && (
        <p>Finish this person's saved NXT updates before removing them.</p>
      )}
    </section>
  );
}
