import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Panel from "./ProjectOutreachPanel";
import { report, saved, snapshot } from "../../test/fixtures/projectOutreach";

let state, source, posts, reads, failSubmit, omitEvent, observers, submitMode, failVerify, finishSubmit;
beforeEach(() => {
  state = structuredClone(saved); source = structuredClone(snapshot);
  state.tasks.push({ ...state.tasks[0], id: "33333333-3333-4333-8333-333333333333", constituentId: "456", name: "Fictional Blake", events: [] });
  posts = []; reads = []; failSubmit = false; omitEvent = false; observers = [];
  submitMode = ""; failVerify = false; finishSubmit = null;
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
        if (body.result.nextDate) task.dueDate = body.result.nextDate;
        task.events.unshift({ id: body.result.eventId, actorId: 8, actorName: "Fictional Caller", state: "draft", createdAt: `${state.today}T18:00:00Z`, result: body.result });
      }
      return Response.json({ id: body.result.eventId });
    }
    if (["submit", "verify"].includes(body.operation)) {
      const event = state.tasks.flatMap(task => task.events).find(item => item.id === body.eventId);
      if (body.operation === "verify" && failVerify) return Response.json({ error: "durable receipt database ERROR 409 system record ID" }, { status: 409 });
      if (body.operation === "submit" && submitMode === "slow") await new Promise(resolve => { finishSubmit = resolve; });
      if (body.operation === "submit" && submitMode === "false_confirmation") return Response.json({ state: "confirmed" });
      event.state = body.operation === "submit" && failSubmit ? "review" : "confirmed";
      event.actionId = "900";
      if (submitMode === "no_id") event.actionId = null;
      event.confirmedAt = event.state === "confirmed" ? "2026-12-09T19:34:00Z" : null;
      if (body.operation === "submit" && submitMode === "lost_response") throw new Error("Failed to fetch / internal transport");
      return Response.json({ state: event.state });
    }
    throw new Error("Unexpected fictional operation");
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const card = (name = "Fictional Avery") => within(screen.getByRole("article", { name }));
async function mount(props = {}) {
  const view = render(<Panel report={report} snapshot={source} callerMode {...props} />);
  await screen.findByRole("button", { name: /^Ready to call/ });
  if (props.initialStatus === "all") fireEvent.click(screen.getByRole("button", { name: "All my people" }));
  await screen.findByRole("article", { name: "Fictional Avery" });
  return view;
}
function record(name = "Fictional Avery") {
  fireEvent.click(card(name).getByRole("button", { name: "Other outcome", exact: true }));
  fireEvent.click(screen.getByRole("radio", { name: "Spoke with them", exact: true }));
  fireEvent.change(screen.getByLabelText("Is another contact needed?"), { target: { value: "complete" } });
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Fictional conversation" } });
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
}

it("shows briefings, contacts and direct outcomes without a details step or NXT request", async () => {
  await mount();
  for (const name of ["Fictional Avery", "Fictional Blake"]) {
    expect(await card(name).findByText(`${name}: lifetime giving $1,000,000.00.`)).toBeVisible();
    expect(card(name).getByText(`${name}: 3 active pledges, $272,500 remaining.`)).toBeVisible();
    for (const action of ["Spoke with them", "No answer", "Left voicemail", "Other outcome", "Already recorded in NXT", "No action needed"])
      expect(card(name).getByRole("button", { name: action, exact: true })).toBeEnabled();
  }
  expect(card().getByRole("link", { name: "Call 555-0100" })).toHaveAttribute("href", "tel:5550100");
  expect(screen.queryByRole("button", { name: /Open call details|Preview call details/ })).not.toBeInTheDocument();
  expect(card().queryByText(/System ID/)).not.toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(posts).toEqual([]);
  expect(card().getByText("Person 1 of 2")).toBeVisible();
  expect(card().getByText("Dec 31, 2026")).toHaveAttribute("datetime", "2026-12-31");
  expect(card("Fictional Blake").getByText("Person 2 of 2")).toBeVisible();
});

it.each([["Spoke with them", "reached", ""], ["No answer", "no_answer", "Called; no answer."], ["Left voicemail", "voicemail", "Called; left voicemail."]])(
  "%s opens an unsaved outcome directly and requires the date, notes and confirmation", async (label, outcome, notes) => {
    await mount();
    fireEvent.click(card().getByRole("button", { name: label, exact: true }));
    expect(screen.getByLabelText("Is another contact needed?")).toHaveFocus();
    expect(screen.getByLabelText("Is another contact needed?")).toHaveValue("follow_up");
    expect(screen.getByLabelText("Follow-up date")).toHaveValue("");
    expect(screen.getByLabelText("Notes")).toHaveValue(notes);
    expect(screen.queryByRole("radio", { name: label, exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save to NXT" })).toBeDisabled();
    expect(card("Fictional Blake").getByRole("button", { name: "No answer", exact: true })).toBeDisabled();
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow", exact: true }));
    if (!notes) fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Actual conversation." } });
    expect(screen.getByRole("button", { name: "Save to NXT" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I confirm this records/));
    fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
    const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
    expect(within(confirmation).getByText("Saved to NXT")).toBeVisible();
    expect(within(confirmation).getByText(/Follow-up on your call list/)).toHaveTextContent("Nov 21, 2026");
    expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
    expect(posts[0].result).toMatchObject({ outcome, nextDate: "2026-11-21", stage: "follow_up", interactionType: state.settings.interactionType });
  },
);

it("starts with the project's type, reconfirms a change, and resets for the next caller assignment", async () => {
  state.settings.interactionType = "Stewardship";
  await mount();
  record();
  const type = screen.getByRole("combobox", { name: "NXT action type for this call" });
  expect(type).toHaveValue("Stewardship");
  expect(within(type).getAllByRole("option")).toHaveLength(6);
  fireEvent.change(type, { target: { value: "Cultivation" } });
  expect(screen.getByLabelText(/I confirm this records/)).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Save to NXT" })).toBeDisabled();
  expect(screen.getByLabelText("Notes")).toHaveValue("Fictional conversation");
  expect(posts).toEqual([]);
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(confirmation).toHaveTextContent("Action type: Cultivation");
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
  expect(posts[0].result.interactionType).toBe("Cultivation");
  expect(state.settings.interactionType).toBe("Stewardship");
  fireEvent.click(within(confirmation).getByRole("button", { name: "Go to next person" }));
  fireEvent.click(card("Fictional Blake").getByRole("button", { name: "No answer" }));
  expect(screen.getByLabelText("NXT action type for this call")).toHaveValue("Stewardship");
});

it("shows the selected type when reviewing the draft without sending a new type on submit", async () => {
  await mount();
  fireEvent.click(card().getByRole("button", { name: "Left voicemail" }));
  fireEvent.change(screen.getByLabelText("NXT action type for this call"), { target: { value: "Other" } });
  fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
  fireEvent.click(screen.getByRole("button", { name: "Save draft (not sent to NXT)" }));
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(confirmation).toHaveTextContent("Action type: Other");
  expect(confirmation).toHaveTextContent("Draft saved - not sent to NXT");
  expect(posts.map(body => body.operation)).toEqual(["record"]);
  fireEvent.click(screen.getByRole("button", { name: "Review saved work" }));
  const submit = await card().findByRole("button", { name: "Save this draft to NXT" });
  expect(submit.closest("details")).toHaveTextContent("Action type: Other");
  fireEvent.click(submit);
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({ operation: "submit", eventId: posts[0].result.eventId });
  expect(posts[1]).not.toHaveProperty("interactionType");
});

it("lets a caller change an outcome without losing notes, and returns focus to the original shortcut on cancel", async () => {
  await mount();
  fireEvent.click(card().getByRole("button", { name: "No answer", exact: true }));
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "My edited notes." } });
  fireEvent.click(screen.getByRole("button", { name: "Tomorrow", exact: true }));
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
  fireEvent.click(screen.getByRole("button", { name: "Change outcome" }));
  fireEvent.click(screen.getByRole("radio", { name: "Spoke with them", exact: true }));
  expect(screen.getByLabelText("Notes")).toHaveValue("My edited notes.");
  expect(screen.getByLabelText("Follow-up date")).toHaveValue("2026-11-21");
  expect(screen.getByLabelText(/I confirm this records/)).not.toBeChecked();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(screen.getByLabelText("Notes")).toHaveValue("My edited notes.");
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(card().getByRole("button", { name: "No answer", exact: true })).toHaveFocus();
  expect(posts).toEqual([]);
});

it("only finishes a conversation when the caller chooses no further contact", async () => {
  await mount();
  fireEvent.click(card().getByRole("button", { name: "Spoke with them", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Tomorrow", exact: true }));
  fireEvent.change(screen.getByLabelText("Is another contact needed?"), { target: { value: "complete" } });
  expect(screen.queryByLabelText("Follow-up date")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Conversation complete." } });
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(within(confirmation).getByText("This outreach is complete.")).toBeVisible();
  expect(within(confirmation).queryByText(/Follow-up on your call list/)).not.toBeInTheDocument();
  expect(posts[0].result).toMatchObject({ stage: "complete", nextDate: "" });
});

it.each(["Spoke with them", "No answer", "Left voicemail"])("keeps the %s shortcut read-only in a manager preview", async label => {
  Object.assign(state, { canRecord: false, canManage: false, canManageAccounts: false, workspace: { id: 8, name: "Fictional Caller", readOnly: true } });
  await mount({ previewUserId: 8 });
  fireEvent.click(card().getByRole("button", { name: label, exact: true }));
  expect(screen.getByLabelText("Is another contact needed?")).toBeDisabled();
  expect(screen.getByLabelText("Notes")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Save to NXT" })).toBeDisabled();
  expect(posts).toEqual([]);
});

it("keeps purpose and contacts ahead of a separate briefing and same-card work area", async () => {
  state.tasks[0].guidance = { objective: "Confirm the January installment.", talkingPoints: "Ask about the campus visit." };
  await mount();
  const article = screen.getByRole("article", { name: "Fictional Avery" });
  const preparation = article.querySelector("[data-outreach-preparation]");
  const workspace = article.querySelector("[data-outreach-workspace]");
  const briefing = article.querySelector("[data-outreach-briefing]");
  const work = article.querySelector("[data-outreach-work]");
  expect(within(preparation).getByRole("heading", { name: "Why you're calling" })).toBeVisible();
  expect(within(preparation).getByText("Confirm the January installment.")).toBeVisible();
  expect(within(preparation).getByRole("region", { name: "Saved contact details" })).toBeVisible();
  expect(preparation.compareDocumentPosition(workspace) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(await within(briefing).findByText(/3 active pledges/)).toBeVisible();
  expect(within(work).getByRole("heading", { name: "Record your call" })).toBeVisible();
  expect(within(work).getByRole("region", { name: "NXT save status" })).toBeVisible();
  expect(work.querySelector("[aria-label='Donor briefing']")).toBeNull();
  record();
  expect(within(work).getByRole("form", { name: /Record outcome/ })).toBeVisible();
  expect(within(briefing).getByText(/3 active pledges/)).toBeVisible();
  expect(posts).toEqual([]);
});

it("keeps previous notes collapsed but available beside the briefing", async () => {
  state.tasks[0].events = [{ id: "previous-call", actorId: 8, actorName: "Fictional Caller", state: "confirmed", actionId: "900",
    result: { actionDate: "2026-11-19", outcome: "voicemail", notes: "Previous call notes.", stage: "follow_up" } }];
  await mount();
  const article = screen.getByRole("article", { name: "Fictional Avery" });
  const work = within(article.querySelector("[data-outreach-work]"));
  const previous = article.querySelector("[data-outreach-history]");
  expect(previous.open).toBe(false);
  expect(work.getByText(/Previous activity/)).toBeVisible();
  expect(work.getByText("Previous call notes.")).not.toBeVisible();
  previous.scrollIntoView = vi.fn();
  fireEvent.click(work.getByRole("button", { name: "View notes & full history" }));
  expect(previous.open).toBe(true);
  expect(previous.querySelector("summary")).toHaveFocus();
  expect(work.getByText("Previous call notes.")).toBeVisible();
  expect(posts).toEqual([]);
});

it("opens one form in its card, keeps other cards visible and protects drafts from filtering and switching", async () => {
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "All my people" }));
  record();
  expect(card().getByRole("form", { name: /Record outcome/ })).toBeVisible();
  expect(screen.getByRole("article", { name: "Fictional Blake" })).toBeVisible();
  expect(card("Fictional Blake").getByRole("button", { name: "Other outcome", exact: true })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^Ready to call/ })).toBeDisabled();
  expect(screen.getByRole("searchbox")).toBeDisabled();
  expect(screen.queryByRole("region", { name: "My next call" })).not.toBeInTheDocument();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(screen.getByLabelText("Notes")).toHaveValue("Fictional conversation");
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(card().getByRole("button", { name: "Other outcome", exact: true })).toHaveFocus();
  expect(screen.getByRole("button", { name: "All my people" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /^Ready to call/ })).toBeEnabled();
  expect(posts).toEqual([]);
});

it("keeps the saved receipt in Ready until an explicit next-person jump, then parks the draft for review", async () => {
  await mount();
  const original = screen.getByRole("article", { name: "Fictional Avery" });
  record(); fireEvent.click(screen.getByRole("button", { name: "Save draft (not sent to NXT)" }));
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(confirmation).toHaveFocus();
  const recent = card().getByRole("region", { name: "Recent outreach" });
  expect(within(recent).getByText("Reached")).toBeVisible();
  expect(within(recent).getByText(/Draft saved - not sent to NXT/)).toBeVisible();
  expect(screen.getByRole("article", { name: "Fictional Avery" })).toBe(original);
  expect(screen.getByRole("button", { name: /^Ready to call/ })).toHaveAttribute("aria-pressed", "true");
  expect(posts.map(body => body.operation)).toEqual(["record"]);
  expect(posts[0].result.taskId).toBe(saved.tasks[0].id);
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  fireEvent.click(within(confirmation).getByRole("button", { name: "Go to next person" }));
  expect(card("Fictional Blake").getByRole("heading", { name: "Fictional Blake" })).toHaveFocus();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(screen.queryByRole("article", { name: "Fictional Avery" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Review saved work" }));
  expect(card().getByText("Draft saved - not sent to NXT")).toBeVisible();
  expect(card().queryByRole("button", { name: "No answer", exact: true })).not.toBeInTheDocument();
  expect(card().queryByRole("link", { name: /^Call / })).not.toBeInTheDocument();
  expect(posts.map(body => body.operation)).toEqual(["record"]);
});

it.each([false, true])("separates ready calls, scheduled follow-ups, saved activity and unfinished work (preview=%s)", async preview => {
  const template = state.tasks[0];
  const entry = (id, stateName = "confirmed") => ({ id, actorId: 8, state: stateName,
    createdAt: `${state.today}T18:00:00Z`, result: { outcome: "no_answer", actionDate: state.today, notes: "Fictional earlier call" } });
  state.tasks = [template,
    { ...template, id: "scheduled", constituentId: "2", name: "Future Call", stage: "follow_up", dueDate: "2026-11-23", events: [entry("future")] },
    { ...template, id: "complete", constituentId: "3", name: "Completed Call", stage: "complete", events: [entry("done")] },
    { ...template, id: "pending", constituentId: "4", name: "Draft Call", events: [entry("draft", "draft")] },
    { ...template, id: "overdue", constituentId: "5", name: "Overdue Call", stage: "follow_up", dueDate: "2026-11-19", events: [] },
  ];
  source.tableRows = state.tasks.map(task => [task.constituentId, task.name, "555-0100", ""]);
  if (preview) Object.assign(state, { canRecord: false, canManageAccounts: false, workspace: { id: 8, name: "Fictional Caller", readOnly: true } });
  await mount(preview ? { previewUserId: 8 } : {});
  expect(screen.getAllByRole("article").map(el => el.getAttribute("aria-label"))).toEqual(["Overdue Call", "Fictional Avery"]);
  expect(screen.getByRole("button", { name: "Ready to call 2" })).toHaveAttribute("aria-pressed", "true");
  if (!preview) {
    fireEvent.click(screen.getByRole("button", { name: "Go to next person" }));
    await waitFor(() => expect(card("Overdue Call").getByRole("heading", { name: "Overdue Call" })).toHaveFocus());
  }
  fireEvent.click(screen.getByRole("button", { name: "Scheduled follow-ups 1" }));
  expect(screen.getAllByRole("article").map(el => el.getAttribute("aria-label"))).toEqual(["Future Call"]);
  expect(screen.getByRole("article", { name: "Future Call" }).querySelector("small time").closest("small")).toHaveTextContent("Call again Nov 23, 2026");
  fireEvent.click(screen.getByRole("button", { name: "Saved activity 1" }));
  expect(screen.getAllByRole("article").map(el => el.getAttribute("aria-label"))).toEqual(["Completed Call"]);
  fireEvent.click(screen.getByRole("button", { name: "Review saved work" }));
  expect(screen.getAllByRole("article").map(el => el.getAttribute("aria-label"))).toEqual(["Draft Call"]);
  expect(screen.queryByRole("link", { name: /^Call / })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Other outcome", exact: true })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Go to next person" })).not.toBeInTheDocument();
  expect(screen.queryByText(/Select a phone number to call, then record what happened/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "All my people" }));
  expect(screen.getAllByRole("article")).toHaveLength(5);
  expect(posts).toEqual([]);
});

it.each(["Reload saved outreach", "Go to next person"])("moves a confirmed future follow-up to Scheduled and returns it to Ready on the next day using %s", async reloadButton => {
  await mount();
  fireEvent.click(card().getByRole("button", { name: "No answer", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Tomorrow", exact: true }));
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  const receipt = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(receipt).toHaveFocus();
  expect(screen.getByRole("button", { name: "Scheduled follow-ups 1" })).toBeEnabled();
  fireEvent.click(within(receipt).getByRole("button", { name: "Go to next person" }));
  expect(screen.queryByRole("article", { name: "Fictional Avery" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Scheduled follow-ups 1" }));
  expect(screen.getByRole("article", { name: "Fictional Avery" }).querySelector("small time").closest("small")).toHaveTextContent("Call again Nov 21, 2026");
  fireEvent.click(screen.getByRole("button", { name: /^Ready to call/ }));
  state.today = "2026-11-21";
  fireEvent.click(screen.getByRole("button", { name: reloadButton }));
  await screen.findByRole("button", { name: "Ready to call 2" });
  if (reloadButton === "Go to next person")
    await waitFor(() => expect(card().getByRole("heading", { name: "Fictional Avery" })).toHaveFocus());
  expect(screen.getAllByRole("article").map(el => el.getAttribute("aria-label"))).toEqual(["Fictional Avery", "Fictional Blake"]);
  expect(screen.getByRole("button", { name: "Scheduled follow-ups 0" })).toBeVisible();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
});

it("keeps view controls locked while editing in Scheduled and preserves that view after cancel", async () => {
  state.tasks[0].stage = "follow_up"; state.tasks[0].dueDate = "2026-12-05";
  await mount({ initialStatus: "all" });
  fireEvent.click(screen.getByRole("button", { name: /^Scheduled follow-ups/ }));
  record();
  for (const label of [/^Ready to call/, /^Scheduled follow-ups/, /^Saved activity/, "All my people"])
    expect(screen.getByRole("button", { name: label })).toBeDisabled();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(screen.getByRole("button", { name: /^Scheduled follow-ups/ })).toHaveAttribute("aria-pressed", "true");
  expect(card().getByRole("button", { name: "Other outcome", exact: true })).toHaveFocus();
  expect(posts).toEqual([]);
});

it("keeps a recovered draft visible with NXT confirmation until the caller changes views", async () => {
  state.tasks[0].stage = "complete";
  state.tasks[0].events = [{ id: "old-draft", actorId: 8, state: "draft", result: {
    outcome: "reached", actionDate: "2026-11-19", notes: "Earlier fictional call", stage: "complete",
  } }];
  await mount({ initialStatus: "nxt" });
  fireEvent.click(card().getByRole("button", { name: "Save this draft to NXT" }));
  await waitFor(() => expect(card().getByText("Saved to NXT")).toBeVisible());
  expect(screen.getByRole("button", { name: "Review saved work" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Saved activity 1" })).toBeVisible();
  expect(card().queryByRole("button", { name: "No answer", exact: true })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Ready to call/ }));
  expect(screen.queryByRole("article", { name: "Fictional Avery" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Saved activity 1" }));
  expect(card().getByText("Saved to NXT")).toBeVisible();
  expect(posts.map(body => body.operation)).toEqual(["submit"]);
});

it("submits exactly once only after explicit confirmation, and does not auto-open the next form", async () => {
  await mount(); record();
  const submit = screen.getByRole("button", { name: "Save to NXT" });
  fireEvent.click(submit); fireEvent.click(submit);
  await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
  expect(state.tasks[0].events[0].state).toBe("confirmed");
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

it("checks an uncertain submission once without creating another action", async () => {
  failSubmit = true; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(within(confirmation).getByText("Saved to NXT")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit", "verify"]);
});

it("confirms a new save clearly while keeping an older draft visible", async () => {
  state.tasks[0].events = [{ id: "old-draft", actorId: 8, state: "draft", result: {
    outcome: "voicemail", actionDate: "2026-11-19", notes: "Earlier fictional call", stage: "follow_up", nextDate: "2026-11-20",
  } }];
  await mount({ initialStatus: "all" }); record();
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(within(confirmation).getByText("Saved to NXT")).toBeVisible();
  expect(within(confirmation).getByText("An earlier activity is still a draft and has not been sent to NXT.")).toBeVisible();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
  expect(state.tasks[0].events[1].state).toBe("draft");
});

it("does not claim a save or offer replacement actions when the receipt is missing", async () => {
  omitEvent = true; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save draft (not sent to NXT)" }));
  expect(await card().findByRole("region", { name: "Saved outcome verification" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Saved assignment confirmation" })).not.toBeInTheDocument();
  fireEvent.click(card().getByRole("button", { name: "Check saved work" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(card().getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  expect(card("Fictional Blake").getByRole("button", { name: "Other outcome", exact: true })).toBeDisabled();
  expect(posts).toHaveLength(1);
});

it("keeps a removed assignment's open draft visible but unsaveable", async () => {
  await mount(); record(); state.tasks[0].removed = { reason: "Fictional change" };
  fireEvent.click(screen.getByRole("button", { name: "Reload saved outreach" }));
  await screen.findByText(/This assignment or its saved status changed/);
  expect(screen.getByLabelText("Notes")).toHaveValue("Fictional conversation");
  expect(screen.getByRole("button", { name: "Save draft (not sent to NXT)" })).toBeDisabled();
  expect(posts).toEqual([]);
});

it("pauses historical submission controls while a new outcome draft is open", async () => {
  state.tasks[0].events = [{ id: "old-draft", actorId: 8, state: "draft", result: {
    outcome: "voicemail", actionDate: "2026-11-19", notes: "Earlier fictional call", stage: "follow_up", nextDate: "2026-11-20",
  } }];
  await mount({ initialStatus: "all" }); record();
  fireEvent.click(card().getByText("1 recorded outcome(s)"));
  expect(card().getByRole("button", { name: "Save this draft to NXT" })).toBeDisabled();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(card().getByRole("button", { name: "Save this draft to NXT" })).toBeEnabled();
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
  fireEvent.click(card().getByRole("button", { name: "Other outcome", exact: true }));
  expect(card().getByLabelText("Notes")).toBeDisabled();
  expect(card().getByRole("button", { name: "Save to NXT" })).toBeDisabled();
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
  expect(await screen.findByText("Page 1 of 2")).toBeVisible();
  expect(within(screen.getByRole("article", { name: "Fictional Person 25" })).getByText("Person 1 of 26")).toBeVisible();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Fictional Person 25" })).toHaveFocus());
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(posts).toEqual([]);
});

it("shows saving during a slow request and keeps the same person's controls locked", async () => {
  submitMode = "slow"; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  await waitFor(() => expect(finishSubmit).toBeTypeOf("function"));
  expect(card().getAllByText("Saving to NXT...").length).toBeGreaterThan(0);
  expect(card().queryByText("Saved to NXT")).not.toBeInTheDocument();
  expect(card("Fictional Blake").getByRole("button", { name: "Other outcome", exact: true })).toBeDisabled();
  await act(async () => finishSubmit());
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(within(confirmation).getByText("Saved to NXT")).toBeVisible();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
});
it("recognizes a lost success response from saved status without creating or checking another action", async () => {
  submitMode = "lost_response"; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(within(confirmation).getByText("Saved to NXT")).toBeVisible();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
  expect(screen.queryByText(/internal transport/)).not.toBeInTheDocument();
});
it("does not trust a successful response without matching saved confirmation", async () => {
  submitMode = "false_confirmation"; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("We could not confirm this save");
  expect(within(card().getByRole("region", { name: "Saved outcome verification" })).getByText("NXT save not yet confirmed")).toBeVisible();
  expect(card().queryByText("Saved to NXT")).not.toBeInTheDocument();
  expect(card().queryByRole("region", { name: "Saved assignment confirmation" })).not.toBeInTheDocument();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
});
it("keeps unresolved saves visible, hides technical failures, and never repeats a create after reload", async () => {
  failSubmit = true; failVerify = true; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  await screen.findByRole("alert");
  expect(posts.map(body => body.operation)).toEqual(["record", "submit", "verify"]);
  expect(card().queryByText("Saved to NXT")).not.toBeInTheDocument();
  expect(screen.queryByText(/durable receipt|database ERROR|system record ID/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check saved work", exact: true }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(card().getAllByText("NXT save not yet confirmed").length).toBeGreaterThan(0);
  expect(card().queryByRole("textbox", { name: /ID/ })).not.toBeInTheDocument();
  expect(card().getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit", "verify"]);
  expect(card().getByText(/ask Advancement Services to check it/)).toBeVisible();
});
it("leaves missing NXT identifiers for checking instead of guessing or creating a replacement", async () => {
  failSubmit = true; submitMode = "no_id"; await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  await waitFor(() => expect(posts).toHaveLength(2));
  await waitFor(() => expect(card().getByRole("button", { name: "Check NXT again" })).toBeEnabled());
  expect(card().queryByText("Saved to NXT")).not.toBeInTheDocument();
  expect(card().queryByRole("textbox", { name: /ID/ })).not.toBeInTheDocument();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
});
it("restores clear NXT status when the caller returns, without making a write", async () => {
  state.tasks[0].events = [{ id: "saved", state: "confirmed", confirmedAt: "2026-12-09T19:34:00Z", actorId: 8,
    result: { outcome: "no_answer", actionDate: "2026-12-09", notes: "Earlier call" } }];
  const view = await mount();
  expect(card().getByText("Saved to NXT")).toBeVisible();
  view.unmount(); await mount();
  expect(card().getByText("Saved to NXT")).toBeVisible();
  expect(posts).toEqual([]);
});

it("keeps the sticky action offset in sync with app navigation and cleans up the observer", async () => {
  const header = document.createElement("header"); header.setAttribute("data-app-header", ""); document.body.appendChild(header);
  let height = 112;
  header.getBoundingClientRect = () => ({ height });
  const resizes = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { this.resize = callback; this.disconnect = vi.fn(); resizes.push(this); }
    observe(node) { this.node = node; }
  });
  try {
    const view = await mount();
    const panel = screen.getByRole("region", { name: "Project outreach" });
    expect(panel.style.getPropertyValue("--outreach-header-height")).toBe("112px");
    height = 148; act(() => resizes.find(item => item.node === header).resize());
    expect(panel.style.getPropertyValue("--outreach-header-height")).toBe("148px");
    const article = screen.getByRole("article", { name: "Fictional Avery" });
    const bar = article.querySelector("[data-outreach-toolbar]");
    bar.getBoundingClientRect = () => ({ height: 240 });
    act(() => resizes.findLast(item => item.node === bar).resize());
    expect(article.style.getPropertyValue("--outreach-toolbar-height")).toBe("240px");
    view.unmount();
    for (const observer of resizes) expect(observer.disconnect).toHaveBeenCalledOnce();
  } finally { header.remove(); }
});

it("keeps a saved result visible and allows a separate later call without repeating the saved action", async () => {
  await mount(); record();
  fireEvent.click(screen.getByRole("button", { name: "Save to NXT" }));
  await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(card().getAllByRole("region", { name: "NXT save status" })).toHaveLength(1);
  fireEvent.click(card().getByRole("button", { name: "Record another call" }));
  expect(screen.getByLabelText("Notes")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Save to NXT" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(card().getByRole("button", { name: "Record another call" })).toHaveFocus();
  expect(posts.map(body => body.operation)).toEqual(["record", "submit"]);
});
