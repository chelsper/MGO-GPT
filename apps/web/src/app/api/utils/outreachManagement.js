import sql from "./sql";
import { poolAssignmentSql } from "./poolCallAssignments";
import { listError } from "./listConfigurations";
import { listSnapshotKeys } from "./constituentListRefresh";
import { projectIdentity } from "@/utils/projectProspecting";
import { outreachPeople, validateOutreachSettings } from "@/utils/projectOutreach";
import { POOL_CALLS } from "@/utils/poolCalls";
import { canManageWorkspaceRole, isMgoRole } from "@/utils/workspaceRoles";

const manager = `EXISTS (SELECT 1 FROM users m WHERE m.id=$1::bigint AND m.active
  AND regexp_split_to_array(lower(trim(m.role)), '\\s*,\\s*') && ARRAY['admin','advancement_services','reviewer','advancement_admin'])`;
const shared = `${manager} AND r.active AND r.configuration_kind='constituent_list'
  AND r.visibility='specific_users' AND r.specific_user_ids @> jsonb_build_array($1::bigint)
  AND r.data_configuration->>'section'='project-prospecting'`;

// One result per assignment, not per attempt. A newer confirmed event cannot
// hide an earlier draft or an NXT save still awaiting verification.
const latest = `LEFT JOIN LATERAL (
  SELECT result->>'actionDate' AS day, result->>'outcome' AS outcome, state
  FROM project_outreach_events WHERE task_id=t.id ORDER BY created_at DESC,id DESC LIMIT 1
) e ON TRUE`;
const activity = `t.stage, t.no_action_needed->>'reason' AS reason, e.day, e.outcome, e.state,
  EXISTS(SELECT 1 FROM project_outreach_events WHERE task_id=t.id AND state='draft') AS draft,
  EXISTS(SELECT 1 FROM project_outreach_events WHERE task_id=t.id AND state IN ('processing','review')) AS pending`;

function taskFields(t) {
  const caller = t.caller_id == null ? null : Number(t.caller_id);
  return {
    caller, callerName: caller ? t.caller_name || "Former caller" : "Unassigned",
    stage: t.stage || "not_started", due: t.due || null, reason: t.reason,
    outcome: t.outcome, date: t.day, state: t.state, pending: t.pending, draft: t.draft,
  };
}

function poolRow(row) {
  const fields = taskFields(row);
  const hold = row.needs_contact_info ? "Contact details requested"
    : row.solicitor_requested ? "Portfolio assignment under review"
    : !row.linked ? "Check NXT record"
    : fields.caller && !row.caller_active ? "Check caller access"
    : row.qualification && row.qualification_state !== "success" ? "Check qualification in NXT" : "";
  return { ...fields, id: "pool:" + row.id, poolId: String(row.id), source: POOL_CALLS,
    name: row.prospect_name, qualification: row.qualification, hold };
}

function projectRows(project, snapshot, tasks, callers) {
  const dataConfiguration = project.data_configuration;
  const identity = projectIdentity(snapshot, dataConfiguration);
  const usable = snapshot?.generatedAt && !identity.error && !validateOutreachSettings(project.settings, snapshot.headers);
  const people = new Map((usable ? outreachPeople(snapshot, dataConfiguration, project.settings,
    tasks.filter(t => t.manual_person && !t.removed).map(t => t.manual_person)) : [])
    .map(person => [person.constituentId, person.name]));
  const source = project.report_key;
  const list = { key:source, title:project.title, revision:project.revision,
    settingsVersion:Number(project.settings_version), snapshotAt:snapshot?.generatedAt,
    deadline:project.settings?.deadline, callers, needsReview:!usable || identity.invalidRows > 0 };
  const rows = [];
  for (const t of tasks) {
    const name = people.get(t.constituent_id);
    people.delete(t.constituent_id);
    if (t.removed) continue;
    const fields = taskFields(t);
    const hold = !name ? "Check list membership"
      : !callers.some(c => c.id === fields.caller) ? "Check caller access" : "";
    rows.push({ ...fields, id:t.id, source, name:name || t.name, hold,
      version:Number(t.version), constituentId:t.constituent_id,
      assignable:!!name && !t.state && t.stage === "not_started" && !t.draft && !t.pending });
  }
  for (const [constituentId,name] of people) rows.push({
    id:source + ":" + constituentId, source, name, constituentId, caller:null,
    callerName:"Unassigned", version:0, assignable:true,
  });
  return { list, rows };
}

export async function readOutreachManagement({ userId, origin, today }, db = sql) {
  const values = [userId,origin];
  const projects = await db(`SELECT r.report_key,r.title,r.updated_at::text AS revision,r.data_configuration,
      p.settings,p.revision AS settings_version
    FROM report_configurations r JOIN project_outreach_projects p ON p.project_key=r.report_key AND p.origin=$2
    WHERE ${shared} ORDER BY r.title,r.report_key`, values);
  const keys = projects.map(project => listSnapshotKeys({key:project.report_key,dataConfiguration:project.data_configuration},origin).snapshot);
  const [access, snapshots, users, tasks, pool] = await db.transaction([
    db(`SELECT r.report_key,r.updated_at::text AS revision,p.revision AS settings_version
      FROM report_configurations r JOIN project_outreach_projects p ON p.project_key=r.report_key AND p.origin=$2
      WHERE ${shared} ORDER BY r.title,r.report_key`, values),
    db("SELECT report_key,payload FROM report_snapshots_cache WHERE report_key=ANY($1::text[])", [keys]),
    db(`SELECT r.report_key,u.id,u.name,u.role FROM report_configurations r
      JOIN users u ON u.active AND r.specific_user_ids @> jsonb_build_array(u.id)
      WHERE ${shared} AND r.report_key=ANY($2::text[]) ORDER BY u.name,u.id`, [userId,projects.map(p => p.report_key)]),
    db(`SELECT t.project_key,t.id,t.constituent_id,t.name,t.due_date::text AS due,t.revision AS version,
        t.assignee_id AS caller_id,u.name AS caller_name,t.removed,t.manual_person,${activity}
      FROM project_outreach_tasks t JOIN report_configurations r ON r.report_key=t.project_key
      JOIN users u ON u.id=t.assignee_id ${latest}
      WHERE t.origin=$2 AND ${shared}`, values),
    db(`SELECT a.id,a.prospect_name,a.assigned_user_id AS caller_id,u.name AS caller_name,
        (u.active AND regexp_split_to_array(lower(trim(u.role)), '\\s*,\\s*') &&
          ARRAY['admin','advancement_services','reviewer','advancement_admin','mgo']) AS caller_active,
        a.needs_contact_info,a.solicitor_requested,a.nxt_id ~ '^[1-9][0-9]{0,18}$' AS linked,
        a.mgogpt_disposition_value AS qualification,a.mgogpt_disposition_sync_state AS qualification_state,
        CASE WHEN t.stage='follow_up' THEN t.due_date::text END AS due,${activity}
      FROM (
        SELECT id,prospect_name,assigned_user_id,needs_contact_info,solicitor_requested,nxt_id,
          mgogpt_disposition_value,mgogpt_disposition_sync_state,task_id FROM (${poolAssignmentSql}) active_pool
        UNION ALL
        SELECT id,prospect_name,NULL::bigint,needs_contact_info,solicitor_requested,blackbaud_constituent_id,
          mgogpt_disposition_value,mgogpt_disposition_sync_state,NULL::uuid FROM prospect_pool
          WHERE assignment_status='pending' AND assigned_user_id IS NULL
          AND lower(trim(COALESCE(solicitor_assignment_sync_state,'')))<>'success'
      ) a LEFT JOIN users u ON u.id=a.assigned_user_id
      LEFT JOIN project_outreach_tasks t ON t.id=a.task_id AND t.origin=$2
        AND t.project_key='@pool:'||a.task_id::text AND t.assignee_id=a.assigned_user_id AND t.constituent_id=a.nxt_id
      ${latest} WHERE ${manager}`, values),
  ], { isolationLevel:"RepeatableRead", readOnly:true });
  if (access.length !== projects.length || access.some((r,i) => r.report_key !== projects[i].report_key ||
      r.revision !== projects[i].revision || Number(r.settings_version) !== Number(projects[i].settings_version)))
    throw listError("Your lists have changed. Reload team outreach.",409);
  const lists = [{key:POOL_CALLS,title:"Prospect Pool"}], rows = pool.map(poolRow);
  for (const [index,p] of projects.entries()) {
    const callers = users.filter(u => u.report_key === p.report_key && (isMgoRole(u.role) || canManageWorkspaceRole(u.role)))
      .map(u => ({id:Number(u.id), name:u.name || "Team member"}));
    const group = projectRows(p, snapshots.find(s => s.report_key === keys[index])?.payload,
      tasks.filter(t => t.project_key === p.report_key), callers);
    lists.push(group.list);
    rows.push(...group.rows);
  }
  return { lists, rows, today, checkedAt:new Date().toISOString() };
}
