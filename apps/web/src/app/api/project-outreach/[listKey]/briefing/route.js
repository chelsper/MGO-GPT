import { outreachWorkspace } from "@/app/api/utils/outreachWorkspace";
import { listContext, listResponse, listFailure } from "@/app/api/utils/constituentListContext";
import { getListRecord, serializeList, listError } from "@/app/api/utils/listConfigurations";
import { projectTagSnapshot } from "@/app/api/utils/projectProspectingTags";
import { createProjectOutreachStore } from "@/app/api/utils/projectOutreachStore";
import { readOutreachSavedBriefing } from "@/app/api/utils/outreachSavedBriefing";
import { outreachUuid } from "@/utils/projectOutreach";
import { poolWorkspace, poolScope, poolCalls } from "@/app/api/utils/poolCallAssignments";
import { POOL_CALLS } from "@/utils/poolCalls";

const store = createProjectOutreachStore();

async function authorizedAssignment(request, listKey, query) {
  if (listKey === POOL_CALLS) {
    const source = await poolWorkspace(request);
    const { workspace } = source;
    const saved = await poolCalls(source, undefined, query.get("taskId"));
    const task = saved.tasks[0];
    const context = poolScope(source, task);
    if ((query.get("workspaceId") || "") !== (workspace.isActing ? String(workspace.workspaceUser.id) : "") ||
        query.get("revision") !== task.revision || query.get("snapshotAt") !== task.snapshotAt ||
        query.get("version") !== String(task.version) || query.get("settingsVersion") !== "1")
      throw listError("This assignment changed. Reload My Tasks.", 409);
    return { workspace, task, context, saved: { ...saved, snapshotAt: task.snapshotAt } };
  }
  const workspace = await outreachWorkspace(request);
  if ((query.get("workspaceId") || "") !== (workspace.isActing ? String(workspace.workspaceUser.id) : ""))
    throw listError("The workspace changed. Return to My Tasks to reload it.", 409);
  const viewer = await listContext(request, listKey);
  const record = await getListRecord(listKey);
  const report = record && serializeList(record, workspace.workspaceUser);
  if (!report?.canView || record.visibility !== "specific_users" || Number(viewer.user.id) !== Number(workspace.sessionUser.id))
    throw listError("This project is not shared with both accounts.", 403);
  if (report.revision !== viewer.report.revision || report.revision !== query.get("revision"))
    throw listError("Project settings changed. Reload My Tasks.", 409);
  const context = { ...viewer, user: workspace.workspaceUser, report };
  const state = await projectTagSnapshot(context);
  const saved = await store.read(context, state);
  const task = saved.tasks.find(item => item.id === query.get("taskId"));
  if (!task || task.assigneeId !== Number(workspace.workspaceUser.id) || task.removed || !task.inCurrentQuery || !task.assigneeAvailable)
    throw listError("This assignment is no longer available in this workspace.", 403);
  if (String(task.version) !== query.get("version") || String(saved.settingsVersion) !== query.get("settingsVersion") ||
      saved.snapshotAt !== query.get("snapshotAt")) throw listError("This assignment changed. Reload My Tasks.", 409);
  return { workspace, task, context, saved };
}

export async function GET(request, { params }) {
  try {
    const query = new URL(request.url).searchParams;
    if (!outreachUuid(query.get("taskId")) || !query.get("revision") ||
        [...query.keys()].some(key => !["taskId", "version", "revision", "settingsVersion", "snapshotAt", "workspaceId"].includes(key)))
      throw listError("Open an assignment to read its donor briefing.", 400);
    const { workspace, task, context, saved } = await authorizedAssignment(request, params.listKey, query);
    const result = await readOutreachSavedBriefing({ workspaceUserId: workspace.workspaceUser.id,
      authUserId: workspace.sessionUser.id, constituentId: task.constituentId, name: task.name, origin: context.origin });
    // Sharing, assignment ownership and saved versions must still match after reads.
    const current = await authorizedAssignment(request, params.listKey, query);
    if (current.task.constituentId !== task.constituentId || current.workspace.sessionUser.id !== workspace.sessionUser.id ||
        current.workspace.workspaceUser.id !== workspace.workspaceUser.id)
      throw listError("This assignment changed. Reload My Tasks.", 409);
    return listResponse({ ...result, taskId: task.id, constituentId: task.constituentId, version: task.version,
      workspaceUserId: Number(workspace.workspaceUser.id), revision: context.report.revision,
      settingsVersion: saved.settingsVersion, snapshotAt: saved.snapshotAt });
  } catch (error) { return listFailure(error); }
}
