import { inspectSamePeriodQuery, readSamePeriodState, refreshSamePeriod } from "@/app/api/utils/fySamePeriod";
import { publicRevenueState, revenueTransport } from "@/app/api/utils/fyRevenueGoals";
import { requireRevenueContext, revenueHeaders as headers, revenueFailure, readRevenueCommand } from "@/app/api/utils/fyRevenueContext";
import { SAME_PERIOD_SOURCES, validateSamePeriodSource } from "@/utils/fySamePeriod";
import { revenueError } from "@/utils/fyRevenueGoals";

export const maxDuration = 300;
export const dynamic = "force-dynamic";
function sourceKind(request) {
  const kind = new URL(request.url).pathname.split("/").filter(Boolean).at(-1);
  if (!Object.hasOwn(SAME_PERIOD_SOURCES, kind)) throw revenueError("Unknown comparison source.", 404);
  return kind;
}
export async function GET(request) {
  try {
    const { canManage } = await requireRevenueContext();
    return Response.json({ ...publicRevenueState(await readSamePeriodState(sourceKind(request))), canManage }, { headers });
  } catch (error) { return revenueFailure(error); }
}
export async function POST(request) {
  try {
    const { user, canManage } = await requireRevenueContext(true), kind = sourceKind(request);
    const { body, origin } = await readRevenueCommand(request);
    if (body.operation === "fields") {
      const transport = await revenueTransport(origin, SAME_PERIOD_SOURCES[kind].queryId);
      return Response.json(inspectSamePeriodQuery(kind, await transport.metadata()), { headers });
    }
    const input = validateSamePeriodSource(kind, body.input);
    const state = await refreshSamePeriod({ kind, input, revision: body.revision, user, transport: await revenueTransport(origin, SAME_PERIOD_SOURCES[kind].queryId) });
    return Response.json({ ...publicRevenueState(state), canManage }, { headers });
  } catch (error) { return revenueFailure(error); }
}
