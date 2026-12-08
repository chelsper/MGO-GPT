import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import Panel from "./ProjectOutreachPanel";
import {
  report,
  snapshot,
  saved,
  result,
  ids,
} from "../../test/fixtures/projectOutreach";
let state, requests, reply;
beforeEach(() => {
  state = structuredClone(saved);
  requests = [];
  reply = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, options = {}) => {
      if (options.method !== "POST") return Response.json(state);
      const body = JSON.parse(options.body);
      requests.push(body);
      if (reply) return reply(body);
      if (body.operation === "record") {
        state.tasks[0].stage = body.result.stage;
        state.tasks[0].version++;
        state.tasks[0].events.unshift({
          id: body.result.eventId,
          actorId: 8,
          actorName: "Fictional Caller",
          result: body.result,
          state: "draft",
        });
        return Response.json({ id: body.result.eventId });
      }
      if (body.operation === "submit") {
        state.tasks[0].events[0].state = "confirmed";
        state.tasks[0].events[0].actionId = "909";
        return Response.json({ state: "confirmed", actionId: "909" });
      }
      return Response.json({ changed: 1 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const mount = async () => {
  render(<Panel report={report} snapshot={snapshot} />);
  await screen.findByRole("button", { name: "Record outcome" });
};
function completeForm() {
  fireEvent.click(screen.getByRole("button", { name: "Record outcome" }));
  fireEvent.click(screen.getByRole("button", { name: "Record outreach" }));
  fireEvent.click(screen.getByRole("radio", { name: "Reached", exact: true }));
  fireEvent.change(screen.getByLabelText("Next step"), {
    target: { value: "complete" },
  });
  fireEvent.change(screen.getByLabelText("Notes"), {
    target: { value: "Fictional conversation." },
  });
  fireEvent.click(screen.getByLabelText(/I confirm this records/));
}
describe("project outreach pilot UI", () => {
  it("saves additional labeled contact fields only after an explicit valid setup save", async () => {
    state.canManage=true;
    const extended={...snapshot,headers:[...snapshot.headers,"Business Phone 1 Phone Number"]};
    render(<Panel report={report} snapshot={extended}/>);
    fireEvent.click(await screen.findByText("Outreach setup",{exact:true}));
    fireEvent.click(screen.getByText("Additional contact details (optional)"));
    fireEvent.click(screen.getByRole("button",{name:"Add phone or email field"}));
    expect(screen.getByRole("button",{name:"Save outreach setup"})).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Contact column 1"),{target:{value:"Business Phone 1 Phone Number"}});
    fireEvent.change(screen.getByLabelText("Contact label 1"),{target:{value:"Business phone"}});
    expect(requests).toHaveLength(0);
    fireEvent.click(screen.getByRole("button",{name:"Save outreach setup"}));
    await waitFor(()=>expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({operation:"settings",settings:{additionalContacts:[
      {column:"Business Phone 1 Phone Number",type:"phone",label:"Business phone"}]}});
  });
  it("lets managers explicitly map optional contacts and saves no contact values to NXT", async () => {
    state.canManage=true;
    const extended={...snapshot,headers:[...snapshot.headers,"Home phone","Preferred email"],tableRows:snapshot.tableRows.map(row=>[...row,"904-555-0100","avery@example.test"])};
    render(<Panel report={report} snapshot={extended}/>);
    await screen.findByText("Outreach setup",{exact:true});
    fireEvent.click(screen.getByText("Outreach setup",{exact:true}));
    fireEvent.click(screen.getByText("Additional contact details (optional)"));
    fireEvent.change(screen.getByLabelText("Alternate phone number"),{target:{value:"Home phone"}});
    fireEvent.change(screen.getByLabelText("Email address"),{target:{value:"Preferred email"}});
    expect(requests).toHaveLength(0);
    fireEvent.click(screen.getByRole("button",{name:"Save outreach setup"}));
    await waitFor(()=>expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({operation:"settings",settings:{alternatePhoneColumn:"Home phone",emailColumn:"Preferred email"}});
    expect(JSON.stringify(requests[0])).not.toContain("avery@example.test");
    expect(requests.some(r=>r.operation==="submit")).toBe(false);
  });
  it("shows explicitly mapped optional contacts in the guided card, preserving contact warnings", async () => {
    state.settings={...state.settings,alternatePhoneColumn:"Home phone",emailColumn:"Preferred email"};
    const extended={...snapshot,headers:[...snapshot.headers,"Home phone","Preferred email"],tableRows:snapshot.tableRows.map(row=>[...row,"904-555-0100","avery@example.test"])};
    render(<Panel report={report} snapshot={extended}/>);
    fireEvent.click(await screen.findByRole("button",{name:"Start my next call"}));
    const context=screen.getByRole("region",{name:"Current call details"});
    expect(within(context).getByRole("link",{name:"Call 904-555-0100"})).toHaveAttribute("href","tel:9045550100");
    expect(within(context).getByRole("button",{name:"Copy email avery@example.test"})).toBeInTheDocument();
    expect(within(context).getByText(/Review contact restrictions: Do not call/)).toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });
  it("previews alternate-phone coverage beside the main mapping without saving automatically", async () => {
    state.canManage=true;
    const extended={...snapshot,headers:[...snapshot.headers,"Home phone"],
      tableRows:snapshot.tableRows.map(row=>[...row,row[0]==="456"?"904-555-0100":""])};
    render(<Panel report={report} snapshot={extended}/>);
    fireEvent.click(await screen.findByText("Outreach setup",{exact:true}));
    const alternate=screen.getByRole("combobox",{name:"Alternate phone number",exact:true});
    expect(alternate.closest("details").querySelector("summary")).toHaveTextContent("Outreach setup");
    const coverage=screen.getByRole("region",{name:"Contact coverage preview"});
    expect(coverage).toHaveTextContent("1 of 2 identified people");
    expect(coverage).toHaveTextContent("1 has no mapped phone");
    fireEvent.change(alternate,{target:{value:"Home phone"}});
    expect(coverage).toHaveTextContent("2 of 2 identified people");
    expect(coverage).toHaveTextContent("1 relies on the alternate phone");
    expect(coverage).toHaveTextContent("0 have no mapped phone");
    expect(coverage).toHaveTextContent("Changes apply only after Save outreach setup");
    expect(state.settings.alternatePhoneColumn).toBeUndefined();
    expect(requests).toHaveLength(0);
  });
  it("shows an alternate-only phone in the project overview without offering a direct call", async () => {
    state.canManage=true;
    state.settings.alternatePhoneColumn="Home phone";
    const extended={...snapshot,headers:[...snapshot.headers,"Home phone"],
      tableRows:snapshot.tableRows.map(row=>[...row,row[0]==="456"?"904-555-0100":""])};
    render(<Panel report={report} snapshot={extended}/>);
    const name=await screen.findByRole("heading",{name:"Fictional Blake"});
    const card=within(name.closest("article"));
    expect(card.getByText("Alternate phone: 904-555-0100")).toBeInTheDocument();
    expect(card.queryByText(/No phone number/)).not.toBeInTheDocument();
    expect(card.queryByRole("link",{name:/Call/})).not.toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });
  it("does not ask assigned callers to check unmapped preferences before recording outreach", async () => {
    state.settings.restrictionColumn="";
    await mount();
    fireEvent.click(screen.getByRole("button",{name:"Start my next call"}));
    const context=screen.getByRole("region",{name:"Current call details"});
    expect(context).not.toHaveTextContent("Check contact preferences in NXT before calling.");
    expect(context).not.toHaveTextContent("not mapped");
    expect(context).not.toHaveTextContent("missing values are not permission");
    fireEvent.click(screen.getByRole("button", {name:"Record outreach"}));
    fireEvent.click(screen.getByRole("radio",{name:"Reached",exact:true}));
    fireEvent.change(screen.getByLabelText("Next step"),{target:{value:"complete"}});
    fireEvent.change(screen.getByLabelText("Notes"),{target:{value:"Fictional conversation with the assigned person."}});
    fireEvent.click(screen.getByLabelText(/I confirm this records/));
    fireEvent.click(screen.getByRole("button",{name:"Save & next (local only)"}));
    await waitFor(()=>expect(requests.map(r=>r.operation)).toEqual(["record"]));
  });
  it("shows a compact useful pledge reminder in the list and guided call, without a live lookup", async () => {
    state.settings.showPledgeContext = true;
    const extended = { ...snapshot,
      headers: [...snapshot.headers, "Gifts 1 1 Installments 1 1 Installment Balance", "Gifts 1 1 Installments 1 1 Installment Date Due"],
      tableRows: snapshot.tableRows.map((row) => [...row, row[0] === "123" ? "50.00" : "0", "11/1/2026"]),
    };
    render(<Panel report={report} snapshot={extended} />);
    fireEvent.click(await screen.findByText("Donor briefing", {selector:"summary"}));
    const reminder = screen.getByRole("complementary", { name: "Saved pledge reminders" });
    expect(reminder).toHaveTextContent("Past due pledge payment $50.00 remaining / Due Nov 1, 2026");
    expect(reminder).toHaveTextContent("Recent payments may not appear yet");
    fireEvent.click(screen.getByRole("button", { name: /Start.*call/i }));
    expect(within(screen.getByRole("region", { name: "Current call details" })).getByText("Past due pledge payment")).toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });
  it("opens and focuses the requested setup field without saving or contacting NXT", async () => {
    state.canManage = true;
    await mount();
    fireEvent.click(screen.getByText(/Setup & readiness/));
    fireEvent.click(screen.getByRole("button", {name:"Edit phone numbers"}));
    expect(screen.getByLabelText("Phone number")).toHaveFocus();
    expect(screen.getByLabelText("Phone number").closest("details")).toHaveAttribute("open");
    expect(requests).toHaveLength(0);
  });
  it("missing NXT connection and mapping do not block saving a local outcome", async () => {
    state.nxtReadiness={state:"saved",checkedAt:"2026-11-21T15:00:00Z",callers:[{id:8,name:"Fictional Caller",connection:"not_connected",fundraiserMapped:false}]};
    await mount();
    completeForm();
    fireEvent.click(screen.getByRole("button",{name:"Save outcome only"}));
    await waitFor(() => expect(requests.map(r => r.operation)).toEqual(["record"]));
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
  it("focuses the outcome form and returns to the original caller row on cancel", async () => {
    await mount();
    const opener = screen.getByRole("button", { name: "Record outcome" });
    fireEvent.click(opener);
    expect(screen.getByRole("button", {name:"Record outreach"})).toHaveFocus();
    fireEvent.click(screen.getByRole("button", {name:"Record outreach"}));
    expect(screen.getByRole("radio", { name: "Reached", exact: true })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(opener).toHaveFocus();
    expect(requests).toHaveLength(0);
  });
  it("defaults callers to their own queue, deduplicates and shows restrictions", async () => {
    await mount();
    expect(screen.getByLabelText("Queue")).toHaveValue("mine");
    expect(
      screen.getAllByRole("heading", { name: "Fictional Avery" }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole("heading", { name: "Fictional Blake" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Review contact restrictions: Do not call/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Assign caller")).not.toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });
  it("saves locally without an NXT request and closes the completed form", async () => {
    await mount();
    completeForm();
    fireEvent.click(screen.getByRole("button", { name: "Save outcome only" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved in app only. Your outcome is saved. No NXT action has been submitted for it."));
    expect(requests.map((r) => r.operation)).toEqual(["record"]);
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
  it("saves before submitting, confirms NXT separately, and double-clicks do not resend", async () => {
    await mount();
    completeForm();
    const submit = screen.getByRole("button", {
      name: "Save & submit NXT action",
    });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await screen.findByText(
      "Confirmed in NXT. The NXT action is confirmed. Nothing was sent to the constituent.",
    );
    expect(requests.map((r) => r.operation)).toEqual(["record", "submit"]);
    expect(requests[1]).toMatchObject({
      eventId: requests[0].result.eventId,
      confirm: true,
    });
  });
  it("keeps the form and same event identity when a save fails", async () => {
    await mount();
    completeForm();
    reply = () =>
      Response.json({ error: "Reload saved status" }, { status: 409 });
    fireEvent.click(screen.getByRole("button", { name: "Save outcome only" }));
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Notes")).toHaveValue(
      "Fictional conversation.",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Reload saved status" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save outcome only" }));
    await screen.findByRole("alert");
    expect(requests[1].result.eventId).toBe(requests[0].result.eventId);
  });
  it("preserves a saved outcome when NXT fails and exposes verification, not a replacement", async () => {
    await mount();
    completeForm();
    reply = (body) => {
      if (body.operation === "record") {
        state.tasks[0].events = [
          {
            id: body.result.eventId,
            actorId: 8,
            actorName: "Fictional Caller",
            result: body.result,
            state: "review",
          },
        ];
        return Response.json({ id: body.result.eventId });
      }
      return Response.json(
        { state: "review", message: "Outcome saved; verify existing action." },
        { status: 202 },
      );
    };
    fireEvent.click(
      screen.getByRole("button", { name: "Save & submit NXT action" }),
    );
    await screen.findByRole("alert");
    fireEvent.click(
      screen.getByRole("button", { name: "Reload saved status" }),
    );
    await screen.findByRole("button", { name: "Verify existing action only" });
    expect(
      screen.queryByRole("button", {
        name: "Submit this saved outcome to NXT",
      }),
    ).not.toBeInTheDocument();
    expect(requests).toHaveLength(2);
  });
  it("requires a manager to review explicit assignments and cancel does not mutate", async () => {
    state.canManage = true;
    state.callers = [{ id: 8, name: "Fictional Caller" }];
    await mount();
    fireEvent.click(screen.getByLabelText("Select Fictional Blake"));
    fireEvent.change(screen.getByLabelText("Assign caller"), {
      target: { value: "8" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
    expect(requests).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(requests).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm assignments" }),
    );
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({
      operation: "assign",
      people: [{ constituentId: "456", version: 0 }],
      assigneeId: 8,
      snapshotAt: snapshot.generatedAt,
    });
  });
  it("clears a stale confirmation when the filter changes", async () => {
    state.canManage = true;
    state.callers = [{ id: 8, name: "Fictional Caller" }];
    await mount();
    fireEvent.click(
      screen.getByRole("button", { name: "Select up to 100 matching people" }),
    );
    fireEvent.change(screen.getByLabelText("Assign caller"), {
      target: { value: "8" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review assignments" }));
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "all" },
    });
    expect(
      screen.queryByRole("button", { name: "Confirm assignments" }),
    ).not.toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });
  it("blocks new outcomes for a missing query member but keeps history visible", async () => {
    state.tasks[0].inCurrentQuery = false;
    state.tasks[0].events = [
      {
        id: ids.event,
        actorId: 8,
        actorName: "Fictional Caller",
        result,
        state: "confirmed",
        actionId: "909",
      },
    ];
    await mount();
    expect(
      screen.getByRole("button", { name: "Record outcome" }),
    ).toBeDisabled();
    expect(screen.getByText(/^Confirmed in NXT: 909\./)).toBeInTheDocument();
  });
  it("rejects a stale server snapshot and offers reload instead of editing stale data", async () => {
    state.snapshotAt = "different";
    render(<Panel report={report} snapshot={snapshot} />);
    await screen.findByRole("alert");
    expect(
      screen.queryByRole("button", { name: "Record outcome" }),
    ).not.toBeInTheDocument();
    expect(requests).toHaveLength(0);
  });
  it("shows setup only to managers and requires a mapped name and deadline", async () => {
    state.canManage = true;
    state.settings = null;
    state.settingsVersion = 0;
    render(<Panel report={report} snapshot={snapshot} />);
    const save = await screen.findByRole("button", {
      name: "Save outreach setup",
    });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Constituent name"), {
      target: { value: "Name" },
    });
    fireEvent.change(screen.getByLabelText("Project deadline"), {
      target: { value: "2026-12-31" },
    });
    expect(save).toBeEnabled();
  });
  it.each([
    ["draft", undefined, "Saved in app only", "Submit this saved outcome to NXT"],
    ["confirmed", undefined, "Confirmed in NXT", null],
    ["confirmed", "nxt_existing", "Existing NXT action linked", null],
    ["processing", undefined, "Needs NXT verification", "Verify existing action only"],
    ["review", "nxt_existing", "Needs NXT verification", "Verify existing action only"],
    ["unrecognized", undefined, "Needs NXT verification", "Verify existing action only"],
  ])("uses clear history wording for %s / %s without altering recovery controls", async (eventState, source, label, action) => {
    state.tasks[0].events = [{id:ids.event,actorId:8,actorName:"Fictional Caller",
      result:{...result,source},state:eventState,actionId:eventState === "confirmed" ? "909" : null}];
    await mount();
    const history = within(screen.getByRole("heading", {name:"Fictional Avery",exact:true}).closest("article"));
    fireEvent.click(history.getByText("1 recorded outcome(s)"));
    expect(history.getByText(new RegExp(`^${label}[.:]`))).toBeInTheDocument();
    for (const name of ["Submit this saved outcome to NXT", "Verify existing action only"]) {
      if (name === action) expect(history.getByRole("button", {name})).toBeEnabled();
      else expect(history.queryByRole("button", {name})).not.toBeInTheDocument();
    }
    expect(requests).toEqual([]);
  });
  it.each(["draft", "review"])("shows another staff member's %s status without exposing their write controls", async eventState => {
    state.tasks[0].events = [{id:ids.event,actorId:9,actorName:"Fictional Colleague",result,state:eventState}];
    await mount();
    const history = within(screen.getByRole("heading", {name:"Fictional Avery",exact:true}).closest("article"));
    fireEvent.click(history.getByText("1 recorded outcome(s)"));
    expect(history.getByText(/Only the staff member who recorded it can/)).toBeInTheDocument();
    expect(history.queryByRole("button", {name:"Submit this saved outcome to NXT"})).not.toBeInTheDocument();
    expect(history.queryByRole("button", {name:"Verify existing action only"})).not.toBeInTheDocument();
    expect(requests).toEqual([]);
  });
  it("keeps specific provider recovery guidance alongside the canonical saved status", async () => {
    state.tasks[0].events = [{id:ids.event,actorId:8,actorName:"Fictional Caller",result,state:"draft"}];
    const message = "Resolve your earlier saved NXT submission for this constituent first, then submit this same saved outcome.";
    reply = () => Response.json({state:"draft",message});
    await mount();
    fireEvent.click(screen.getByText("1 recorded outcome(s)"));
    fireEvent.click(screen.getByRole("button", {name:"Submit this saved outcome to NXT"}));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(`Saved in app only. ${message}`));
    expect(requests.map(request => request.operation)).toEqual(["submit"]);
    expect(screen.queryByText(/^Confirmed in NXT[.:]/)).not.toBeInTheDocument();
  });
  it("does not claim a successful local save when the reload has no matching outcome", async () => {
    reply = body => Response.json({id:body.result.eventId});
    await mount(); completeForm();
    fireEvent.click(screen.getByRole("button", {name:"Save outcome only"}));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved outcome not yet verified. Reload saved outreach before continuing; do not record a replacement."));
    expect(requests.map(request => request.operation)).toEqual(["record"]);
    expect(state.tasks[0].events).toEqual([]);
  });
});
