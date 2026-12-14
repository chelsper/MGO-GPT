import { inspectBudgetCashQuery, readBudgetCashState, refreshBudgetCash, saveImpactAllocation, publicBudgetCashState } from "@/app/api/utils/fyBudgetCash";
import { revenueTransport } from "@/app/api/utils/fyRevenueGoals";
import { requireRevenueContext, revenueHeaders as headers, revenueFailure, readRevenueCommand } from "@/app/api/utils/fyRevenueContext";
import { BUDGET_CASH_QUERY_ID, validateBudgetCashSource } from "@/utils/fyBudgetCash";

export const maxDuration = 300;
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const { canManage } = await requireRevenueContext();
    return Response.json({ ...publicBudgetCashState(await readBudgetCashState(), canManage), canManage }, { headers });
  } catch (error) { return revenueFailure(error); }
}
export async function POST(request) {
  try {
    const { user, canManage } = await requireRevenueContext(true);
    const { body, origin } = await readRevenueCommand(request, ["fields", "refresh", "allocate-impact", "reset-impact"]);
    if (body.operation === "allocate-impact" || body.operation === "reset-impact") {
      const state = await saveImpactAllocation({ ...body, user });
      return Response.json({ ...publicBudgetCashState(state, canManage), canManage }, { headers });
    }
    if (body.operation === "fields") {
      const transport = await revenueTransport(origin, BUDGET_CASH_QUERY_ID);
      return Response.json(inspectBudgetCashQuery(await transport.metadata()), { headers });
    }
    const input = validateBudgetCashSource(body.input);
    const state = await refreshBudgetCash({ input, revision: body.revision, user, transport: await revenueTransport(origin, BUDGET_CASH_QUERY_ID) });
    return Response.json({ ...publicBudgetCashState(state, canManage), canManage }, { headers });
  } catch (error) { return revenueFailure(error); }
}
