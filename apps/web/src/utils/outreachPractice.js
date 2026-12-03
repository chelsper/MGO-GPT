import { validateOutreachOutcome, validateOutreachDisposition } from "./projectOutreach";
import { validateExistingActionRequest } from "./outreachExistingAction";

export const PRACTICE_LIST_KEY = "list-practice-outreach";
export const PRACTICE_ENDPOINT = "practice:outreach";
const copy = value => JSON.parse(JSON.stringify(value));
const reject = message => { throw Object.assign(new Error(message), { status: 409 }); };

// No fetch, storage, production identifiers or provider client belongs in this module.
export function createOutreachPractice(today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date())) {
  const report = { key: PRACTICE_LIST_KEY, title: "Outreach practice", revision: "practice-v1",
    dataConfiguration: { section: "project-prospecting", source: "saved_query", systemIdColumn: "System Record ID" } };
  const snapshot = { generatedAt: `${today}T12:00:00.000Z`, headers: ["System Record ID", "Name", "Phone", "Email"],
    tableRows: [["900000001", "Practice Avery", "202-555-0100", "avery@example.invalid"],
      ["900000002", "Practice Blake", "202-555-0101", "blake@example.invalid"]], total: 2 };
  const state = { revision: report.revision, snapshotAt: snapshot.generatedAt, settingsVersion: 1, viewerId: 1,
    canRecord: true, canManage: false, canManageAccounts: false, callers: [], overlaps: [], today,
    settings: { nameColumn: "Name", phoneColumn: "Phone", emailColumn: "Email", restrictionColumn: "", deadline: today,
      interactionType: "Solicitation", instructions: "Try recording an outcome, linking an example action, or choosing No action needed. All people and results here are fictional." },
    tasks: snapshot.tableRows.map((row, i) => ({ id: `${i + 1}1111111-1111-4111-8111-111111111111`, constituentId: row[0], name: row[1],
      assigneeId: 1, assigneeName: "Practice caller", assigneeAvailable: true, inCurrentQuery: true, dueDate: today,
      version: 1, stage: "not_started", events: [], guidance: { objective: "Thank them and ask about their giving plans.", talkingPoints: "Use this fictional example to learn the workflow." } })) };
  const actions = task => [1, 2, 3].map((n) => ({ id: String(9000 + n), constituentId: task.constituentId, actionDate: today,
    completedDate: today, summary: `Example conversation ${n}`, description: "Fictional discussion about scholarship support.",
    category: "Phone Call", type: "Solicitation", creditedFundraiser: "Practice caller" }));
  const eligibleActions = task => actions(task).filter(action =>
    !task.events.some(event => event.actionId === action.id));
  let nextActionId = 10000;
  function current(body, id = body.taskId) {
    const task = state.tasks.find(item => item.id === id);
    if (!task || body.revision !== state.revision) reject("This practice assignment changed. Reload practice status.");
    return task;
  }
  function checkScope(body, task) {
    if (body.version !== task.version || body.settingsVersion !== state.settingsVersion || body.snapshotAt !== state.snapshotAt)
      reject("This practice assignment changed. Reload practice status.");
  }
  function addEvent(task, event) {
    if (state.tasks.some(t => t.events.some(e => e.id === event.id))) reject("This practice outcome is already saved. Reload its status instead of submitting again.");
    task.version++; task.stage = event.result.stage;
    if (event.result.nextDate) task.dueDate = event.result.nextDate;
    task.events.unshift(event);
  }
  async function request(endpoint, options = {}) {
    if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const briefing = endpoint.startsWith(`${PRACTICE_ENDPOINT}/briefing?`);
    if (endpoint !== PRACTICE_ENDPOINT && !briefing) reject("Practice cannot access live services.");
    if (briefing) {
      if (options.method && options.method !== "GET") reject("Practice briefing is read-only.");
      const params = new URLSearchParams(endpoint.split("?")[1]), task = state.tasks.find(t => t.id === params.get("taskId"));
      if (!task || Number(params.get("version")) !== task.version) reject("Reload this practice briefing.");
      return { taskId: task.id, version: task.version, constituentId: task.constituentId, workspaceUserId: 1,
        revision: state.revision, settingsVersion: state.settingsVersion, snapshotAt: state.snapshotAt, incomplete: false,
        sections: [
          { key: "relationship", title: "Connection", text: `${task.name} is a fictional alumnus interested in scholarships.`, source: "Practice example" },
          { key: "giving", title: "Giving", text: "Example lifetime giving: $125,000.00.", source: "Practice example" },
          { key: "gift", title: "Last gift", text: "Example last gift: $5,000.00 to scholarships.", source: "Practice example" },
          { key: "action", title: "Last action", text: "Example conversation: discussed a campus visit and scholarship support.", source: "Practice example" },
          { key: "pledges", title: "Pledges", text: "Example pledge: $15,000.00 remaining, with a $5,000.00 annual installment.", source: "Practice example" },
        ] };
    }
    if (!options.method || options.method === "GET") return copy(state);
    if (options.method !== "POST") reject("Unsupported practice operation.");
    const body = JSON.parse(options.body || "null");
    if (!body || body.revision !== state.revision) reject("Invalid practice request.");
    if (body.operation === "record") {
      const task = current(body, body.result?.taskId);
      checkScope({ ...body, version: body.result?.version }, task);
      const error = validateOutreachOutcome(body.result, today); if (error) reject(error);
      addEvent(task, { id: body.result.eventId, actorId: 1, actorName: "Practice caller", state: "draft", result: copy(body.result) });
      return { id: body.result.eventId };
    }
    if (["submit", "verify"].includes(body.operation)) {
      const event = state.tasks.flatMap(task => task.events).find(item => item.id === body.eventId);
      if (!event || (body.operation === "submit" && body.confirm !== true)) reject("Confirm the practice outcome first.");
      event.state = "confirmed"; event.actionId ||= String(nextActionId++);
      return { state: "confirmed", message: "Simulation complete. Nothing was sent to NXT." };
    }
    const task = current(body); checkScope(body, task);
    if (["closeWithoutAction", "reopen"].includes(body.operation)) {
      const reopening = body.operation === "reopen", error = validateOutreachDisposition(body, reopening);
      if (error) reject(error);
      if (task.events.some(event => event.state !== "confirmed")) reject("Finish the simulated NXT update first.");
      task.version++; task.stage = reopening ? "not_started" : "complete";
      task.noActionNeeded = reopening ? null : { reason: body.reason.trim(), actorId: 1, actorName: "Practice caller", closedAt: new Date().toISOString() };
      return { id: task.id, message: "Practice decision saved for this session only." };
    }
    if (body.operation === "recentActions") return { constituentId: task.constituentId, limit: 3, limited: false, actions: eligibleActions(task) };
    const action = eligibleActions(task).find(item => item.id === body.actionId);
    if (!action) reject("Choose an example action.");
    if (body.operation === "checkExisting") return { fingerprint: "a".repeat(64), action };
    if (body.operation === "linkExisting") {
      const error = validateExistingActionRequest(body, true); if (error) reject(error);
      addEvent(task, { id: body.eventId, actorId: 1, actorName: "Practice caller", state: "confirmed", actionId: action.id,
        result: { ...copy(body), source: "nxt_existing", actionDate: action.actionDate, notes: action.description } });
      return { id: body.eventId, actionId: action.id, state: "confirmed" };
    }
    reject("This action is unavailable in practice. No live request was made.");
  }
  return { report, snapshot, request };
}
