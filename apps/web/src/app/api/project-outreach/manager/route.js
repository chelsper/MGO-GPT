import { listContext, listResponse, listFailure, requireListSameOrigin } from "@/app/api/utils/constituentListContext";
import { listError, validListKey } from "@/app/api/utils/listConfigurations";
import { poolWorkspace } from "@/app/api/utils/poolCallAssignments";
import { canManageWorkspaceRole } from "@/utils/workspaceRoles";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { readOutreachManagement } from "@/app/api/utils/outreachManagement";
import { createProjectOutreachStore } from "@/app/api/utils/projectOutreachStore";
import { projectTagSnapshot } from "@/app/api/utils/projectProspectingTags";
import { validActionDate } from "@/utils/actionEntryOptions";

async function manager(request) {
  const context = await poolWorkspace(request, true);
  if (!canManageWorkspaceRole(context.user.role))
    throw listError("Team outreach is available to managers in their own workspace.",403);
  return context;
}

export async function GET(request) {
  try {
    const { user,origin } = await manager(request);
    const data = await readOutreachManagement({ userId:Number(user.id), origin, today:getStandingsPeriods().asOf });
    const current = await manager(request);
    if (Number(current.user.id) !== Number(user.id)) throw listError("Please reopen team outreach.",403);
    return listResponse(data);
  } catch (error) { return listFailure(error); }
}

const fields = ["project","revision","settingsVersion","snapshotAt","people","assigneeId","dueDate","confirm"];
export async function POST(request) {
  try {
    requireListSameOrigin(request);
    if (request.headers.get("origin") !== new URL(request.url).origin ||
        !request.headers.get("content-type")?.startsWith("application/json"))
      throw listError("Open team outreach before assigning calls.",403);
    const { user } = await manager(request);
    const text = await request.text();
    if (text.length > 20000) throw listError("Select up to 100 people.",413);
    let body;
    try { body = JSON.parse(text); } catch { throw listError("Check the selected assignments."); }
    if (!body || Object.keys(body).some(key => !fields.includes(key)) ||
        !validListKey(body.project) || body.confirm !== true || !validActionDate(body.dueDate) ||
        body.dueDate < getStandingsPeriods().asOf)
      throw listError("Review the project, caller and due date before saving.");
    const context = await listContext(request,body.project);
    if (Number(context.user.id) !== Number(user.id) || !canManageWorkspaceRole(context.user.role))
      throw listError("Please reopen team outreach.",403);
    if (context.report.revision !== body.revision) throw listError("Reload team outreach before assigning.",409);
    const state = await projectTagSnapshot(context);
    const result = await createProjectOutreachStore().assign({ ...context,teamAssignment:true },state,body);
    return listResponse({changed:Number(result.changed)});
  } catch (error) { return listFailure(error); }
}
