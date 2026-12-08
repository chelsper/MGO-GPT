import { auth } from "@/auth";
import getOrCreateUser from "@/app/api/utils/getOrCreateUser";
import { getReportAccessForUser } from "@/app/api/utils/reportAccess";
import { PIPELINE_REPORT_KEY } from "@/utils/pipelineReport";
import { canManageWorkspaceRole } from "@/utils/workspaceRoles";
import { refreshPipelineNxtSource } from "@/app/api/utils/pipelineNxtSource";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
const reply = (payload, status = 200) => Response.json(payload, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request) {
  try {
    const session = await auth();
    if (!session?.user?.email) return reply({ error: "Unauthorized" }, 401);
    const origin = new URL(request.url).origin;
    if (request.headers.get("sec-fetch-site") === "cross-site" || request.headers.get("origin") !== origin) {
      return reply({ error: "Use the report's Refresh from NXT button." }, 403);
    }
    const actor = await getOrCreateUser(session, "admin");
    if (!actor || actor.active === false || !canManageWorkspaceRole(actor.role) ||
        !(await getReportAccessForUser(PIPELINE_REPORT_KEY, actor)).canView) {
      return reply({ error: "Only authorized report managers can refresh the NXT source." }, 403);
    }
    if (!request.headers.get("content-type")?.includes("application/json")) return reply({ error: "JSON is required." }, 400);
    const text = await request.text();
    if (text.length > 256) return reply({ error: "Invalid refresh request." }, 400);
    let body;
    try { body = JSON.parse(text); } catch { return reply({ error: "Invalid refresh request." }, 400); }
    if (!body || !["start", "continue", "restart", "full", "query", "pause"].includes(body.action) || Object.keys(body).some(key => key !== "action")) {
      return reply({ error: "Invalid refresh request." }, 400);
    }
    return reply(await refreshPipelineNxtSource({ actor, origin, action: body.action }));
  } catch {
    console.error("Pipeline NXT source refresh failed");
    return reply({ error: "The refresh could not finish. Your saved report is still available. Reload status before resuming." }, 503);
  }
}
