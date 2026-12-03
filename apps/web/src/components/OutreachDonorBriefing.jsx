import { useEffect, useState } from "react";
import { requestProjectOutreach } from "@/utils/projectOutreachRequest";
import OutreachBriefing from "./OutreachBriefing";

export default function OutreachDonorBriefing({ reportKey, task, person, saved, active = true, practice = null }) {
  const [result, setResult] = useState(null), [retry, setRetry] = useState(0);
  const scope = { taskId: task.id, version: task.version, revision: saved.revision,
    settingsVersion: saved.settingsVersion, snapshotAt: saved.snapshotAt };
  const query = new URLSearchParams(Object.entries(scope).map(([key, value]) => [key, String(value)]));
  if (saved.workspace?.readOnly) query.set("workspaceId", String(saved.workspace.id));
  const endpoint = practice ? `practice:outreach/briefing?${query}` : `/api/project-outreach/${encodeURIComponent(reportKey)}/briefing?${query}`;
  const key = JSON.stringify([endpoint, task.constituentId, saved.viewerId]);
  useEffect(() => {
    if (!active || !task.inCurrentQuery || !task.assigneeAvailable) return;
    const controller = new AbortController();
    setResult(null);
    const request = practice ? practice.request : requestProjectOutreach;
    (async () => request(endpoint, { signal: controller.signal }))().then(data => {
      if (controller.signal.aborted) return;
      if (data.constituentId !== task.constituentId || data.workspaceUserId !== saved.viewerId ||
          Object.entries(scope).some(([field, value]) => data[field] !== value) ||
          !Array.isArray(data.sections) || data.sections.length > 8 ||
          data.sections.some(section => !["relationship", "giving", "gift", "action", "pledges", "opportunities", "next-step"].includes(section?.key) ||
            ["title", "text", "source"].some(field => typeof section[field] !== "string")) ||
          new Set(data.sections.map(section => section.key)).size !== data.sections.length ||
          typeof data.incomplete !== "boolean") throw new Error("Incomplete saved briefing");
      setResult({ key, data });
    }).catch(error => {
      if (!controller.signal.aborted && error.name !== "AbortError") setResult({ key, failed: true });
    });
    return () => controller.abort();
  }, [key, active, retry, task.inCurrentQuery, task.assigneeAvailable]);
  const current = result?.key === key ? result : null;
  return <>
    <OutreachBriefing context={person?.briefing} pledgeContext={person?.pledgeContext}
      updatedAt={saved.snapshotAt} today={saved.today} portfolio={current?.data} />
    {active && task.inCurrentQuery && task.assigneeAvailable && (!current
      ? <p role="status">Loading saved portfolio details...</p>
      : (current.failed || current.data?.incomplete) && <p role="status">
        Some saved portfolio details are unavailable. The available details are shown above.{" "}
        <button type="button" onClick={() => setRetry(value => value + 1)}>Try briefing again</button>
      </p>)}
  </>;
}
