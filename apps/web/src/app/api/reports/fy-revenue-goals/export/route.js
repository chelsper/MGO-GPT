import { requireRevenueContext, revenueHeaders as headers, revenueFailure } from "@/app/api/utils/fyRevenueContext";
import { readRevenueState, publicRevenueState } from "@/app/api/utils/fyRevenueGoals";
import { readManualGoalConfig } from "@/app/api/utils/fyRevenueAdjustments";
import { readDashboardSavings } from "@/app/api/utils/fyRevenueSavings";
import { readDashboardContingency } from "@/app/api/utils/fyRevenueContingency";
import { readBudgetCashState } from "@/app/api/utils/fyBudgetCash";
import { readBudgetPledgeState, publicBudgetPledgeState } from "@/app/api/utils/fyBudgetPledges";
import { readOpportunityInstallments } from "@/app/api/utils/opportunityInstallments";
import { readSamePeriodStates } from "@/app/api/utils/fySamePeriod";
import { revenueGoalWorkbook } from "@/app/api/utils/revenueGoalWorkbook";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET() {
  try {
    await requireRevenueContext();
    const data = { ...publicRevenueState(await readRevenueState()), goal: await readManualGoalConfig(), ...await readDashboardSavings(), ...await readDashboardContingency() };
    const cashData = publicRevenueState(await readBudgetCashState());
    const pledgeData = publicBudgetPledgeState(await readBudgetPledgeState(), { exportAll: true });
    const opportunityForecast = await readOpportunityInstallments();
    const samePeriodData = await readSamePeriodStates();
    const result = await revenueGoalWorkbook({ data, cashData, pledgeData, opportunityForecast, samePeriodData });
    return new Response(result.bytes, { headers: { ...headers,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${result.filename}"`, "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return revenueFailure(error); }
}
