import { saveRevenueGoalTargets } from "@/app/api/utils/fyRevenueAdjustments";
import { requireRevenueContext, revenueHeaders as headers, revenueFailure, readRevenueCommand } from "@/app/api/utils/fyRevenueContext";
import { isAdminRole } from "@/utils/workspaceRoles";
import { revenueError } from "@/utils/fyRevenueGoals";

export const dynamic = "force-dynamic";
export async function POST(request) {
  try {
    const { user } = await requireRevenueContext(true);
    if (!isAdminRole(user.role)) throw revenueError("Only an administrator may change the annual goals.", 403);
    if (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site")
      throw revenueError("Open goal settings in the app before saving.", 403);
    const { body } = await readRevenueCommand(request, ["save"]);
    return Response.json({ goal: await saveRevenueGoalTargets({ ...body, user }) }, { headers });
  } catch (error) { return revenueFailure(error); }
}
