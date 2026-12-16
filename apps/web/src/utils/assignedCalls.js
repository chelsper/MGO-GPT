import { POOL_CALLS, POOL_INTERACTION, POOL_PURPOSE } from "./poolCalls";
import { requestProjectOutreach } from "./projectOutreachRequest";
import { validActionDate } from "./actionEntryOptions";

const listEndpoint = key => "/api/reports/lists/" + encodeURIComponent(key) + "/outreach";
const pool = { key: POOL_CALLS, title: POOL_PURPOSE };
const unavailable = () => new Error("Reload My Tasks to see your current calls.");

async function readSource(source, workspace, signal) {
  const { key, title } = source;
  const isPool = key === POOL_CALLS;
  const url = isPool ? listEndpoint(key) : workspace.readOnly
    ? `/api/project-outreach/${encodeURIComponent(key)}/preview?workspaceId=${workspace.id}&cards=1`
    : listEndpoint(key) + "?cards=1";
  const data = await requestProjectOutreach(url, { signal });
  if (data.viewerId !== workspace.id || data.canRecord !== !workspace.readOnly ||
      ((workspace.readOnly || isPool) &&
       (data.workspace?.id !== workspace.id || data.workspace?.readOnly !== workspace.readOnly)) ||
      !validActionDate(data.today) || !Array.isArray(data.tasks) || !Number.isInteger(data.settingsVersion) ||
      (!isPool && (!data.settings || !data.revision || !data.snapshotAt))) throw unavailable();
  const settings = isPool ? { interactionType: POOL_INTERACTION, instructions:
    "Learn about their interest in JU. Record the call, then update qualification separately if needed." } : data.settings;
  return { key, title, settings, today: data.today, tasks: data.tasks.map(task => {
    if (!task.id || !Array.isArray(task.events) ||
        (task.assigneeId !== workspace.id && !task.events.some(e => e.actorId === workspace.id && e.state !== "confirmed")))
      throw unavailable();
    const person = isPool ? { phones: task.phone ? [task.phone] : [], emails: task.email ? [task.email] : [] } : task.person;
    return { ...task, person: { phones: [], alternatePhones: [], emails: [], restrictions: [],
        ...person, name: task.name, constituentId: task.constituentId },
      source: { key, title, settings, settingsVersion: data.settingsVersion,
        revision: isPool ? task.revision : data.revision, snapshotAt: isPool ? task.snapshotAt : data.snapshotAt } };
  }) };
}

// Keep task IDs, contacts, saved generations and permissions tied to their
// original source even when two cards are for the very same constituent.
export async function loadAssignedCalls({ projects, workspace }, signal, previous = null, changedKey = null) {
  const lists = [], missing = [];
  for (const source of [pool, ...projects]) {
    if (signal.aborted) throw unavailable();
    const cached = previous?.lists.find(list => list.key === source.key);
    if (cached && changedKey && changedKey !== source.key) { lists.push(cached); continue; }
    try {
      lists.push(await readSource(source, workspace, signal));
    } catch (e) {
      if (signal.aborted || e.status === 401 || changedKey === source.key) throw e;
      missing.push(source.title);
    }
  }
  if (!lists.length) throw unavailable();
  const today = lists.find(list => list.key === changedKey)?.today || lists[0].today;
  if (lists.some(list => list.today !== today)) {
    if (changedKey) return loadAssignedCalls({ projects, workspace }, signal);
    throw unavailable();
  }
  const rows = lists.flatMap(list => list.tasks);
  const open = new Map();
  for (const task of rows) {
    if (!task.constituentId || task.removed || task.stage === "complete") continue;
    open.set(task.constituentId, (open.get(task.constituentId) || 0) + 1);
  }
  const tasks = rows.map(task => ({ ...task,
    alsoAssigned: (open.get(task.constituentId) || 0) > (task.stage === "complete" ? 0 : 1) }));
  if (new Set(tasks.map(t => t.id)).size !== tasks.length) throw unavailable();
  return { lists, missing, tasks, workspace, viewerId: workspace.id, canRecord: !workspace.readOnly,
    today, canManage: false, canManageAccounts: false, settings: {}, callers: [] };
}

export function assignedTask(saved, body) {
  const id = body.result?.taskId || body.taskId;
  const task = saved.tasks.find(t => id ? t.id === id : t.events.some(e => e.id === body.eventId));
  if (!saved.canRecord || saved.workspace.readOnly || !task?.source) throw unavailable();
  return task;
}

export function postAssignedCall(saved, task, body, signal) {
  if (!saved.canRecord || saved.workspace.readOnly || !task?.source || !saved.tasks.includes(task)) throw unavailable();
  const { key, revision, settingsVersion, snapshotAt } = task.source;
  const endpoint = listEndpoint(key) + (key === POOL_CALLS ? "?assignment=" + encodeURIComponent(task.id) : "");
  const scope = ["submit", "verify"].includes(body.operation) ? {} : { settingsVersion, snapshotAt };
  return requestProjectOutreach(endpoint, { method: "POST", signal, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, ...scope, revision }) });
}
