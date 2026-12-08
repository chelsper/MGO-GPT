import { readOpportunityInstallments, saveOpportunityInstallment, excludeOpportunityInstallment } from "@/app/api/utils/opportunityInstallments";
import { requireRevenueContext, revenueHeaders as headers, readRevenueCommand } from "@/app/api/utils/fyRevenueContext";
import { getReportAccessForUser } from "@/app/api/utils/reportAccess";
import { PIPELINE_REPORT_KEY, validOpportunityPlanningReference } from "@/utils/pipelineReport";
import { revenueError } from "@/utils/fyRevenueGoals";

export const dynamic = "force-dynamic";
const failure = error => Response.json({ error: error.revenueSafe ? error.message :
  "Expected opportunity installments are unavailable. Reload saved details before trying to save again." },
{ status: error.revenueSafe ? error.status : 503, headers });
async function requireEditor(user) {
  if (!(await getReportAccessForUser(PIPELINE_REPORT_KEY, user)).canView) throw revenueError("The Opportunity Pipeline has not been shared with you.", 403);
}
export async function GET(request) {
  try {
    const opportunityId = new URL(request.url).searchParams.get("opportunityId");
    if (opportunityId !== null && !validOpportunityPlanningReference(opportunityId)) throw revenueError("Invalid opportunity reference.");
    const { user, canManage } = await requireRevenueContext(Boolean(opportunityId));
    if (opportunityId) await requireEditor(user);
    const forecast = await readOpportunityInstallments({ opportunityId });
    // Shared dashboard readers see approved rows, not private planning drafts or audit history.
    if (!canManage) forecast.history = [];
    return Response.json({ forecast, canManage }, { headers });
  } catch (error) { return failure(error); }
}
export async function POST(request) {
  try {
    const { user, canManage } = await requireRevenueContext(true);
    await requireEditor(user);
    if (request.headers.get("origin") !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site")
      throw revenueError("Open this form in the app before saving.", 403);
    const { body } = await readRevenueCommand(request, ["save", "exclude"]);
    const save = body.operation === "exclude" ? excludeOpportunityInstallment : saveOpportunityInstallment;
    return Response.json({ forecast: await save({ ...body, user }), canManage }, { headers });
  } catch (error) { return failure(error); }
}
