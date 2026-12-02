import sql from "./sql";
import { revenueError } from "@/utils/fyRevenueGoals";

export const PIPELINE_ROW_LIMIT = 20000;
export async function readSavedPipelineRows(db = sql) {
  const rows = await db`
    SELECT po.id, po.title, po.current_stage, po.opportunity_status,
      po.estimated_amount, po.closed_amount, po.expected_date, po.close_date,
      po.blackbaud_opportunity_id, po.shared_opportunity_key, po.joint_mgo_user_ids,
      po.updated_at, po.nxt_checked_at, po.pipeline_change_id,
      p.user_id, p.status AS prospect_status, p.prospect_name,
      COALESCE(NULLIF(BTRIM(p.blackbaud_constituent_id), ''), c.blackbaud_constituent_id) AS blackbaud_constituent_id,
      c.name AS constituent_name
    FROM prospect_opportunities po
    INNER JOIN prospects p ON p.id = po.prospect_id
    LEFT JOIN constituents c ON c.id = COALESCE(po.constituent_id, p.constituent_id)
    ORDER BY po.id LIMIT ${PIPELINE_ROW_LIMIT + 1}
  `;
  if (rows.length > PIPELINE_ROW_LIMIT) throw revenueError("This pipeline exceeds the supported report size. No partial totals are shown.", 422);
  return rows;
}
