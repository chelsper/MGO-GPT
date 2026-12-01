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
  fireEvent.click(await screen.findByRole("button", {name: callerMode ? "Open call details" : "Record outcome", exact: true}));
  fireEvent.click(screen.getByRole("button", {name: "No action needed", exact: true}));
  return screen.getByRole("form", {name: "No action needed for Fictional Avery"});
}
const reason = () => screen.getByLabelText("Reason no action is needed");
const chooseStatus = status => fireEvent.change(screen.getByLabelText("Status"), {target:{value:status}});

it("requires a reason, saves only a local disposition, and keeps a separate discoverable closed view", async () => {
  const form = await open();
  const save = within(form).getByRole("button", {name:"Save no action needed (app only)"});
  expect(save).toBeDisabled();
  expect(within(form).queryByLabelText("Interaction date")).not.toBeInTheDocument();
  expect(within(form).queryByLabelText(/contact preferences/)).not.toBeInTheDocument();
  fireEvent.change(reason(), {target:{value:"   "}});
  expect(save).toBeDisabled();
  fireEvent.change(reason(), {target:{value:"  Already handled by another team  "}});
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole("form", {name:"No action needed for Fictional Avery"})).not.toBeInTheDocument());
  expect(requests).toEqual([{
    operation:"closeWithoutAction",taskId:saved.tasks[0].id,version:1,reason:"Already handled by another team",
    settingsVersion:1,snapshotAt:snapshot.generatedAt,revision:report.revision,
  }]);
  expect(state.tasks[0].events).toEqual([]);
  expect(screen.queryByRole("heading", {name:"Fictional Avery",exact:true})).not.toBeInTheDocument();
  chooseStatus("complete");
  expect(screen.queryByRole("heading", {name:"Fictional Avery",exact:true})).not.toBeInTheDocument();
  chooseStatus("no_action_needed");
  expect(screen.getByText("Already handled by another team")).toBeInTheDocument();
  expect(screen.getByText(/Saved by Fictional Caller/)).toBeInTheDocument();
  expect(screen.getByText(/Saved by Fictional Caller/)).toHaveTextContent("Nov 20, 2026, 10:00 AM EST");
  expect(screen.getByRole("button", {name:"Reopen assignment"})).toBeEnabled();
  expect(screen.queryByRole("button", {name:"Record outcome",exact:true})).not.toBeInTheDocument();
});

it("advances guided calling only after the exact saved disposition is reloaded", async () => {
  state.tasks.push({...state.tasks[0],id:"33333333-3333-4333-8333-333333333333",constituentId:"456",name:"Fictional Blake"});
  render(<Panel report={report} snapshot={snapshot} callerMode />);
  fireEvent.click((await screen.findAllByRole("button", {name:"Open call details",exact:true}))[0]);
  fireEvent.click(screen.getByRole("button", {name:"No action needed",exact:true}));
  fireEvent.change(reason(), {target:{value:"No outreach appropriate"}});
  fireEvent.click(screen.getByRole("button", {name:"Save no action needed & next"}));
  await screen.findByRole("region", {name:"Choose outreach activity for Fictional Blake"});
  expect(requests.map(item => item.operation)).toEqual(["closeWithoutAction"]);
});

it("reopens only after confirmation, returning to open assignments without any NXT request", async () => {
  state.tasks[0] = {...state.tasks[0],stage:"complete",version:2,noActionNeeded:{reason:"Handled elsewhere",actorId:8,actorName:"Fictional Caller"}};
  const confirm = vi.spyOn(window,"confirm").mockReturnValue(false);
  render(<Panel report={report} snapshot={snapshot} callerMode />);
  await screen.findByLabelText("Status");
  chooseStatus("no_action_needed");
  fireEvent.click(screen.getByRole("button", {name:"Reopen assignment"}));
  expect(requests).toEqual([]);
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", {name:"Reopen assignment"}));
  await waitFor(() => expect(screen.getByLabelText("Status")).toHaveValue("open"));
  expect(requests.map(item => item.operation)).toEqual(["reopen"]);
  expect(screen.getByRole("button", {name:"Open call details",exact:true})).toBeEnabled();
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
  fireEvent.change(reason(), {target:{value:"Not needed"}});
  fireEvent.click(screen.getByRole("button", {name:"Save no action needed & next"}));
  expect(await screen.findByRole("alert")).toHaveTextContent(/saved status changed/);
  expect(screen.getByRole("button", {name:"Save no action needed & next"})).toBeDisabled();
  expect(requests).toHaveLength(1);
});

it("keeps the reason and prevents automatic retries after an uncertain response", async () => {
  reply = () => { throw new Error("Change may still be finishing. Reload saved outreach."); };
  await open();
  fireEvent.change(reason(), {target:{value:"Needs no outreach"}});
  fireEvent.click(screen.getByRole("button", {name:"Save no action needed (app only)"}));
  await screen.findByRole("alert");
  expect(reason()).toHaveValue("Needs no outreach");
  expect(screen.getByRole("button", {name:"Save no action needed (app only)"})).toBeDisabled();
  expect(requests).toHaveLength(1);
});

it("preserves unsaved interaction details when switching modes and does nothing on cancel", async () => {
  vi.spyOn(window,"confirm").mockReturnValue(true);
  await open();
  fireEvent.change(reason(), {target:{value:"Reason draft"}});
  fireEvent.click(screen.getByRole("button", {name:"Change activity"}));
  fireEvent.click(screen.getByRole("button", {name:"Record outreach"}));
  fireEvent.change(screen.getByLabelText("Notes"), {target:{value:"Interaction draft"}});
  fireEvent.click(screen.getByRole("button", {name:"Change activity"}));
  fireEvent.click(screen.getByRole("button", {name:"No action needed",exact:true}));
  expect(reason()).toHaveValue("Reason draft");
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
  fireEvent.click(await screen.findByRole("button", {name:"Preview call details"}));
  fireEvent.click(screen.getByRole("button", {name:"No action needed",exact:true}));
  expect(screen.getByLabelText("Reason no action is needed")).toBeDisabled();
  expect(screen.getByRole("button", {name:"Save no action needed & next"})).toBeDisabled();
  expect(screen.queryByRole("button", {name:"Reopen assignment"})).not.toBeInTheDocument();
  expect(requests).toEqual([]);
});
