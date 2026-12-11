import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Panel from "./ProjectOutreachPanel";
import { report, saved, snapshot } from "../../test/fixtures/projectOutreach";

let state, requests, reply, recentReply;
const checked = { fingerprint: "a".repeat(64), action: {
  id: "909", constituentId: "123", actionDate: "2026-11-19", completedDate: "2026-11-20",
  category: "Phone Call", type: "Solicitation", summary: "Fictional completed call", description: "Fictional existing notes",
} };
beforeEach(() => {
  state = structuredClone(saved); requests = []; reply = null; recentReply = null;
  vi.stubGlobal("fetch", vi.fn(async (_url, options = {}) => {
    if (options.method !== "POST") return Response.json(state);
    const body = JSON.parse(options.body); requests.push(body);
    if (body.operation === "recentActions") return recentReply ? recentReply() : Response.json({constituentId:"123",limit:3,limited:false,actions:[{...checked.action,creditedFundraiser:"Fictional Caller"}]});
    if (reply) return reply(body);
    if (body.operation === "checkExisting") return Response.json(checked);
    return Response.json({error: "Fictional refusal; nothing saved"}, {status: 409});
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const choose = name => fireEvent.click(screen.getByRole("button", {name, exact:true}));
const change = () => choose("Change activity");
async function open(props = {}) {
  const view = render(<Panel report={report} snapshot={snapshot} callerMode {...props} />);
  await screen.findByRole("button", {name: "Other outcome", exact:true});
  return view;
}
function fillRecord() {
  choose("Other outcome");
  fireEvent.click(screen.getByRole("radio", {name:"Spoke with them",exact:true}));
  fireEvent.change(screen.getByLabelText("Is another contact needed?"), {target:{value:"complete"}});
  fireEvent.change(screen.getByLabelText("Notes"), {target:{value:"Unsaved fictional outreach"}});
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
}
async function checkExisting() {
  choose("Already recorded in NXT");
  choose("Show my recent NXT actions");
  fireEvent.click(await screen.findByRole("button", {name:"Review action: Fictional completed call"}));
  await screen.findByRole("region", {name:"Verified action details"});
}

it("starts with three clear choices and no preselected form or provider request", async () => {
  await open();
  const choices = screen.getByRole("region", {name:"Choose outreach activity for Fictional Avery"});
  for (const name of ["Other outcome", "Already recorded in NXT", "No action needed"]) {
    expect(within(choices).getByRole("button", {name,exact:true})).toBeEnabled();
  }
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument();
  expect(screen.queryByRole("group", {name:"Reason no action is needed"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name:"Show my recent NXT actions"})).not.toBeInTheDocument();
  expect(screen.getByRole("article", {name:"Fictional Avery"})).not.toHaveTextContent("Fictional test only.");
  expect(screen.getByRole("region", {name:"Project instructions"})).toHaveTextContent("Fictional test only.");
  expect(window.dispatchEvent(new Event("beforeunload", {cancelable:true}))).toBe(true);
  expect(screen.queryByRole("button", {name:"Cancel"})).not.toBeInTheDocument();
  expect(requests).toEqual([]);
});

it.each(["Other outcome", "Already recorded in NXT", "No action needed"])("opens only the %s fields and returns focus without saving", async name => {
  await open(); choose(name);
  expect(screen.getAllByRole("form")).toHaveLength(1);
  expect(screen.queryByRole("region", {name:/Choose outreach activity/})).not.toBeInTheDocument();
  if (name === "Other outcome") {
    expect(screen.getByRole("radio", {name:"Spoke with them",exact:true})).toHaveFocus();
    expect(screen.getByLabelText("Notes")).toBeVisible();
    expect(screen.queryByRole("group", {name:"Reason no action is needed"})).not.toBeInTheDocument();
  } else if (name === "No action needed") {
    expect(screen.getByRole("radio", {name:"Already handled",exact:true})).toHaveFocus();
    expect(screen.getByLabelText("Additional notes (optional)")).toBeVisible();
    expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Interaction date")).not.toBeInTheDocument();
  } else {
    expect(screen.getByRole("button", {name:"Show my recent NXT actions"})).toHaveFocus();
    expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", {name:"Reason no action is needed"})).not.toBeInTheDocument();
  }
  change();
  expect(screen.getByRole("button", {name,exact:true})).toHaveFocus();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(requests).toEqual([]);
});

it("retains separate drafts and submits only the explicitly selected path", async () => {
  await open(); fillRecord(); change();
  choose("No action needed");
  fireEvent.click(screen.getByRole("radio", {name:"Other",exact:true}));
  fireEvent.change(screen.getByLabelText("Explanation (required)"), {target:{value:"Unsaved app-only reason"}});
  change(); await checkExisting();
  fireEvent.change(screen.getByLabelText("Recorded interaction outcome"), {target:{value:"voicemail"}});
  fireEvent.click(screen.getByLabelText(/I reviewed the action/));
  change(); choose("Other outcome");
  expect(screen.getByLabelText("Notes")).toHaveValue("Unsaved fictional outreach");
  expect(screen.getByRole("radio", {name:"Spoke with them",exact:true})).toBeChecked();
  expect(screen.getByLabelText(/I confirm this records/)).toBeChecked();
  change(); choose("No action needed");
  expect(screen.getByLabelText("Explanation (required)")).toHaveValue("Unsaved app-only reason");
  expect(screen.getByRole("radio", {name:"Other",exact:true})).toBeChecked();
  change(); choose("Already recorded in NXT");
  expect(screen.getByRole("heading", {name:"Fictional completed call"})).toHaveFocus();
  expect(screen.getByLabelText("Recorded interaction outcome")).toHaveValue("voicemail");
  expect(screen.getByLabelText(/I reviewed the action/)).toBeChecked();
  expect(requests.map(r => r.operation)).toEqual(["recentActions", "checkExisting"]);
  change(); choose("Other outcome"); choose("Save draft (not sent to NXT)");
  await screen.findByRole("alert");
  expect(requests.map(r => r.operation)).toEqual(["recentActions", "checkExisting", "record"]);
  expect(requests[2].result).toMatchObject({outcome:"reached",notes:"Unsaved fictional outreach",stage:"complete"});
  expect(requests[2].result).not.toHaveProperty("actionId");
  expect(requests[2].result).not.toHaveProperty("reason");
});

it.each(["record", "reason", "existing"])("warns before leaving a hidden %s draft, retaining it when cancelled", async kind => {
  await open();
  if (kind === "record") fillRecord();
  if (kind === "reason") {
    choose("No action needed");
    fireEvent.click(screen.getByRole("radio", {name:"Other",exact:true}));
    fireEvent.change(screen.getByLabelText("Explanation (required)"), {target:{value:"Fictional reason"}});
  }
  if (kind === "existing") await checkExisting();
  change();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  expect(window.dispatchEvent(new Event("beforeunload", {cancelable:true}))).toBe(false);
  choose("Cancel");
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.getByRole("region", {name:/Choose outreach activity/})).toBeInTheDocument();
  confirm.mockReturnValue(true); choose("Cancel");
  expect(screen.getByRole("region", {name:/Choose outreach activity/})).toBeVisible();
  expect(screen.queryByRole("button", {name:"Cancel"})).not.toBeInTheDocument();
  expect(window.dispatchEvent(new Event("beforeunload", {cancelable:true}))).toBe(true);
  expect(requests.map(r => r.operation)).toEqual(kind === "existing" ? ["recentActions", "checkExisting"] : []);
});

it("allows all three read-only previews but no data entry, provider lookups or writes", async () => {
  Object.assign(state, {canRecord:false,canManage:false,canManageAccounts:false,workspace:{id:8,name:"Fictional Caller",readOnly:true}});
  await open({previewUserId:8});
  choose("Other outcome");
  expect(screen.getByLabelText("Notes")).toBeDisabled();
  expect(screen.getByRole("button", {name:"Save to NXT"})).toBeDisabled();
  change(); choose("Already recorded in NXT");
  expect(screen.queryByRole("button", {name:"Show my recent NXT actions"})).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/system record ID/)).not.toBeInTheDocument();
  expect(screen.getByText(/Recent actions are not loaded in this preview/)).toBeVisible();
  change(); choose("No action needed");
  expect(screen.getByLabelText("Additional notes (optional)")).toBeDisabled();
  for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
  expect(screen.getByRole("button", {name:"Save no action needed (app only)"})).toBeDisabled();
  expect(window.dispatchEvent(new Event("beforeunload", {cancelable:true}))).toBe(true);
  expect(requests).toEqual([]);
});

it("keeps the activity return disabled during an existing-action lookup", async () => {
  let finish;
  recentReply = () => new Promise(resolve => { finish = resolve; });
  await open(); choose("Already recorded in NXT");
  choose("Show my recent NXT actions");
  expect(screen.getByRole("button", {name:"Change activity"})).toBeDisabled();
  finish(Response.json({constituentId:"123",limit:3,limited:false,actions:[]}));
  await waitFor(() => expect(screen.getByRole("button", {name:"Change activity"})).toBeEnabled());
  change(); expect(requests.map(r => r.operation)).toEqual(["recentActions"]);
});

it("requires a fresh action check after the saved assignment version changes between choices", async () => {
  await open(); await checkExisting(); change();
  state.tasks[0].version++;
  choose("Reload saved outreach");
  await waitFor(() => expect(screen.getByRole("button", {name:"Already recorded in NXT"})).toBeEnabled());
  choose("Already recorded in NXT");
  expect(screen.queryByRole("region", {name:"Verified action details"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name:"Link existing action",exact:true})).not.toBeInTheDocument();
  expect(requests.map(r => r.operation)).toEqual(["recentActions", "checkExisting"]);
});

it("does not expose alternate paths after an uncertain existing-action link", async () => {
  reply = body => body.operation === "checkExisting" ? Response.json(checked) : Promise.reject(new Error("Response lost"));
  await open(); await checkExisting();
  fireEvent.change(screen.getByLabelText("Recorded interaction outcome"), {target:{value:"reached"}});
  fireEvent.click(screen.getByLabelText(/I reviewed the action/));
  choose("Link existing action");
  await screen.findByRole("region", {name:"Existing action link status"});
  expect(screen.queryByRole("button", {name:"Change activity"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name:"Other outcome"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name:"No action needed"})).not.toBeInTheDocument();
  expect(requests.map(r => r.operation)).toEqual(["recentActions", "checkExisting", "linkExisting"]);
});

it("disables every choice while source data is refreshing", async () => {
  const view = await open();
  view.rerender(<Panel report={report} snapshot={snapshot} callerMode refreshing />);
  for (const name of ["Other outcome", "Already recorded in NXT", "No action needed"]) {
    const button = screen.getByRole("button", {name,exact:true});
    expect(button).toBeDisabled(); fireEvent.click(button);
  }
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(requests).toEqual([]);
});

it("keeps all choices blocked after the assignment moves to someone else", async () => {
  await open(); choose("Other outcome"); change(); state.tasks[0].assigneeId = 9;
  choose("Reload saved outreach");
  await screen.findByText(/This assignment or its saved status changed/);
  for (const name of ["Other outcome", "Already recorded in NXT", "No action needed"]) {
    expect(screen.getByRole("button", {name,exact:true})).toBeDisabled();
  }
  expect(requests).toEqual([]);
});
