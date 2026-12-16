import { outreachPeople, outreachPledgeContext, validateOutreachSettings } from "@/utils/projectOutreach";
import { outreachBriefings } from "@/utils/outreachBriefing";
import { projectIdentity } from "@/utils/projectProspecting";
import { listError } from "./listConfigurations";

// Send only the caller's cards, never the entire saved query or manager roster.
export function assignedCallCards(report, snapshot, saved) {
  const source = report.dataConfiguration;
  const { settings, viewerId, today, canRecord, workspace, revision, snapshotAt, settingsVersion } = saved;
  if (!snapshot || projectIdentity(snapshot, source).error || validateOutreachSettings(settings, snapshot.headers))
    throw listError("This call list needs review by Advancement Services.", 409);
  const people = new Map(outreachPeople(snapshot, source, settings, saved.manualPeople)
    .map(person => [person.constituentId, person]));
  const pledges = outreachPledgeContext(snapshot, source, settings, today);
  const briefings = outreachBriefings(snapshot, source, today);
  const tasks = saved.tasks.filter(t => (!t.removed && t.assigneeId === viewerId) ||
    t.events.some(e => e.actorId === viewerId && e.state !== "confirmed")).map(task => {
    const person = people.get(task.constituentId);
    return { ...task, overlap: saved.overlaps?.find(item => item.constituent_id === task.constituentId),
      person: person && task.assigneeId === viewerId ? { ...person,
      pledgeContext: pledges.get(task.constituentId), briefing: briefings.get(task.constituentId) } : null };
  });
  return { tasks, settings, viewerId, today, canRecord, workspace, revision, snapshotAt, settingsVersion };
}
