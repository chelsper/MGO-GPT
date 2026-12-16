import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ configuration: vi.fn(), list: vi.fn(), refetch: vi.fn() }));
vi.mock("@/app/reports/useReportConfigurations", () => ({ useReportConfigurations: mocks.configuration }));
vi.mock("@/app/reports/lists/useConstituentList", () => ({ default: mocks.list }));
import Page from "./page";
import { report, snapshot, saved } from "../../../test/fixtures/projectOutreach";
let summary, outreach;
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/tasks");
  summary = { canRecord: true, workspace: { id: 8, name: "Fictional Caller", readOnly: false },
    today: "2026-11-23", checkedAt: "2026-11-23T17:00:00Z", projects: [
      { key: report.key, open: 1, overdue: 0, today: 0, upcoming: 1, drafts: 0, verification: 0 },
      { key: "list-prospecting", open: 0, overdue: 0, today: 0, upcoming: 0, drafts: 0, verification: 0 },
    ] };
  outreach = structuredClone(saved);
  mocks.configuration.mockReturnValue({ configurations: [
    { ...report, canView: true }, { ...report, key: "list-prospecting", title: "Project Prospecting", canView: true },
    { ...report, key: "hidden", title: "Not shared", canView: false },
  ], canManage: true, isPending: false, refetch: mocks.refetch });
  mocks.list.mockReturnValue({ data: { report, snapshot }, loading: false });
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    if (options.method) throw new Error("Unexpected write or refresh");
    if (url === "/api/project-outreach/workspace") return Response.json(summary);
    if (url === `/api/reports/lists/${report.key}/outreach` || url === `/api/project-outreach/${report.key}/preview?workspaceId=8`)
      return Response.json(outreach);
    throw new Error("Unexpected request");
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function combinedCalls({ preview = false, missing = false } = {}) {
  summary.includePool = true;
  summary.workspace.readOnly = preview;
  summary.canRecord = outreach.canRecord = !preview;
  outreach.workspace = summary.workspace;
  outreach.today = summary.today;
  outreach.tasks[0].person = { phones: ["555-0100"] };
  const pool = structuredClone(outreach);
  Object.assign(pool.tasks[0], { id: "44444444-4444-4444-8444-444444444444", poolId: "42", phone: "555-0142",
    revision: "pool-revision", snapshotAt: snapshot.generatedAt, dueDate: summary.today, person: undefined });
  fetch.mockImplementation(async (url, options = {}) => {
    if (url === "/api/project-outreach/workspace") return Response.json(summary);
    if (url.includes("/briefing?")) return Response.json({}, {status:503});
    if (url.includes("/prospect-pool/outreach") && !options.method)
      return missing ? Response.json({}, {status:503}) : Response.json(pool);
    if (url.includes("cards=1") && !options.method) return Response.json(outreach);
    if (!preview && url.startsWith("/api/prospect-pool/42?call=") && options.method === "PATCH") {
      const body = JSON.parse(options.body);
      pool.tasks[0].qualification = body.mgogptDispositionValue;
      pool.tasks[0].qualificationState = "success";
      return Response.json({ id:42, mgogpt_disposition_value:body.mgogptDispositionValue, mgogpt_disposition_sync_state:"success" });
    }
    throw new Error("Unexpected write");
  });
  return pool;
}
it("keeps the same donor's two assignments and action defaults separate", async () => {
  combinedCalls();
  render(<Page />);
  const cards = await screen.findAllByRole("article");
  expect(cards).toHaveLength(2);
  const pool = cards.find(el => el.textContent.includes("Prospect qualification"));
  expect(within(pool).getByRole("link", {name:"Call 555-0142"})).toBeVisible();
  expect(within(pool).getByText(/Also on another call list/)).toBeVisible();
  fireEvent.click(within(pool).getByRole("button", {name:"Other outcome"}));
  expect(within(pool).getByDisplayValue("Qualification / Re-engagement")).toBeInTheDocument();
  fireEvent.click(within(pool).getByRole("button", {name:"Cancel"}));
  fireEvent.change(screen.getByLabelText("Show calls from"), { target:{value:report.key} });
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.queryByRole("link", {name:"Call 555-0142"})).toBeNull();
  fireEvent.click(screen.getByRole("button", {name:"Other outcome"}));
  expect(screen.getByDisplayValue("Solicitation")).toBeInTheDocument();
  expect(fetch.mock.calls.every(([,options]) => !options.method)).toBe(true);
});
it("opens the exact Pool card and saves qualification separately without assigning or recording a call", async () => {
  combinedCalls();
  window.history.replaceState({}, "", "/tasks?pool=42");
  render(<Page />);
  fireEvent.click(await screen.findByText("Qualification (optional)"));
  fireEvent.change(screen.getByLabelText("Relationship with JU"), {target:{value:"Qualified - Major Gifts"}});
  fireEvent.click(screen.getByRole("button",{name:"Save qualification to NXT"}));
  await screen.findByRole("button",{name:"Request portfolio assignment"});
  const writes = fetch.mock.calls.filter(([,options])=>options.method);
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0][1].body)).toEqual({requestAction:"save_outcome",mgogptDispositionValue:"Qualified - Major Gifts",mgogptDispositionComment:""});
  expect(screen.getByText(/Advancement Services review required/)).toBeVisible();
});
it("provides a read-only preview of mixed cards without qualification or submission controls", async () => {
  combinedCalls({preview:true});
  render(<Page />);
  fireEvent.click(await screen.findByText("Qualification (optional)"));
  expect(screen.queryByText("Save qualification to NXT")).toBeNull();
  expect(screen.queryByText("Request portfolio assignment")).toBeNull();
  expect(document.querySelector('a[href^="tel:"]')).toBeNull();
  expect(fetch.mock.calls.every(([,options]) => !options.method)).toBe(true);
});
it("shows the available project with a warning when the pool cannot load", async () => {
  combinedCalls({missing:true});
  render(<Page />);
  expect(await screen.findByText(/We could not load: Prospect qualification/)).toBeVisible();
  expect(screen.getByRole("link",{name:"Call 555-0100"})).toBeVisible();
});

it("opens the current assigned list directly without a management step or prospecting projects", async () => {
  render(<Page />);
  await screen.findByRole("button", { name: "Other outcome" });
  expect(screen.getByRole("heading", { name: "My Tasks" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: report.title })).toBeInTheDocument();
  expect(screen.queryByText("Team management")).not.toBeInTheDocument();
  expect(screen.queryByText("Project Prospecting", { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Manage/ })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Assignment project")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Back to My Tasks" })).not.toBeInTheDocument();
  expect(screen.getAllByRole("main")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Follow-ups & Discussion" })).toHaveAttribute("href", "/follow-ups");
});
it("offers phone-number links on the caller's cards without saving an outcome", async () => {
  render(<Page />);
  const phone = await screen.findByRole("link", { name: "Call 555-0100" });
  expect(phone).toHaveAttribute("href", "tel:5550100");
  expect(phone).toHaveTextContent("555-0100");
  expect(screen.getByRole("link", { name: "Call 555-0101" })).toHaveAttribute("href", "tel:5550101");
  // Briefings load lazily after the card mounts; settle that read before checking the click.
  await waitFor(() => expect(fetch.mock.calls.some(([url]) => url.includes("/briefing?"))).toBe(true));
  const readsBeforeClick = fetch.mock.calls.length;
  phone.addEventListener("click", event => event.preventDefault());
  fireEvent.click(phone);
  expect(screen.queryByRole("form", { name: /Record outcome/ })).not.toBeInTheDocument();
  expect(fetch.mock.calls).toHaveLength(readsBeforeClick);
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("shows the selected MGO's list read-only when viewed by an authorized colleague", async () => {
  summary.canRecord = false; summary.workspace.readOnly = true;
  Object.assign(outreach, { workspace: summary.workspace, canManage: false, canManageAccounts: false, canRecord: false, nxtReadiness: null });
  render(<Page />);
  await screen.findByRole("heading", { name: "Fictional Avery" });
  expect(screen.getByRole("heading", { name: "Fictional Caller's Tasks" })).toBeInTheDocument();
  expect(screen.getByText(/Read-only workspace preview/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Start my next call|Submit/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Other outcome" })).toBeEnabled();
  expect(screen.queryByText("Team management")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /^Call / })).not.toBeInTheDocument();
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
  expect(fetch.mock.calls.some(([url]) => url.includes("/preview?workspaceId=8"))).toBe(true);
  expect(fetch.mock.calls.some(([url]) => url.endsWith("/outreach"))).toBe(false);
});
function useReadOnlyWorkspace() {
  summary.canRecord = false; summary.workspace.readOnly = true;
  Object.assign(outreach, { workspace: summary.workspace, canManage: false, canManageAccounts: false, canRecord: false, nxtReadiness: null });
}
it("opens caller instructions by default in both own-login and colleague preview", async () => {
  const view = render(<Page />);
  await screen.findByRole("button", { name: "Other outcome" });
  expect(screen.getByText(outreach.settings.instructions)).toBeVisible();
  expect(screen.getByText(/Call instructions \/ Due/).closest("details")).toHaveAttribute("open");
  view.unmount(); useReadOnlyWorkspace(); render(<Page />);
  await screen.findByRole("button", { name: "Other outcome" });
  expect(screen.getByText(outreach.settings.instructions)).toBeVisible();
});
it("previews the actual call context and disabled outcome fields without calls, writes, or unload warnings", async () => {
  useReadOnlyWorkspace();
  render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: "Other outcome" }));
  const preview = screen.getByRole("article", { name: "Fictional Avery" });
  expect(within(preview).getByText(/Review contact restrictions: Do not call/)).toBeVisible();
  expect(screen.getByText(outreach.settings.instructions)).toBeVisible();
  expect(within(preview).queryByRole("region", {name:"Project instructions"})).not.toBeInTheDocument();
  expect(screen.getAllByRole("region", {name:"Project instructions"})).toHaveLength(1);
  expect(within(preview).getByText("555-0100")).toBeVisible();
  expect(within(preview).getByText("555-0101")).toBeVisible();
  const form = within(preview).getByRole("form", { name: "Preview outcome for Fictional Avery" });
  for (const input of form.querySelectorAll("input,select,textarea")) expect(input).toBeDisabled();
  expect(within(form).getByRole("button", {name:"Save to NXT"})).toBeDisabled();
  expect(within(form).getByRole("button", {name:"Save draft (not sent to NXT)"})).toBeDisabled();
  expect(within(preview).queryByRole("link", { name: /^Call / })).not.toBeInTheDocument();
  expect(within(preview).queryByRole("button", { name: /^Copy / })).not.toBeInTheDocument();
  fireEvent.click(within(form).getByRole("button", { name: "Save to NXT" }));
  fireEvent.click(within(form).getByRole("button", { name: "Save draft (not sent to NXT)" }));
  fireEvent.submit(form);
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
  expect(fetch.mock.calls).toHaveLength(3);
  expect(fetch.mock.calls[2][0]).toContain("/briefing?");
});
it("returns to the originating preview button with the same search and status and no draft warning", async () => {
  useReadOnlyWorkspace();
  const confirm = vi.spyOn(window, "confirm");
  render(<Page />);
  await screen.findByRole("button", { name: "Other outcome" });
  fireEvent.click(screen.getByRole("button", { name: "All my people" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Avery" } });
  fireEvent.click(screen.getByRole("button", { name: "Other outcome" }));
  fireEvent.click(screen.getByRole("button", { name: "Close activity preview" }));
  expect(screen.getByRole("button", { name: "Other outcome" })).toHaveFocus();
  expect(screen.getByRole("button", { name: "All my people" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("searchbox")).toHaveValue("Avery");
  expect(screen.queryByRole("region", { name: "Read-only call preview" })).not.toBeInTheDocument();
  expect(confirm).not.toHaveBeenCalled();
  expect(window.location.pathname).toBe("/tasks");
});
it("keeps pending NXT history read-only inside and outside the call preview", async () => {
  useReadOnlyWorkspace();
  outreach.tasks[0].events = [{ id: "saved-draft", actorId: 8, actorName: "Fictional Caller", state: "draft",
    result: { outcome: "reached", actionDate: "2026-11-20", notes: "Saved conversation, not a new action.", nextDate: "2026-12-01" } }];
  render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: "All my people" }));
  fireEvent.click(await screen.findByRole("button", { name: "Other outcome" }));
  const preview = screen.getByRole("article", { name: "Fictional Avery" });
  fireEvent.click(within(preview).getByText("1 recorded outcome(s)"));
  expect(within(preview).getByText("Saved conversation, not a new action.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Save this draft to NXT" })).not.toBeInTheDocument();
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("hides an open preview if a saved-status reload loses access", async () => {
  useReadOnlyWorkspace(); render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: "Other outcome" }));
  fetch.mockResolvedValueOnce(Response.json({ error: "Project access changed" }, { status: 403 }));
  fireEvent.click(screen.getByRole("button", { name: "Reload saved outreach" }));
  await screen.findByRole("alert");
  expect(screen.queryByRole("region", { name: "Read-only call preview" })).not.toBeInTheDocument();
  expect(screen.queryByRole("form", { name: /Preview outcome/ })).not.toBeInTheDocument();
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("does not retain a removed assignment in an open preview", async () => {
  useReadOnlyWorkspace(); render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: "Other outcome" }));
  outreach.tasks = [];
  fireEvent.click(screen.getByRole("button", { name: "Reload saved outreach" }));
  await screen.findByText("This assignment is no longer available in the saved preview.");
  expect(screen.queryByRole("article", { name: "Fictional Avery" })).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Call details (read-only)" })).not.toBeInTheDocument();
  expect(screen.queryByRole("form", { name: /Preview outcome/ })).not.toBeInTheDocument();
});
it("keeps call cancellation within the current list without opening Reports", async () => {
  render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: "Other outcome" }));
  expect(screen.getByRole("article", { name: "Fictional Avery" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(screen.getByRole("button", { name: "Other outcome" })).toHaveFocus();
  expect(window.location.pathname).toBe("/tasks");
  expect(fetch.mock.calls.every(([, options]) => !options.method)).toBe(true);
});
it("does not turn workspace errors into an empty assignment list", async () => {
  fetch.mockResolvedValue(Response.json({ error: "Workspace unavailable" }, { status: 403 }));
  render(<Page />);
  expect(await screen.findByRole("alert")).toHaveTextContent("does not mean you have no tasks");
  expect(screen.queryByText("No open call assignments")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reload My Tasks" }));
  expect(mocks.refetch).toHaveBeenCalledOnce();
});
it("fails closed if workspace identity or preview capabilities are inconsistent", async () => {
  summary.workspace.readOnly = true;
  render(<Page />);
  await screen.findByRole("alert");
  expect(screen.queryByRole("heading", { name: report.title })).not.toBeInTheDocument();
});
it("does not display another workspace's returned preview", async () => {
  summary.canRecord = false; summary.workspace.readOnly = true;
  Object.assign(outreach, { workspace: { ...summary.workspace, id: 9 }, canManage: false, canManageAccounts: false, canRecord: false });
  render(<Page />);
  await screen.findByRole("alert");
  expect(screen.queryByRole("heading", { name: "Fictional Avery" })).not.toBeInTheDocument();
});
it("describes genuine zero work and keeps completed source lists out of Tasks", async () => {
  summary.projects[0] = { ...summary.projects[1], key: report.key };
  render(<Page />);
  await screen.findByRole("heading", { name: "No open call assignments" });
  expect(screen.queryByRole("heading", { name: report.title })).not.toBeInTheDocument();
});
it("does not load personal details until shared-project access is resolved", async () => {
  mocks.configuration.mockReturnValue({ configurations: [{ ...report, canView: true }], isPending: true });
  render(<Page />);
  await screen.findByRole("status");
  expect(mocks.list).not.toHaveBeenCalled();
});
it("offers a project picker only when there are multiple assigned projects and confirms switching", async () => {
  const second = { ...report, key: "list-second", title: "Second assignment", canView: true };
  mocks.configuration.mockReturnValue({ configurations: [{ ...report, canView: true }, second], isPending: false });
  summary.projects.push({ ...summary.projects[0], key: second.key });
  render(<Page />);
  await screen.findByLabelText("Assignment project");
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const original = screen.getByLabelText("Assignment project").value;
  fireEvent.change(screen.getByLabelText("Assignment project"), { target: { value: original === second.key ? report.key : second.key } });
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Assignment project")).toHaveValue(original);
});
