import { randomUUID } from "node:crypto";
import { listError } from "./listConfigurations";
import {
  outreachUuid,
  outreachVersion,
  validateOutreachSettings,
} from "@/utils/projectOutreach";
import { validActionDate } from "@/utils/actionEntryOptions";

const stale = () =>
  listError(
    "The list or assignment changed. Reload saved outreach before continuing.",
    409,
  );
function checkState(state, body) {
  if (
    state.identity.error ||
    !state.snapshot?.generatedAt ||
    body.snapshotAt !== state.snapshot.generatedAt ||
    !outreachVersion(body.settingsVersion) ||
    body.settingsVersion < 1
  )
    throw stale();
}

export function createOutreachRoster({ query, mutate, writerRole }) {
  async function withRoster(c, state) {
    const rows = await query(
      `SELECT constituent_id,manual_person,removed FROM project_outreach_tasks
      WHERE project_key=$1 AND origin=$2 AND (manual_person IS NOT NULL OR removed IS NOT NULL) LIMIT 10001`,
      [c.report.key, c.origin],
    );
    if (rows.length > 10000)
      throw listError(
        "This outreach project is too large. Start a new project for the next cycle.",
        422,
      );
    const removed = new Set(
      rows.filter((t) => t.removed).map((t) => t.constituent_id),
    );
    const manualPeople = rows
      .filter((t) => t.manual_person && !t.removed)
      .map((t) => t.manual_person);
    return {
      ...state,
      manualPeople,
      identity: {
        ...state.identity,
        ids: [
          ...new Set([
            ...(state.identity.ids || []),
            ...manualPeople.map((p) => p.constituentId),
          ]),
        ].filter((id) => !removed.has(id)),
      },
    };
  }
  async function changeRemoval(c, state, body, restore) {
    checkState(state, body);
    if (
      !outreachUuid(body.taskId) ||
      !outreachVersion(body.version) ||
      body.version < 1
    )
      throw listError("Choose a saved assignment.");
    if (
      !restore &&
      (typeof body.reason !== "string" ||
        !body.reason.trim() ||
        body.reason.length > 500)
    )
      throw listError(
        "Enter a reason for removing this person (up to 500 characters).",
      );
    const [task] = restore
      ? await query(
          "SELECT assignee_id FROM project_outreach_tasks WHERE id=$1::uuid AND project_key=$2 AND origin=$3",
          [body.taskId, c.report.key, c.origin],
        )
      : [];
    const saved = await mutate(
      c,
      `, eligible AS (
      SELECT t.id,t.removed AS previous FROM project_outreach_tasks t
      WHERE t.id=$5::uuid AND t.project_key=$1 AND t.origin=$2 AND t.revision=$6::integer
        AND t.removed IS ${restore ? "NOT " : ""}NULL AND EXISTS(SELECT 1 FROM allowed)
        AND EXISTS(SELECT 1 FROM project_outreach_projects WHERE project_key=$1 AND origin=$2 AND revision=$7::integer)
        AND EXISTS(SELECT 1 FROM report_snapshots_cache WHERE report_key=$8 AND payload->>'generatedAt'=$9)
        AND NOT EXISTS(SELECT 1 FROM project_outreach_events WHERE task_id=t.id AND state<>'confirmed')
        ${
          restore
            ? `AND (t.manual_person IS NOT NULL OR t.constituent_id=ANY($11::text[]))
          AND EXISTS(SELECT 1 FROM users u JOIN report_configurations r ON r.report_key=$1
            WHERE u.id=t.assignee_id AND u.active=TRUE AND r.specific_user_ids @> jsonb_build_array(u.id) AND ${writerRole})`
            : ""
        }
      FOR UPDATE OF t
    ), saved AS (
      UPDATE project_outreach_tasks t SET removed=${restore ? "NULL" : "jsonb_build_object('reason',$10::text,'actorId',$3::bigint,'removedAt',NOW())"},
        revision=revision+1,updated_at=NOW() FROM eligible x WHERE t.id=x.id RETURNING t.id,t.removed,x.previous
    ), project AS (
      UPDATE project_outreach_projects SET revision=revision+1,updated_by=$3::bigint,updated_at=NOW()
      WHERE project_key=$1 AND origin=$2 AND EXISTS(SELECT 1 FROM saved)
    ), audit AS (
      INSERT INTO project_outreach_audits(project_key,origin,task_id,actor_id,operation,details)
      SELECT $1,$2,id,$3::bigint,'${restore ? "restore_person" : "remove_person"}',
        jsonb_build_object('previous',previous,'removed',removed,'previousVersion',$6::integer,'reason',$10::text) FROM saved
    ) SELECT id FROM saved`,
      [
        body.taskId,
        body.version,
        body.settingsVersion,
        state.keys.snapshot,
        body.snapshotAt,
        restore ? "Restored by project manager" : body.reason.trim(),
        ...(restore ? [state.identity.ids] : []),
      ],
      {
        manager: true,
        snapshotKey: state.keys.snapshot,
        otherUserId: task ? Number(task.assignee_id) : null,
      },
    );
    return {
      ...saved,
      message: restore
        ? "Person restored to the same caller, due date, and saved progress. NXT is unchanged."
        : "Person removed from active outreach. Their history is kept; NXT is unchanged.",
    };
  }
  return {
    withRoster,
    removePerson: (c, state, body) => changeRemoval(c, state, body, false),
    restorePerson: (c, state, body) => changeRemoval(c, state, body, true),
    async addPerson(c, state, body, checked) {
      checkState(state, body);
      if (
        body.confirm !== true ||
        body.constituentId !== checked.person.constituentId ||
        body.fingerprint !== checked.fingerprint
      )
        throw listError(
          "Review the selected NXT person again before adding them.",
          409,
        );
      if (
        !Number.isSafeInteger(body.assigneeId) ||
        body.assigneeId < 1 ||
        !validActionDate(body.dueDate)
      )
        throw listError("Choose a caller and a valid due date.");
      const [project] = await query(
        "SELECT settings FROM project_outreach_projects WHERE project_key=$1 AND origin=$2",
        [c.report.key, c.origin],
      );
      if (
        !project ||
        validateOutreachSettings(project.settings, state.snapshot.headers)
      )
        throw listError("Save valid outreach settings first.", 422);
      const person = { ...checked.person, checkedAt: new Date().toISOString() };
      const saved = await mutate(
        c,
        `, saved AS (
        INSERT INTO project_outreach_tasks(id,project_key,origin,constituent_id,assignee_id,assigned_by,name,due_date,manual_person)
        SELECT $5::uuid,report_key,$2,$6,$7::bigint,$3::bigint,$8,$9::date,$10::jsonb FROM allowed
        WHERE EXISTS(SELECT 1 FROM project_outreach_projects WHERE project_key=$1 AND origin=$2 AND revision=$11::integer)
          AND EXISTS(SELECT 1 FROM report_snapshots_cache WHERE report_key=$12 AND payload->>'generatedAt'=$13)
          AND EXISTS(SELECT 1 FROM users u JOIN report_configurations r ON r.report_key=$1
            WHERE u.id=$7::bigint AND u.active=TRUE AND r.specific_user_ids @> jsonb_build_array(u.id) AND ${writerRole})
          AND (SELECT count(*) FROM project_outreach_tasks WHERE project_key=$1 AND origin=$2)<10000
        ON CONFLICT(project_key,origin,constituent_id) DO NOTHING RETURNING id
      ), project AS (
        UPDATE project_outreach_projects SET revision=revision+1,updated_by=$3::bigint,updated_at=NOW()
        WHERE project_key=$1 AND origin=$2 AND EXISTS(SELECT 1 FROM saved)
      ), audit AS (
        INSERT INTO project_outreach_audits(project_key,origin,task_id,actor_id,operation,details)
        SELECT $1,$2,id,$3::bigint,'add_person',jsonb_build_object('person',$10::jsonb,'assigneeId',$7::bigint,'dueDate',$9::text) FROM saved
      ) SELECT id FROM saved`,
        [
          randomUUID(),
          person.constituentId,
          body.assigneeId,
          person.name,
          body.dueDate,
          JSON.stringify(person),
          body.settingsVersion,
          state.keys.snapshot,
          body.snapshotAt,
        ],
        {
          manager: true,
          snapshotKey: state.keys.snapshot,
          otherUserId: body.assigneeId,
        },
      );
      return {
        ...saved,
        message:
          "Person added and assigned in this app only. Refreshing the query will keep this addition. NXT is unchanged.",
      };
    },
  };
}
