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
      const task = state.tasks.find(item => item.id === body.taskId);
      task.guidance = {...body.guidance,actorId:state.viewerId,actorName:"Fictional Manager",updatedAt:"2026-12-01T15:00:00Z"};
      task.version++;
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
function addSecondTask() {
  state.tasks.push({...structuredClone(state.tasks[0]),id:"33333333-3333-4333-8333-333333333333",constituentId:"456",name:"Fictional Blake"});
}
async function startPreparation() {
  render(<Panel report={report} snapshot={snapshot} />);
  fireEvent.click(await screen.findByRole("button",{name:"Prepare details one person at a time"}));
  return screen.getByRole("form",{name:"Outreach details for Fictional Avery"});
}
it("filters guidance locally, preserves status/search, and offers optional preparation without blocking callers", async () => {
  addSecondTask(); state.tasks[1].guidance = guidance;
  render(<Panel report={report} snapshot={snapshot} />);
  const filter = await screen.findByRole("combobox",{name:"Outreach details"});
  expect(screen.getByText(/Extra details are optional, not a missing requirement/)).toBeVisible();
  fireEvent.change(filter,{target:{value:"specific"}});
  expect(screen.queryByRole("heading",{name:"Fictional Avery"})).not.toBeInTheDocument();
  expect(screen.getByRole("heading",{name:"Fictional Blake"})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Prepare details one person at a time"})).toBeDisabled();
  fireEvent.change(filter,{target:{value:"shared"}});
  expect(screen.getByRole("heading",{name:"Fictional Avery"})).toBeInTheDocument();
  expect(screen.queryByRole("heading",{name:"Fictional Blake"})).not.toBeInTheDocument();
  expect(screen.getByRole("combobox",{name:"Status"})).toHaveValue("open");
  expect(requests).toEqual([]);
});
it("saves one person's guidance, opens a blank next editor, and returns to unchanged list filters", async () => {
  addSecondTask();
  const form = await startPreparation(); fillGuidance(form);
  fireEvent.click(within(form).getByRole("button",{name:"Save details & next"}));
  const next = await screen.findByRole("form",{name:"Outreach details for Fictional Blake"});
  expect(within(next).getByLabelText("Outreach objective")).toHaveValue("");
  expect(within(next).getByLabelText("Outreach objective")).toHaveFocus();
  expect(state.tasks[0]).toMatchObject({guidance,stage:"not_started",events:[],dueDate:"2026-12-31"});
  fireEvent.click(within(next).getByRole("button",{name:"Return to list"}));
  expect(screen.getByRole("combobox",{name:"Status"})).toHaveValue("open");
  expect(screen.getByRole("button",{name:"Prepare details one person at a time"})).toHaveFocus();
  expect(requests).toHaveLength(1);
  expect(requests[0].operation).toBe("guidance");
});
it("skips without writing or closing an assignment, and protects an unsaved draft", async () => {
  addSecondTask();
  const form = await startPreparation(); fillGuidance(form);
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(within(form).getByRole("button",{name:"Skip for now"}));
  expect(within(form).getByLabelText("Outreach objective")).toHaveValue(guidance.objective);
  fireEvent.click(within(form).getByRole("button",{name:"Skip for now"}));
  const next = screen.getByRole("form",{name:"Outreach details for Fictional Blake"});
  fireEvent.click(within(next).getByRole("button",{name:"Skip for now"}));
  expect(screen.getByText(/Outreach detail preparation finished for this selection/)).toBeVisible();
  expect(screen.getByText(/2 available open assignments use project instructions only/)).toBeVisible();
  expect(state.tasks.every(task=>task.stage==="not_started" && !task.guidance && task.events.length===0)).toBe(true);
  expect(requests).toEqual([]);
});
it("prepares only people in the filtered list and does not include other search results", async () => {
  addSecondTask();
  render(<Panel report={report} snapshot={snapshot} />);
  fireEvent.change(await screen.findByRole("searchbox",{name:"Find a person or caller"}),{target:{value:"Blake"}});
  fireEvent.change(screen.getByRole("combobox",{name:"Outreach details"}),{target:{value:"shared"}});
  fireEvent.click(screen.getByRole("button",{name:"Prepare details one person at a time"}));
  const form = screen.getByRole("form",{name:"Outreach details for Fictional Blake"}); fillGuidance(form);
  fireEvent.click(within(form).getByRole("button",{name:"Save details & next"}));
  await screen.findByText(/Outreach detail preparation finished for this selection/);
  expect(state.tasks[0].guidance).toBeUndefined();
  expect(screen.getByRole("searchbox",{name:"Find a person or caller"})).toHaveValue("Blake");
  expect(screen.getByRole("combobox",{name:"Outreach details"})).toHaveValue("shared");
  expect(screen.getByRole("heading",{name:"Prepare person-specific details"})).toHaveFocus();
});
it("skips a next person whose details were saved elsewhere, without overwriting or adding new people", async () => {
  addSecondTask();
  reply = body => {
    state.tasks[0].guidance = {...body.guidance,actorId:7}; state.tasks[0].version++;
    state.tasks[1].guidance = {objective:"Saved by another manager"}; state.tasks[1].version++;
    state.tasks.push({...structuredClone(saved.tasks[0]),id:"44444444-4444-4444-8444-444444444444",constituentId:"789"});
    return Response.json({id:body.taskId});
  };
  const form = await startPreparation(); fillGuidance(form);
  fireEvent.click(within(form).getByRole("button",{name:"Save details & next"}));
  await screen.findByText(/Outreach detail preparation finished for this selection/);
  expect(state.tasks[1].guidance.objective).toBe("Saved by another manager");
  expect(requests).toHaveLength(1);
});
it.each(["uncertain","unverified"])("never advances the preparation queue after an %s save", async failure => {
  addSecondTask(); reply = () => failure === "uncertain" ? Promise.reject(new Error("Response unavailable")) : Response.json({id:state.tasks[0].id});
  const form = await startPreparation(); fillGuidance(form);
  fireEvent.click(within(form).getByRole("button",{name:"Save details & next"}));
  await screen.findByRole("alert");
  expect(form).toBeInTheDocument();
  expect(within(form).getByRole("button",{name:"Skip for now"})).toBeDisabled();
  expect(requests).toHaveLength(1);
});
it("includes assignments from every filtered page while preserving the manager's page on return", async () => {
  const many = structuredClone(snapshot);
  for (let index=0; index<25; index++) {
    const constituentId = String(700+index);
    many.tableRows.push([constituentId,`Fictional person ${index}`,"",""]);
    state.tasks.push({...structuredClone(state.tasks[0]),id:`33333333-3333-4333-8333-${String(index).padStart(12,"0")}`,constituentId,name:`Fictional person ${index}`});
  }
  render(<Panel report={report} snapshot={many} />);
  fireEvent.click(await screen.findByRole("button",{name:"Next",exact:true}));
  expect(screen.getByText("Page 2 of 2")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Prepare details one person at a time"}));
  const form = screen.getByRole("form",{name:"Outreach details for Fictional Avery"});
  expect(within(form).getByText(/26 people left in this selection/)).toBeVisible();
  fireEvent.click(within(form).getByRole("button",{name:"Return to list"}));
  expect(screen.getByText("Page 2 of 2")).toBeVisible();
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
  expect(screen.queryByRole("button",{name:"Prepare details one person at a time"})).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox",{name:"Outreach details"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("How to complete this assignment"));
  expect(screen.getByText(/Add the result, your notes, and any follow-up date/)).toBeVisible();
  expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Record outreach",exact:true}));
  expect(screen.getByLabelText("Notes")).toHaveValue("");
  if (preview) expect(screen.getByLabelText("Notes")).toBeDisabled();
  expect(requests).toEqual([]);
});
