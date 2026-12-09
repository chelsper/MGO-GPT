import { readContingencyFunding, saveContingencyFunding } from "@/app/api/utils/fyRevenueContingency";
import { requireRevenueContext, revenueHeaders as headers, readRevenueCommand } from "@/app/api/utils/fyRevenueContext";
import { revenueError } from "@/utils/fyRevenueGoals";

export const dynamic = "force-dynamic";
const failure = error => Response.json({ error: error.revenueSafe ? error.message :
  "Contingency funding could not be loaded or saved. Reload saved entries to check whether your last change was saved." },
{ status: error.revenueSafe ? error.status : 503, headers });
export async function GET() {
  try {
    const { canManage } = await requireRevenueContext();
    return Response.json({ contingency: await readContingencyFunding(), canManage }, { headers });
  } catch (error) { return failure(error); }
}
export async function POST(request) {
  try {
    const { user, canManage } = await requireRevenueContext(true);
    if (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site")
      throw revenueError("Open the contingency form in this app before saving.", 403);
    const { body } = await readRevenueCommand(request, ["save", "archive", "restore"]);
    return Response.json({ contingency: await saveContingencyFunding({ ...body, user }), canManage }, { headers });
  } catch (error) { return failure(error); }
}
