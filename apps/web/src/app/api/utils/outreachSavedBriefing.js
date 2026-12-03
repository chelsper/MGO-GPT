import sql from "./sql";
import { withPortfolioGivingSnapshot } from "./portfolioGivingSnapshots";
import { readProspectPledgeStatus } from "./prospectPledgeStatus";
import { prospectActivityCacheKey } from "./prospectActivityCacheKey";
import { savedPortfolioActivity } from "@/utils/portfolioActivity";
import { buildDonorBriefing } from "@/utils/donorBriefing";

// Called only after assignment and workspace authorization. No NXT calls or
// refresh scheduling: the same saved sources used by the portfolio, one person.
export async function readOutreachSavedBriefing({ workspaceUserId, authUserId, constituentId, name, origin, now = new Date() }) {
  let incomplete = false;
  async function optional(read, fallback) {
    try { return await read(); } catch { incomplete = true; return fallback; }
  }
  const summaries = await optional(() => sql`
    SELECT summary_payload AS payload, last_refreshed_at AS updated_at
    FROM portfolio_constituent_snapshots
    WHERE workspace_user_id = ${workspaceUserId} AND constituent_id = ${constituentId}
    UNION ALL
    SELECT payload, updated_at FROM blackbaud_constituent_summary_cache
    WHERE workspace_user_id = ${workspaceUserId} AND auth_user_id = ${authUserId}
      AND constituent_id = ${constituentId} AND cache_key LIKE 'constituent-summary-v4|%|full'
    ORDER BY updated_at DESC NULLS LAST LIMIT 20
  `, []);
  const valid = summaries.filter(row => {
    const ids = [row.payload?.constituentId, row.payload?.mapped?.constituent?.id].filter(id => id != null);
    const checked = Date.parse(row.payload?.summaryRefreshedAt || row.updated_at);
    return ids.length && ids.every(id => String(id) === constituentId) && Number.isFinite(checked) && checked <= now.getTime();
  }).map(row => ({ ...row.payload, summaryRefreshedAt: row.payload.summaryRefreshedAt || row.updated_at }))
    .sort((a, b) => Date.parse(b.summaryRefreshedAt) - Date.parse(a.summaryRefreshedAt));
  const summary = await optional(() => withPortfolioGivingSnapshot(workspaceUserId, constituentId,
    valid[0] || { constituentId, mapped: {} }), valid[0]);
  const keys = Object.fromEntries(["gift", "action"].map(kind => [kind, prospectActivityCacheKey(origin, constituentId, kind)]));
  const rows = await optional(() => sql`
    SELECT kind, TRUE AS bound, jsonb_build_object('version', 1, 'id', record_id,
      'date', activity_date, 'checkedAt', checked_at, 'details', activity_details) AS activity
    FROM portfolio_activity_snapshots
    WHERE workspace_user_id = ${workspaceUserId} AND origin = ${origin}
      AND constituent_id = ${constituentId} AND kind IN ('gift', 'action') AND checked_at IS NOT NULL
    UNION ALL
    SELECT CASE WHEN cache_key = ${keys.gift} THEN 'gift' ELSE 'action' END, FALSE,
      jsonb_build_object('version', payload -> 'version', 'id', payload #> '{data,id}',
        'date', payload #> '{data,date}', 'checkedAt', payload -> 'fetchedAt',
        'amount', payload #> '{data,amount}', 'summary', payload #> '{data,summary}')
    FROM blackbaud_constituent_summary_cache
    WHERE workspace_user_id = ${workspaceUserId} AND auth_user_id = ${authUserId}
      AND constituent_id = ${constituentId} AND cache_key = ANY(${Object.values(keys)})
  `, []);
  const activity = {}, activityCheckedAt = {};
  rows.sort((a, b) => Date.parse(b.activity?.checkedAt) - Date.parse(a.activity?.checkedAt) || Number(b.bound) - Number(a.bound));
  for (const row of rows) {
    const value = row.activity, checked = Date.parse(value?.checkedAt);
    if (!["gift", "action"].includes(row.kind) || value?.version !== 1 || !Number.isFinite(checked) || checked > now.getTime() ||
        activityCheckedAt[row.kind]) continue;
    const empty = value.id === null && value.date === null;
    const saved = savedPortfolioActivity(value, row.kind, { now, requireBoundDetails: row.bound });
    if (!empty && !saved) continue;
    activityCheckedAt[row.kind] = new Date(checked).toISOString();
    activity[row.kind] = saved;
  }
  const pledges = await optional(() => readProspectPledgeStatus({ workspaceUserId, origin }), {});
  return {
    sections: buildDonorBriefing({ constituentId, name, summary, activity,
      pledgeStatus: pledges.byConstituentId?.[constituentId], pledgeIncomplete: pledges.incomplete, now }),
    activityCheckedAt, incomplete,
  };
}
