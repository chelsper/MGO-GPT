import { readPipelineNxtSource, pipelineRefreshActor, pausePipelineNxtSource, PIPELINE_BACKGROUND_TURNS } from "@/app/api/utils/pipelineNxtSourceStore";
import { refreshPipelineNxtSource } from "@/app/api/utils/pipelineNxtSource";
import { getReportAccessForUser } from "@/app/api/utils/reportAccess";
import { PIPELINE_REPORT_KEY } from "@/utils/pipelineReport";
import { canManageWorkspaceRole } from "@/utils/workspaceRoles";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request) {
  const secret = String(process.env.CRON_SECRET || process.env.REPORT_REFRESH_CRON_SECRET || "").trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return reply({ error: "Unauthorized" }, 401);
  try {
    const state = await readPipelineNxtSource();
    const run = state.run;
    if (!state.background_enabled || !run || run.status === "complete" || run.restartRequired || run.connectionRequired ||
        (state.background_turns || 0) >= PIPELINE_BACKGROUND_TURNS || !Number.isFinite(Date.parse(run.startedAt)) ||
        Date.parse(run.startedAt) <= Date.now() - 24 * 60 * 60_000 ||
        [state.lease_until, run.retryAt, run.query?.nextPollAt].some(value => Date.parse(value || "") > Date.now())) {
      return reply({ status: "skipped" });
    }
    const actor = await pipelineRefreshActor(state.actor_id);
    if (!actor || actor.active !== true || !canManageWorkspaceRole(actor.role) ||
        !(await getReportAccessForUser(PIPELINE_REPORT_KEY, actor)).canView) {
      await pausePipelineNxtSource(state.actor_id);
      return reply({ status: "paused", reason: "Refresh owner access needs review" });
    }
    const result = await refreshPipelineNxtSource({ actor, origin: new URL(request.url).origin, action: "background" });
    // Cron logs contain counts/status only, never donor rows or connection details.
    return reply({ status: result.status, accepted: result.accepted, fetched: result.fetched,
      backgroundEnabled: result.backgroundEnabled });
  } catch {
    return reply({ status: "unavailable", reason: "Saved report retained" }, 503);
  }
}
