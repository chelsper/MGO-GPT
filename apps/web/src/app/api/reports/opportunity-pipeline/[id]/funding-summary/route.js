import { auth } from "@/auth";
import ensureAppSchema from "@/app/api/utils/ensureAppSchema";
import getOrCreateUser from "@/app/api/utils/getOrCreateUser";
import { getReportAccessForUser } from "@/app/api/utils/reportAccess";
import { PIPELINE_REPORT_KEY } from "@/utils/pipelineReport";
import { readPipelineFundingSummary } from "@/app/api/utils/pipelineFundingSummary";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request, { params }) {
  try {
    const session = await auth();
    if (!session?.user?.email) return Response.json({ error: "Unauthorized" }, { status: 401, headers });
    if (!/^[1-9]\d{0,15}$/.test(params.id)) return Response.json({ error: "Invalid opportunity ID." }, { status: 400, headers });
    await ensureAppSchema();
    const user = await getOrCreateUser(session, "admin");
    if (!user || user.active === false || !(await getReportAccessForUser(PIPELINE_REPORT_KEY, user)).canView)
      return Response.json({ error: "You do not have access to this report." }, { status: 403, headers });
    // The same organization-wide report audience may view this saved summary.
    // No NXT call, verification, or write is performed by opening it.
    return Response.json({ summary: await readPipelineFundingSummary(params.id) }, { headers });
  } catch (error) {
    if (!error?.publicMessage) console.error("Saved funding summary read failed");
    return Response.json({ error: error?.publicMessage || "Funding details could not be loaded. Try reloading the summary." },
      { status: error?.publicMessage ? error.status : 500, headers });
  }
}
