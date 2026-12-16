import sql from "./sql";
import { listError } from "./listConfigurations";
import { outreachWorkspace, outreachWorkspaceLabel } from "./outreachWorkspace";
import { canManageWorkspaceRole, isMgoRole } from "@/utils/workspaceRoles";
import { POOL_INTERACTION, POOL_PURPOSE } from "@/utils/poolCalls";
import { getStandingsPeriods } from "@/utils/standingsPeriods";

// A new assignment (including a return to the same caller) starts a new history.
// A corrected phone or note invalidates an open card, not its saved history.
const source = `SELECT pp.id, pp.assigned_user_id, pp.prospect_name, pp.note, pp.phone, pp.email,
  pp.needs_contact_info, pp.solicitor_requested, pp.mgogpt_disposition_value,
  pp.mgogpt_disposition_sync_state, pp.mgogpt_disposition_comment, pp.updated_at, pp.assigned_at,
  COALESCE(pp.assigned_at,pp.created_at) AT TIME ZONE 'America/New_York' AS assigned_local,
  CASE WHEN NULLIF(trim(pp.blackbaud_constituent_id),'') IS NOT NULL
    AND NULLIF(trim(c.blackbaud_constituent_id),'') IS NOT NULL
    AND trim(pp.blackbaud_constituent_id)<>trim(c.blackbaud_constituent_id) THEN NULL
    ELSE COALESCE(NULLIF(trim(pp.blackbaud_constituent_id),''),trim(c.blackbaud_constituent_id)) END AS nxt_id,
  COALESCE(pp.current_assignment_audit_id::text, extract(epoch FROM pp.assigned_at)::text, 'original') AS cycle
  FROM prospect_pool pp LEFT JOIN constituents c ON c.id=pp.constituent_id
  WHERE pp.assignment_status='active' AND lower(trim(COALESCE(pp.solicitor_assignment_sync_state,'')))<>'success'`;
export const poolAssignmentSql = `SELECT p.*,
  md5(concat_ws(':','qualification',$2::text,p.id,p.cycle,p.assigned_user_id,p.nxt_id))::uuid AS task_id,
  md5(concat_ws(':',p.id,p.cycle,p.assigned_user_id,p.nxt_id,extract(epoch FROM p.updated_at))) AS revision
  FROM (${source}) p`;

export const poolAccess = `SELECT $1::text AS report_key FROM (${poolAssignmentSql}) pool
  JOIN users u ON u.id=pool.assigned_user_id
  WHERE u.active AND u.id=$3::bigint AND pool.revision=$4
    AND $1='@pool:'||pool.task_id::text AND pool.nxt_id ~ '^[1-9][0-9]{0,18}$'
    AND NOT pool.needs_contact_info AND NOT pool.solicitor_requested`;

const changed = () => listError("This assignment changed. Reload My Tasks before continuing.", 409);

// Add only the most recent result to rows the Pool already authorized.
// No draft notes, NXT payloads or activity from previous assignees.
export async function withPoolProgress(rows, origin, db = sql) {
  if (!rows.length) return rows;
  const saved = await db(`SELECT a.id, a.assigned_user_id, t.stage,
      CASE WHEN t.stage='follow_up' THEN t.due_date::text END AS follow_up,
      t.no_action_needed->>'reason' AS closed_reason,
      e.result->>'outcome' AS outcome, e.result->>'actionDate' AS action_date, e.state
    FROM (${poolAssignmentSql}) a JOIN project_outreach_tasks t
      ON t.id=a.task_id AND t.project_key='@pool:'||a.task_id::text AND t.origin=$2
       AND t.assignee_id=a.assigned_user_id AND t.constituent_id=a.nxt_id
    LEFT JOIN LATERAL (
      SELECT result,state FROM project_outreach_events WHERE task_id=t.id ORDER BY created_at DESC,id DESC LIMIT 1
    ) e ON TRUE
    WHERE a.id=ANY($1::bigint[]) AND (t.no_action_needed IS NOT NULL OR e.state IS NOT NULL)`,
    [rows.map(row => row.id), origin]);
  const index = new Map(saved.map(row => [String(row.id), row]));
  return rows.map(row => {
    const progress = index.get(String(row.id));
    return progress && String(progress.assigned_user_id) === String(row.assigned_user_id)
      ? { ...row, callProgress: progress } : row;
  });
}

export async function poolWorkspace(request, write = false) {
  if (request.headers.get("x-ju-outreach-practice") === "1")
    throw listError("Practice cannot access live assignments.", 403);
  const workspace = await outreachWorkspace(request);
  const { workspaceUser: user, sessionUser, isActing } = workspace;
  if ((!canManageWorkspaceRole(user.role) && !isMgoRole(user.role)) ||
      (write && (isActing || Number(user.id) !== Number(sessionUser.id))))
    throw listError("Only the assigned caller can record this call.", 403);
  return { workspace, user, origin: new URL(request.url).origin };
}

export async function poolCalls(context, db = sql, taskId = null) {
  const { workspace, user, origin } = context;
  const rows = await db(`SELECT a.*, t.revision AS version, t.stage, t.due_date::text AS due_date,
    t.no_action_needed, history.events
    FROM (${poolAssignmentSql}) a
    LEFT JOIN project_outreach_tasks t ON t.id=a.task_id AND t.project_key='@pool:'||a.task_id::text
      AND t.origin=$2 AND t.assignee_id=a.assigned_user_id AND t.constituent_id=a.nxt_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id',e.id,'actorId',e.actor_id,'actorName',u.name,
        'result',e.result,'state',e.state,'actionId',e.action_id,'createdAt',e.created_at,
        'confirmedAt',CASE WHEN e.state='confirmed' THEN e.updated_at END)
        ORDER BY e.created_at DESC,e.id DESC) AS events
      FROM project_outreach_events e JOIN users u ON u.id=e.actor_id WHERE e.task_id=t.id
    ) history ON TRUE
    WHERE a.assigned_user_id=$1 AND ($3::uuid IS NULL OR a.task_id=$3)
    ORDER BY a.prospect_name,a.id LIMIT 10001`, [user.id, origin, taskId]);
  if (rows.length > 10000) throw listError("Please ask Advancement Services to review this list.", 422);
  const today = getStandingsPeriods().asOf;
  const tasks = rows.map(row => {
    const linked = /^[1-9][0-9]{0,18}$/.test(row.nxt_id);
    const held = !linked || row.needs_contact_info || row.solicitor_requested;
    const previousDecision = !row.events?.length && !row.no_action_needed && !!row.mgogpt_disposition_value;
    return {
      id: row.task_id, poolId: String(row.id), constituentId: linked ? row.nxt_id : null,
      name: row.prospect_name, assigneeId: Number(user.id), assigneeName: user.name,
      inCurrentQuery: linked, assigneeAvailable: !held, version: Number(row.version || 1),
      stage: row.stage || "not_started", qualificationOnly: previousDecision,
      dueDate: row.stage === "follow_up" ? row.due_date : today,
      noActionNeeded: row.no_action_needed, events: row.events || [],
      guidance: { objective: "Find out whether they would like to stay involved with JU.", talkingPoints: row.note || "" },
      qualification: row.mgogpt_disposition_value, qualificationState: row.mgogpt_disposition_sync_state,
      qualificationNotes: row.mgogpt_disposition_comment,
      holdReason: !linked ? "Ask Advancement Services to check the NXT record." :
        row.needs_contact_info ? "Waiting for updated contact information." :
        row.solicitor_requested ? "Portfolio assignment is under review." : "",
      phone: held ? "" : row.phone || "", email: held ? "" : row.email || "",
      revision: row.revision, snapshotAt: new Date(row.updated_at).toISOString(),
    };
  });
  return { tasks, workspace: outreachWorkspaceLabel(workspace), today, canRecord: !workspace.isActing,
    viewerId: Number(user.id), canManage: false, canManageAccounts: false, callers: [], settingsVersion: 1 };
}

export function poolScope(context, task) {
  if (!task?.assigneeAvailable || !task.inCurrentQuery || task.assigneeId !== Number(context.user.id)) throw changed();
  const key = "@pool:" + task.id;
  return { ...context, pool: task, report: { key, title: POOL_PURPOSE, revision: task.revision },
    state: { identity: { ids: [task.constituentId] }, keys: { snapshot: key },
      snapshot: { generatedAt: task.snapshotAt, headers: ["Name"] } } };
}

// Only open a ledger on explicit caller activity. Inactive, unshared internal
// keys cannot be opened as report lists or grant access to a pool constituent.
export async function openPoolCall(context, db = sql) {
  const { user, pool, origin, report } = context;
  const settings = { nameColumn: "Name", phoneColumn: "", restrictionColumn: "", instructions: "",
    deadline: getStandingsPeriods().asOf, interactionType: POOL_INTERACTION };
  const result = await db.transaction([
    db("SELECT id FROM prospect_pool WHERE id=$1 FOR UPDATE", [pool.poolId]),
    db(`INSERT INTO report_configurations(report_key,configuration_kind,title,active,visibility,specific_user_ids)
      SELECT $1,'pool_outreach',$5,FALSE,'specific_users','[]'::jsonb WHERE EXISTS(${poolAccess})
      ON CONFLICT(report_key) DO NOTHING`, [report.key, origin, user.id, report.revision, POOL_PURPOSE]),
    db(`INSERT INTO project_outreach_projects(project_key,origin,settings,updated_by)
      SELECT $1,$2,$5::jsonb,$3 FROM report_configurations WHERE report_key=$1
        AND configuration_kind='pool_outreach' AND active=FALSE AND EXISTS(${poolAccess})
      ON CONFLICT(project_key,origin) DO NOTHING`, [report.key, origin, user.id, report.revision, JSON.stringify(settings)]),
    db(`INSERT INTO project_outreach_tasks(id,project_key,origin,assignee_id,assigned_by,constituent_id,name,due_date)
      SELECT a.task_id,$1,$2,$3,COALESCE(pp.assignment_updated_by,pp.created_by,$3),a.nxt_id,a.prospect_name,a.assigned_local::date
        FROM (${poolAssignmentSql}) a JOIN prospect_pool pp ON pp.id=a.id
        WHERE a.task_id=$5::uuid AND EXISTS(${poolAccess})
        AND EXISTS(SELECT 1 FROM project_outreach_projects WHERE project_key=$1 AND origin=$2)
      ON CONFLICT(id) DO NOTHING`, [report.key, origin, user.id, report.revision, pool.id]),
    db(`SELECT id FROM project_outreach_tasks WHERE project_key=$1 AND origin=$2 AND assignee_id=$3
      AND id=$5::uuid AND constituent_id=$6 AND EXISTS(${poolAccess})`,
      [report.key, origin, user.id, report.revision, pool.id, pool.constituentId]),
  ]);
  if (!result.at(-1)?.length) throw changed();
}
