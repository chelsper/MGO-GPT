import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Panel from "./ProjectOutreachPanel";
import { report, saved, snapshot } from "../../test/fixtures/projectOutreach";
import { INSTRUCTIONS_OUTLINE } from "@/utils/outreachGuidance";

let state, requests, reply;
const guidance = {objective:"Arrange a campus visit",talkingPoints:"Coordinate with the stewardship team.\nAsk about their interests.",nextStep:"Offer two dates"};
beforeEach(() => {
  state = {...structuredClone(saved),viewerId:7,canManage:true};
  requests = [];
  reply = null;
  vi.spyOn(window,"confirm").mockReturnValue(true);
  vi.stubGlobal("fetch",vi.fn(async (url,options = {}) => {
    if (!url.endsWith("/outreach") && !url.includes("/preview?workspaceId=")) throw new Error("Unexpected provider call");
    if (options.method !== "POST") return Response.json(state);
    const body = JSON.parse(options.body);
    requests.push(body);
    if (reply) return reply(body);
    if (body.operation === "instructions") {
      state.settings = {...state.settings,instructions:body.instructions};
      state.settingsVersion++;
    } else if (body.operation === "guidance") {
      state.tasks[0].guidance = {...body.guidance,actorId:state.viewerId,actorName:"Fictional Manager",updatedAt:"2026-12-01T15:00:00Z"};
      state.tasks[0].version++;
    } else throw new Error("Unexpected write");
    return Response.json({id:state.tasks[0].id,message:"Guidance saved in the app only."});
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function openPerson() {
  render(<Panel report={report} snapshot={snapshot} />);
  const opener = await screen.findByRole("button",{name:/^(Add|Edit) outreach details$/});
  fireEvent.click(opener);
  return {form:screen.getByRole("form",{name:"Outreach details for Fictional Avery"}),opener};
}
function fillGuidance(form) {
  for (const [label,key] of [["Outreach objective","objective"],["Talking points & background","talkingPoints"],["Suggested ask / next step","nextStep"]])
    fireEvent.change(within(form).getByLabelText(label),{target:{value:guidance[key]}});
}
it("lets a manager edit a person's brief separately, confirms reload and returns to the original card", async () => {
  const {form,opener} = await openPerson();
  expect(within(form).getByRole("button",{name:"Save outreach details"})).toBeDisabled();
  fillGuidance(form);
  expect(screen.queryByRole("combobox",{name:"Status"})).not.toBeInTheDocument();
  fireEvent.click(within(form).getByRole("button",{name:"Save outreach details"}));
  await waitFor(() => expect(form).not.toBeInTheDocument());
  expect(requests).toEqual([{operation:"guidance",taskId:saved.tasks[0].id,version:1,guidance,
    settingsVersion:1,snapshotAt:snapshot.generatedAt,revision:report.revision}]);
  expect(state.tasks[0]).toMatchObject({stage:"not_started",dueDate:saved.tasks[0].dueDate,events:[]});
  expect(screen.getByText(/Outreach details for this person: Arrange a campus visit/)).toBeInTheDocument();
  expect(opener).toHaveFocus();
});
it("edits project instructions without sending contact mappings or resetting deadlines", async () => {
  render(<Panel report={report} snapshot={snapshot} />);
  fireEvent.click(await screen.findByRole("button",{name:"Edit project instructions"}));
  const form = screen.getByRole("form",{name:"Edit project instructions"});
  fireEvent.change(within(form).getByLabelText("Instructions for callers"),{target:{value:"  Purpose\nThank and listen.  "}});
  fireEvent.click(within(form).getByRole("button",{name:"Save project instructions"}));
  await waitFor(() => expect(form).not.toBeInTheDocument());
  expect(requests).toEqual([{operation:"instructions",instructions:"Purpose\nThank and listen.",settingsVersion:1,snapshotAt:snapshot.generatedAt,revision:report.revision}]);
  expect(state.settings).toEqual({...saved.settings,instructions:"Purpose\nThank and listen."});
  expect(state.tasks).toEqual(saved.tasks);
});
it("offers an outline as an unsaved draft, with confirmation before replacement", async () => {
  render(<Panel report={report} snapshot={snapshot} />);
  fireEvent.click(await screen.findByRole("button",{name:"Edit project instructions"}));
  const form = screen.getByRole("form",{name:"Edit project instructions"});
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(within(form).getByRole("button",{name:"Use suggested outline"}));
  expect(within(form).getByLabelText("Instructions for callers")).toHaveValue(saved.settings.instructions);
  fireEvent.click(within(form).getByRole("button",{name:"Use suggested outline"}));
  expect(within(form).getByLabelText("Instructions for callers")).toHaveValue(INSTRUCTIONS_OUTLINE);
  expect(requests).toEqual([]);
});
it("protects unsaved details and preserves the draft when cancellation is declined", async () => {
  const {form} = await openPerson(); fillGuidance(form);
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(within(form).getByRole("button",{name:"Cancel"}));
  expect(within(form).getByLabelText("Outreach objective")).toHaveValue(guidance.objective);
  const unload = new Event("beforeunload",{cancelable:true}); window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  fireEvent.click(within(form).getByRole("button",{name:"Cancel"}));
  expect(form).not.toBeInTheDocument(); expect(requests).toEqual([]);
});
it("requires confirmation before clearing saved details", async () => {
  state.tasks[0].guidance = guidance;
  const {form} = await openPerson();
  for (const field of within(form).getAllByRole("textbox")) fireEvent.change(field,{target:{value:""}});
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(within(form).getByRole("button",{name:"Save outreach details"}));
  expect(requests).toEqual([]);
  fireEvent.click(within(form).getByRole("button",{name:"Save outreach details"}));
  await waitFor(() => expect(form).not.toBeInTheDocument());
  expect(requests[0].guidance).toEqual({objective:"",talkingPoints:"",nextStep:""});
});
it("blocks an outdated editor after reloading a concurrent change without discarding its draft", async () => {
  const {form} = await openPerson(); fillGuidance(form);
  state.tasks[0].version++;
  fireEvent.click(screen.getByRole("button",{name:"Reload saved outreach"}));
  await screen.findByText(/Saved instructions or assignment details changed/);
  expect(within(form).getByLabelText("Outreach objective")).toHaveValue(guidance.objective);
  expect(within(form).getByRole("button",{name:"Save outreach details"})).toBeDisabled();
  expect(requests).toEqual([]);
});
it.each(["uncertain","unverified"])("does not retry or claim success after an %s save", async failure => {
  reply = () => failure === "uncertain" ? Promise.reject(new Error("Response unavailable")) : Response.json({id:saved.tasks[0].id});
  const {form} = await openPerson(); fillGuidance(form);
  fireEvent.click(within(form).getByRole("button",{name:"Save outreach details"}));
  await screen.findByRole("alert");
  expect(within(form).getByLabelText("Outreach objective")).toHaveValue(guidance.objective);
  expect(within(form).getByRole("button",{name:"Save outreach details"})).toBeDisabled();
  expect(requests).toHaveLength(1);
});
it("prevents duplicate saves while a request is pending", async () => {
  let finish; reply = () => new Promise(resolve => {finish = resolve;});
  const {form} = await openPerson(); fillGuidance(form);
  const button = within(form).getByRole("button",{name:"Save outreach details"});
  fireEvent.click(button); fireEvent.click(button); expect(requests).toHaveLength(1);
  finish(Response.json({error:"Reload saved status"},{status:409})); await screen.findByRole("alert");
});
it.each([false,true])("shows guidance and practical instructions without manager tools in caller/preview mode %s", async preview => {
  state.viewerId = 8; state.canManage = false; state.canRecord = !preview; state.canManageAccounts = false;
  state.tasks[0].guidance = {...guidance,actorName:"Fictional Manager",updatedAt:"2026-12-01T15:00:00Z"};
  if (preview) state.workspace = {id:8,name:"Fictional Caller",readOnly:true};
  render(<Panel report={report} snapshot={snapshot} callerMode previewUserId={preview ? 8 : null} />);
  fireEvent.click(await screen.findByRole("button",{name:preview ? "Preview call details" : "Open call details"}));
  const brief = screen.getByRole("region",{name:"Outreach details for this person"});
  expect(within(brief).getByText(guidance.objective)).toBeVisible();
  expect(within(brief).getByText(guidance.nextStep)).toBeVisible();
  expect(screen.queryByRole("button",{name:/Edit outreach details|Edit project instructions/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("How to complete this assignment"));
  expect(screen.getByText(/Manager guidance is not an outcome/)).toBeVisible();
  expect(screen.getByLabelText("Notes")).toHaveValue("");
  expect(requests).toEqual([]);
});
