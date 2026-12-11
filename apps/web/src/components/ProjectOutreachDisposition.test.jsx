import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Panel from "./ProjectOutreachPanel";
import { report, saved, snapshot, result } from "../../test/fixtures/projectOutreach";

let state, requests, reply;
beforeEach(() => {
  state = structuredClone(saved);
  requests = [];
  reply = null;
  vi.stubGlobal("fetch", vi.fn(async (_url, options = {}) => {
    if (options.method !== "POST") return Response.json(state);
    const body = JSON.parse(options.body);
    requests.push(body);
    if (reply) return reply(body);
    const task = state.tasks.find(item => item.id === body.taskId);
    task.version++;
    task.stage = body.operation === "reopen" ? "not_started" : "complete";
    task.noActionNeeded = body.operation === "reopen" ? null : {
      reason: body.reason, actorId: 8, actorName: "Fictional Caller", closedAt: "2026-11-20T15:00:00Z",
    };
    return Response.json({id: task.id});
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function open(callerMode = false) {
  render(<Panel report={report} snapshot={snapshot} callerMode={callerMode} />);
  if (!callerMode) fireEvent.click(await screen.findByRole("button", {name: "Record outcome", exact: true}));
  fireEvent.click(await screen.findByRole("button", {name: "No action needed", exact: true}));
  return screen.getByRole("form", {name: "No action needed for Fictional Avery"});
}
const reason = () => screen.getByRole("textbox", {name:/^(Additional notes \(optional\)|Explanation \(required\))$/});
const chooseReason = name => fireEvent.click(screen.getByRole("radio", {name,exact:true}));
const chooseStatus = status => fireEvent.change(screen.getByLabelText("Status"), {target:{value:status}});

it("requires a reason, saves only a local disposition, and keeps a separate discoverable closed view", async () => {
  const form = await open();
  const save = within(form).getByRole("button", {name:"Save no action needed (app only)"});
  expect(save).toBeDisabled();
  expect(screen.getAllByRole("radio").every(radio => !radio.checked)).toBe(true);
  expect(screen.getByRole("radio", {name:"Already handled",exact:true})).toHaveFocus();
  expect(within(form).queryByLabelText("Interaction date")).not.toBeInTheDocument();
  expect(within(form).queryByLabelText(/contact preferences/)).not.toBeInTheDocument();
  chooseReason("Other");
  expect(reason()).toBeRequired();
  fireEvent.change(reason(), {target:{value:"   "}});
  expect(save).toBeDisabled();
  expect(screen.getByText("Explain why no action is needed when choosing Other.")).toBeInTheDocument();
  chooseReason("Assigned to another team");
  expect(reason()).not.toBeRequired();
  fireEvent.change(reason(), {target:{value:"  The fictional project team is handling this.  "}});
  expect(requests).toEqual([]);
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole("form", {name:"No action needed for Fictional Avery"})).not.toBeInTheDocument());
  expect(requests).toEqual([{
    operation:"closeWithoutAction",taskId:saved.tasks[0].id,version:1,reason:"Assigned to another team\n\nThe fictional project team is handling this.",
    settingsVersion:1,snapshotAt:snapshot.generatedAt,revision:report.revision,
  }]);
  expect(state.tasks[0].events).toEqual([]);
  expect(screen.queryByRole("heading", {name:"Fictional Avery",exact:true})).not.toBeInTheDocument();
  chooseStatus("complete");
  expect(screen.queryByRole("heading", {name:"Fictional Avery",exact:true})).not.toBeInTheDocument();
  chooseStatus("no_action_needed");
  expect(screen.getByText("Assigned to another team The fictional project team is handling this.")).toBeInTheDocument();
  expect(screen.getByText(/Saved by Fictional Caller/)).toBeInTheDocument();
  expect(screen.getByText(/Saved by Fictional Caller/)).toHaveTextContent("Nov 20, 2026, 10:00 AM EST");
  expect(screen.getByRole("button", {name:"Reopen assignment"})).toBeEnabled();
  expect(screen.queryByRole("button", {name:"Record outcome",exact:true})).not.toBeInTheDocument();
});

it("confirms an inline disposition before offering the next person", async () => {
  state.tasks.push({...state.tasks[0],id:"33333333-3333-4333-8333-333333333333",constituentId:"456",name:"Fictional Blake"});
  render(<Panel report={report} snapshot={snapshot} callerMode />);
  fireEvent.click((await screen.findAllByRole("button", {name:"No action needed",exact:true}))[0]);
  chooseReason("Not appropriate now");
  fireEvent.click(screen.getByRole("button", {name:"Save no action needed (app only)"}));
  const confirmation = await screen.findByRole("region", {name:"Saved assignment confirmation"});
  fireEvent.click(within(confirmation).getByRole("button", {name:"Go to next person"}));
  expect(screen.getByRole("heading", {name:"Fictional Blake"})).toHaveFocus();
  expect(requests.map(item => item.operation)).toEqual(["closeWithoutAction"]);
});

it("removes the old inline confirmation when reopening a no-action-needed decision", async () => {
  await open(true); chooseReason("Not appropriate now");
  fireEvent.click(screen.getByRole("button", {name:"Save no action needed (app only)"}));
  await screen.findByRole("region", {name:"Saved assignment confirmation"});
  vi.spyOn(window, "confirm").mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", {name:"Reopen assignment"}));
  await waitFor(() => expect(screen.queryByRole("region", {name:"Saved assignment confirmation"})).not.toBeInTheDocument());
  expect(screen.getByRole("button", {name:"Go to next person"})).toBeEnabled();
  expect(requests.map(item => item.operation)).toEqual(["closeWithoutAction", "reopen"]);
});

it("reopens only after confirmation, returning to open assignments without any NXT request", async () => {
  state.tasks[0] = {...state.tasks[0],stage:"complete",version:2,noActionNeeded:{reason:"Handled elsewhere",actorId:8,actorName:"Fictional Caller"}};
  const confirm = vi.spyOn(window,"confirm").mockReturnValue(false);
  render(<Panel report={report} snapshot={snapshot} callerMode />);
  fireEvent.click(await screen.findByRole("button", { name: /^Saved activity/ }));
  fireEvent.click(screen.getByRole("button", {name:"Reopen assignment"}));
  expect(requests).toEqual([]);
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", {name:"Reopen assignment"}));
  await waitFor(() => expect(screen.getByRole("button", { name: /^Ready to call/ })).toHaveAttribute("aria-pressed", "true"));
  expect(requests.map(item => item.operation)).toEqual(["reopen"]);
  expect(screen.getByRole("button", {name:"Other outcome",exact:true})).toBeEnabled();
});

it.each(["draft","processing","review"])("does not hide a %s NXT action with an app-only closure", async pending => {
  state.tasks[0].events = [{id:result.eventId,result,state:pending,actorId:8}];
  render(<Panel report={report} snapshot={snapshot} />);
  fireEvent.click(await screen.findByRole("button", {name:"Record outcome",exact:true}));
  expect(screen.getByRole("button", {name:"No action needed",exact:true})).toBeDisabled();
  expect(screen.getByText(/Finish or verify the existing NXT updates/)).toBeInTheDocument();
  expect(requests).toEqual([]);
});

it("does not advance or resubmit on an acknowledged but unverified closure", async () => {
  reply = () => Response.json({id:saved.tasks[0].id});
  await open(true);
  chooseReason("Other");
  fireEvent.change(reason(), {target:{value:"Not needed"}});
  fireEvent.click(screen.getByRole("button", {name:"Save no action needed (app only)"}));
  expect(await screen.findByRole("alert")).toHaveTextContent(/We could not finish this change/);
  expect(screen.getByRole("button", {name:"Save no action needed (app only)"})).toBeDisabled();
  expect(requests).toHaveLength(1);
});

it("keeps the reason and prevents automatic retries after an uncertain response", async () => {
  reply = () => { throw new Error("Change may still be finishing. Reload saved outreach."); };
  await open();
  chooseReason("Other");
  fireEvent.change(reason(), {target:{value:"Needs no outreach"}});
  fireEvent.click(screen.getByRole("button", {name:"Save no action needed (app only)"}));
  await screen.findByRole("alert");
  expect(reason()).toHaveValue("Needs no outreach");
  expect(screen.getByRole("radio", {name:"Other",exact:true})).toBeChecked();
  expect(screen.getByRole("button", {name:"Save no action needed (app only)"})).toBeDisabled();
  expect(requests).toHaveLength(1);
});

it("preserves unsaved interaction details when switching modes and does nothing on cancel", async () => {
  vi.spyOn(window,"confirm").mockReturnValue(true);
  await open();
  chooseReason("Duplicate outreach");
  fireEvent.change(reason(), {target:{value:"Reason draft"}});
  fireEvent.click(screen.getByRole("button", {name:"Change activity"}));
  fireEvent.click(screen.getByRole("button", {name:"Record outreach"}));
  fireEvent.change(screen.getByLabelText("Notes"), {target:{value:"Interaction draft"}});
  fireEvent.click(screen.getByRole("button", {name:"Change activity"}));
  fireEvent.click(screen.getByRole("button", {name:"No action needed",exact:true}));
  expect(reason()).toHaveValue("Reason draft");
  expect(screen.getByRole("radio", {name:"Duplicate outreach",exact:true})).toBeChecked();
  expect(screen.getByRole("radio", {name:"Duplicate outreach",exact:true})).toHaveFocus();
  fireEvent.click(screen.getByRole("button", {name:"Change activity"}));
  fireEvent.click(screen.getByRole("button", {name:"Record outreach"}));
  expect(screen.getByLabelText("Notes")).toHaveValue("Interaction draft");
  fireEvent.click(screen.getByRole("button", {name:"Cancel",exact:true}));
  expect(requests).toEqual([]);
});

it("disables duplicate clicks while the local save is in progress", async () => {
  let finish;
  reply = () => new Promise(resolve => { finish = resolve; });
  await open();
  chooseReason("Not appropriate now");
  fireEvent.change(reason(), {target:{value:"Not appropriate"}});
  const save = screen.getByRole("button", {name:"Save no action needed (app only)"});
  fireEvent.click(save);
  fireEvent.click(save);
  expect(requests).toHaveLength(1);
  expect(save).toBeDisabled();
  finish(Response.json({error:"Reload saved status"},{status:409}));
  await screen.findByRole("alert");
});

it("keeps another caller's read-only preview unable to close or reopen assignments", async () => {
  state.canRecord = false;
  state.canManage = false;
  state.canManageAccounts = false;
  state.workspace = {id:8,name:"Fictional Caller",readOnly:true};
  render(<Panel report={report} snapshot={snapshot} callerMode previewUserId={8} />);
  fireEvent.click(await screen.findByRole("button", {name:"No action needed",exact:true}));
  expect(reason()).toBeDisabled();
  for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
  expect(screen.getByRole("button", {name:"Save no action needed (app only)"})).toBeDisabled();
  expect(screen.queryByRole("button", {name:"Reopen assignment"})).not.toBeInTheDocument();
  expect(requests).toEqual([]);
});

it.each(["Already handled", "Duplicate outreach", "Assigned to another team", "Not appropriate now"])("saves %s without requiring notes and without an NXT operation", async label => {
  await open();
  chooseReason(label);
  expect(reason()).not.toBeRequired();
  expect(reason()).toHaveValue("");
  expect(requests).toEqual([]);
  const save = screen.getByRole("button", {name:"Save no action needed (app only)"});
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole("form", {name:"No action needed for Fictional Avery"})).not.toBeInTheDocument());
  expect(requests).toEqual([expect.objectContaining({operation:"closeWithoutAction",reason:label})]);
  expect(state.tasks[0].noActionNeeded.reason).toBe(label);
  expect(state.tasks[0].events).toEqual([]);
});

it("saves an Other explanation verbatim apart from outer whitespace", async () => {
  await open(); chooseReason("Other");
  fireEvent.change(reason(), {target:{value:"  Fictional explanation.\nAdditional detail.  "}});
  fireEvent.click(screen.getByRole("button", {name:"Save no action needed (app only)"}));
  await waitFor(() => expect(screen.queryByRole("form", {name:"No action needed for Fictional Avery"})).not.toBeInTheDocument());
  expect(requests).toEqual([expect.objectContaining({operation:"closeWithoutAction",reason:"Other\n\nFictional explanation.\nAdditional detail."})]);
});

it("preserves notes when changing reasons and blocks an oversized combined reason without truncating", async () => {
  await open(); chooseReason("Other");
  const notes = "x".repeat(2000 - "Other\n\n".length);
  fireEvent.change(reason(), {target:{value:notes}});
  const save = screen.getByRole("button", {name:"Save no action needed (app only)"});
  expect(save).toBeEnabled();
  chooseReason("Assigned to another team");
  expect(reason()).toHaveValue(notes);
  expect(reason()).toHaveAttribute("aria-invalid", "true");
  expect(reason()).toHaveAccessibleDescription(/Shorten the notes/);
  expect(save).toBeDisabled(); fireEvent.click(save);
  expect(requests).toEqual([]);
  chooseReason("Other");
  expect(reason()).toHaveValue(notes);
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole("form", {name:"No action needed for Fictional Avery"})).not.toBeInTheDocument());
  expect(requests[0].reason).toBe(`Other\n\n${notes}`);
  expect(requests[0].reason).toHaveLength(2000);
});

it("does not accept notes without a selected reason or save when the form is submitted", async () => {
  const form = await open();
  fireEvent.change(reason(), {target:{value:"Fictional note"}});
  expect(screen.getByRole("button", {name:"Save no action needed (app only)"})).toBeDisabled();
  fireEvent.submit(form);
  chooseReason("Duplicate outreach");
  fireEvent.submit(form);
  expect(requests).toEqual([]);
});

it("warns before discarding a reason-only draft and keeps it when cancel is declined", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  await open(); chooseReason("Duplicate outreach");
  expect(window.dispatchEvent(new Event("beforeunload", {cancelable:true}))).toBe(false);
  fireEvent.click(screen.getByRole("button", {name:"Cancel",exact:true}));
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.getByRole("radio", {name:"Duplicate outreach",exact:true})).toBeChecked();
  expect(requests).toEqual([]);
});
