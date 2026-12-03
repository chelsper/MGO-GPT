import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Panel from "./ProjectOutreachPanel";
import { report, saved, snapshot } from "../../test/fixtures/projectOutreach";

let state, source, posts, reads, failSubmit, omitEvent, observers;
beforeEach(() => {
  state = structuredClone(saved); source = structuredClone(snapshot);
  state.tasks.push({ ...state.tasks[0], id: "33333333-3333-4333-8333-333333333333", constituentId: "456", name: "Fictional Blake", events: [] });
  posts = []; reads = []; failSubmit = false; omitEvent = false; observers = [];
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    if (options.method !== "POST") {
      reads.push(url);
      if (url.includes("/briefing?")) {
        const query = new URL(url, "https://fictional.invalid").searchParams;
        const task = state.tasks.find(item => item.id === query.get("taskId"));
        return Response.json({ taskId: task.id, version: task.version, constituentId: task.constituentId,
          revision: state.revision, settingsVersion: state.settingsVersion, snapshotAt: state.snapshotAt, workspaceUserId: state.viewerId,
          incomplete: false, sections: [
            { key: "giving", title: "Giving", text: `${task.name}: lifetime giving $1,000,000.00.`, source: "Saved giving summary" },
            { key: "pledges", title: "Pledges", text: `${task.name}: 3 active pledges, $272,500 remaining.`, source: "Saved pledge report" },
          ] });
      }
      return Response.json(state);
    }
    const body = JSON.parse(options.body); posts.push(body);
    if (body.operation === "record") {
      const task = state.tasks.find(item => item.id === body.result.taskId);
      if (!omitEvent) {
        task.version++; task.stage = body.result.stage;
        task.events.unshift({ id: body.result.eventId, actorId: 8, actorName: "Fictional Caller", state: "draft", result: body.result });
      }
      return Response.json({ id: body.result.eventId });
    }
    if (["submit", "verify"].includes(body.operation)) {
      const event = state.tasks.flatMap(task => task.events).find(item => item.id === body.eventId);
      event.state = body.operation === "submit" && failSubmit ? "review" : "confirmed";
      event.actionId = "900";
      return Response.json({ state: event.state });
    }
    throw new Error("Unexpected fictional operation");
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const card = (name = "Fictional Avery") => within(screen.getByRole("article", { name }));
async function mount(props = {}) {
  const view = render(<Panel report={report} snapshot={source} callerMode {...props} />);
  await screen.findByRole("article", { name: "Fictional Avery" });
  return view;
}
function record(name = "Fictional Avery") {
  fireEvent.click(card(name).getByRole("button", { name: "Record outreach", exact: true }));
  fireEvent.click(screen.getByRole("radio", { name: "Reached", exact: true }));
  fireEvent.change(screen.getByLabelText("Next step"), { target: { value: "complete" } });
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Fictional conversation" } });
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
}

it("shows both full briefings, contacts and three actions immediately without a details step or NXT request", async () => {
  await mount();
  for (const name of ["Fictional Avery", "Fictional Blake"]) {
    expect(await card(name).findByText(`${name}: lifetime giving $1,000,000.00.`)).toBeVisible();
    expect(card(name).getByText(`${name}: 3 active pledges, $272,500 remaining.`)).toBeVisible();
    for (const action of ["Record outreach", "Already recorded in NXT", "No action needed"])
      expect(card(name).getByRole("button", { name: action, exact: true })).toBeEnabled();
  }
  expect(card().getByRole("link", { name: "Call 555-0100" })).toHaveAttribute("href", "tel:5550100");
  expect(screen.queryByRole("button", { name: /Open call details|Preview call details/ })).not.toBeInTheDocument();
  expect(card().queryByText(/System ID/)).not.toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(posts).toEqual([]);
});

it("opens one form in its card, keeps other cards visible and protects drafts from filtering and switching", async () => {
  await mount();
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "all" } });
  record();
  expect(card().getByRole("form", { name: /Record outcome/ })).toBeVisible();
  expect(screen.getByRole("article", { name: "Fictional Blake" })).toBeVisible();
  expect(card("Fictional Blake").getByRole("button", { name: "Record outreach", exact: true })).toBeDisabled();
  expect(screen.getByLabelText("Status")).toBeDisabled();
  expect(screen.getByRole("searchbox")).toBeDisabled();
  expect(screen.getByRole("region", { name: "My next call" })).toBeVisible();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(screen.getByLabelText("Notes")).toHaveValue("Fictional conversation");
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(card().getByRole("button", { name: "Record outreach", exact: true })).toHaveFocus();
  expect(screen.getByLabelText("Status")).toHaveValue("all");
  expect(screen.getByLabelText("Status")).toBeEnabled();
  expect(posts).toEqual([]);
});

it("saves on the same card without losing the open-work filter, then offers an explicit next-person jump", async () => {
  await mount();
  const original = screen.getByRole("article", { name: "Fictional Avery" });
  record(); fireEvent.click(screen.getByRole("button", { name: "Save outcome only" }));
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(confirmation).toHaveFocus();
  const recent = card().getByRole("region", { name: "Recent outreach" });
  expect(within(recent).getByText("Reached")).toBeVisible();
  expect(within(recent).getByText(/Saved in app only/)).toBeVisible();
  expect(screen.getByRole("article", { name: "Fictional Avery" })).toBe(original);
  expect(screen.getByLabelText("Status")).toHaveValue("open");
  expect(posts.map(body => body.operation)).toEqual(["record"]);
  expect(posts[0].result.taskId).toBe(saved.tasks[0].id);
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  fireEvent.click(within(confirmation).getByRole("button", { name: "Go to next person" }));
  expect(card("Fictional Blake").getByRole("heading", { name: "Fictional Blake" })).toHaveFocus();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

it("submits exactly once only after explicit confirmation, and does not auto-open the next form", async () => {
  await mount(); record();
  const submit = screen.getByRole("button", { name: "Save & submit NXT action" });
  fireEvent.click(submit); fireEvent.click(submit);
  await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
  expect(state.tasks[0].events[0].state).toBe("confirmed");
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

it("keeps an uncertain submission on its card until the same saved event is verified", async () => {
  failSubmit = true; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save & submit NXT action" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Reload saved status" }));
  const recovery = await card().findByRole("region", { name: "Saved outcome verification" });
  await waitFor(() => expect(within(recovery).getByRole("button", { name: "Verify existing action only" })).toBeEnabled());
  expect(within(recovery).getByRole("button", { name: "Finish reviewing saved outcome" })).toBeDisabled();
  expect(card("Fictional Blake").getByRole("button", { name: "Record outreach", exact: true })).toBeDisabled();
  fireEvent.click(within(recovery).getByRole("button", { name: "Verify existing action only" }));
  await waitFor(() => expect(within(recovery).getByRole("button", { name: "Finish reviewing saved outcome" })).toBeEnabled());
  fireEvent.click(within(recovery).getByRole("button", { name: "Finish reviewing saved outcome" }));
  expect(card().getByRole("region", { name: "Saved assignment confirmation" })).toBeVisible();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit", "verify"]);
});

it("does not claim a save or offer replacement actions when the receipt is missing", async () => {
  omitEvent = true; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save outcome only" }));
  await screen.findByRole("alert");
  expect(card().getByRole("region", { name: "Saved outcome verification" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Saved assignment confirmation" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reload saved status" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(card().getByRole("button", { name: "Finish reviewing saved outcome" })).toBeDisabled();
  expect(card("Fictional Blake").getByRole("button", { name: "Record outreach", exact: true })).toBeDisabled();
  expect(posts).toHaveLength(1);
});

it("keeps a removed assignment's open draft visible but unsaveable", async () => {
  await mount(); record(); state.tasks[0].removed = { reason: "Fictional change" };
  fireEvent.click(screen.getByRole("button", { name: "Reload saved outreach" }));
  await screen.findByText(/This assignment or its saved status changed/);
  expect(screen.getByLabelText("Notes")).toHaveValue("Fictional conversation");
  expect(screen.getByRole("button", { name: "Save outcome only" })).toBeDisabled();
  expect(posts).toEqual([]);
});

it("pauses historical submission controls while a new outcome draft is open", async () => {
  state.tasks[0].events = [{ id: "old-draft", actorId: 8, state: "draft", result: {
    outcome: "voicemail", actionDate: "2026-11-19", notes: "Earlier fictional call", stage: "follow_up", nextDate: "2026-11-20",
  } }];
  await mount(); record();
  fireEvent.click(card().getByText("1 recorded outcome(s)"));
  expect(card().getByRole("button", { name: "Submit this saved outcome to NXT" })).toBeDisabled();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(card().getByRole("button", { name: "Submit this saved outcome to NXT" })).toBeEnabled();
  expect(posts).toEqual([]);
});

it("does not load offscreen briefings until their card approaches the viewport", async () => {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback) { this.callback = callback; this.disconnect = vi.fn(); observers.push(this); }
    observe(node) { this.node = node; }
  });
  await mount();
  expect(reads.filter(url => url.includes("/briefing?"))).toHaveLength(0);
  act(() => observers[0].callback([{ isIntersecting: true }]));
  expect(await card().findByText(/lifetime giving/)).toBeVisible();
  expect(reads.filter(url => url.includes("/briefing?"))).toHaveLength(1);
  expect(observers[0].disconnect).toHaveBeenCalled();
  record(); fireEvent.click(screen.getByRole("button", { name: "Change activity" }));
  expect(reads.filter(url => url.includes("/briefing?"))).toHaveLength(1);
  act(() => observers[1].callback([{ isIntersecting: true }]));
  expect(await card("Fictional Blake").findByText(/lifetime giving/)).toBeVisible();
  expect(reads.filter(url => url.includes("/briefing?"))).toHaveLength(2);
});

it("shows full inline read-only previews without calls, clipboard actions or NXT lookups", async () => {
  Object.assign(state, { canRecord: false, canManage: false, canManageAccounts: false,
    workspace: { id: 8, name: "Fictional Caller", readOnly: true } });
  await mount({ previewUserId: 8 });
  expect(await card().findByText(/lifetime giving/)).toBeVisible();
  fireEvent.click(card().getByRole("button", { name: "Record outreach", exact: true }));
  expect(card().getByLabelText("Notes")).toBeDisabled();
  expect(card().getByRole("button", { name: "Save & submit NXT action" })).toBeDisabled();
  expect(card("Fictional Blake").getByRole("heading", { name: "Fictional Blake" })).toBeVisible();
  expect(screen.queryByRole("link", { name: /^Call / })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Copy / })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Change activity" }));
  fireEvent.click(card().getByRole("button", { name: "Already recorded in NXT", exact: true }));
  expect(screen.queryByRole("button", { name: "Show my recent NXT actions" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close activity preview" }));
  expect(posts).toEqual([]);
  expect(reads.filter(url => url.includes("/briefing?")).every(url => url.includes("workspaceId=8"))).toBe(true);
});

it("navigates to the correct page for the next person without starting an outcome", async () => {
  const first = state.tasks[0];
  state.tasks = Array.from({ length: 26 }, (_, i) => ({ ...first, id: `task-${i}`, constituentId: String(1000 + i),
    name: i === 0 ? "Fictional Avery" : `Fictional Person ${i}`, events: [], dueDate: i === 25 ? "2026-11-01" : "2026-12-31" }));
  source.tableRows = state.tasks.map(task => [task.constituentId, task.name, "", ""]);
  await mount(); fireEvent.click(screen.getByRole("button", { name: "Go to next person" }));
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Fictional Person 25" })).toHaveFocus());
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(posts).toEqual([]);
});

it("keeps the sticky action offset in sync with app navigation and cleans up the observer", async () => {
  const header = document.createElement("header"); header.setAttribute("data-app-header", ""); document.body.appendChild(header);
  let height = 112, resize;
  header.getBoundingClientRect = () => ({ height });
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class { constructor(callback) { resize = callback; } observe() {} disconnect = disconnect; });
  try {
    const view = await mount();
    const panel = screen.getByRole("region", { name: "Project outreach" });
    expect(panel.style.getPropertyValue("--outreach-header-height")).toBe("112px");
    height = 148; act(() => resize());
    expect(panel.style.getPropertyValue("--outreach-header-height")).toBe("148px");
    view.unmount(); expect(disconnect).toHaveBeenCalledOnce();
  } finally { header.remove(); }
});
