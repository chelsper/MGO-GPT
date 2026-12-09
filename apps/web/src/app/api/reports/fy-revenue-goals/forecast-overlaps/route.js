import { requireRevenueContext, revenueHeaders as headers, readRevenueCommand } from "@/app/api/utils/fyRevenueContext";
import { saveForecastOverlap } from "@/app/api/utils/revenueForecastOverlaps";
import { revenueError } from "@/utils/fyRevenueGoals";
import { isAdminRole } from "@/utils/workspaceRoles";

export const dynamic = "force-dynamic";
export async function POST(request) {
  try {
    const { user } = await requireRevenueContext(true);
    if (!isAdminRole(user.role)) throw revenueError("Only administrators can change forecast overlap adjustments.", 403);
    if (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site")
      throw revenueError("Open the overlap form in this app before saving.", 403);
    const { body } = await readRevenueCommand(request, ["save", "archive"]);
    return Response.json({ goal: await saveForecastOverlap({ ...body, user }) }, { headers });
  } catch (error) {
    return Response.json({ error: error.revenueSafe ? error.message : "The overlap save could not be confirmed. Reload saved totals before trying again." },
      { status: error.revenueSafe ? error.status : 503, headers });
  }
}
