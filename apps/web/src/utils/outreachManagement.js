import { POOL_CALLS } from "./poolCalls";
import { OUTREACH_OUTCOMES } from "./projectOutreach";

export const teamViews = {
  all: "All assignments", unassigned: "Unassigned", ready: "Ready to call",
  followup: "Follow-ups", review: "Needs attention", done: "Completed calls",
  closed: "No action needed", qualified: "Qualification only",
};

export function teamStatus(row,today) {
  if (row.pending || row.draft) return "review";
  if (row.reason) return "closed";
  if (row.stage === "complete") return "done";
  if (!row.caller) return "unassigned";
  if (row.hold || row.outcome === "contact_issue") return "review";
  if (row.stage === "follow_up") return "followup";
  if (row.qualification && !row.outcome) return "qualified";
  return "ready";
}

export function teamRows(data) {
  const titles = new Map(data.lists.map(list => [list.key,list.title]));
  const priority = ["review","followup","unassigned","ready","done","closed","qualified"];
  return data.rows.map(row => {
    const status = teamStatus(row,data.today);
    const overdue = !!row.due && row.due < data.today && ["ready","followup"].includes(status);
    const nxt = row.pending ? "NXT not confirmed" : row.draft ? "Draft, not sent to NXT"
      : row.reason ? "App only" : row.state === "confirmed" ? "Saved to NXT" : "";
    return { ...row, status, overdue, nxt, title:titles.get(row.source),
      outcomeLabel:OUTREACH_OUTCOMES[row.outcome] || "" };
  }).sort((a,b) => Number(b.overdue)-Number(a.overdue) ||
    priority.indexOf(a.status)-priority.indexOf(b.status) ||
    (a.due || "9999").localeCompare(b.due || "9999") || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function teamCounts(rows) {
  const counts = Object.fromEntries(Object.keys(teamViews).map(view => [view,0]));
  counts.overdue = 0;
  counts.reached = 0;
  for (const row of rows) {
    counts.all++;
    counts[row.status]++;
    if (row.overdue) counts.overdue++;
    if (row.outcome === "reached" && row.state === "confirmed") counts.reached++;
  }
  return counts;
}

export function assignmentBody(list, selected, assigneeId, dueDate) {
  if (!list || list.key === POOL_CALLS || !selected.length || selected.length > 100 ||
    selected.some(row => !row.assignable || row.source !== list.key) ||
    !list.callers.some(c => c.id === assigneeId)) return null;
  return { project:list.key,revision:list.revision,snapshotAt:list.snapshotAt,settingsVersion:list.settingsVersion,
    assigneeId, dueDate, confirm:true,
    people:selected.map(({constituentId,version}) => ({constituentId,version})) };
}
