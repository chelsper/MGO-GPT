import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  AddOutreachPerson,
  RemoveOutreachPerson,
} from "./OutreachRosterControls";
import Panel from "./ProjectOutreachPanel";
import { report, snapshot, saved } from "../../test/fixtures/projectOutreach";
const person = {
  constituentId: "789",
  name: "Fictional Morgan",
  lookupId: "00789",
  phones: ["555-0102"],
  emails: [],
  alternatePhones: [],
  restrictions: [],
};
let state, posts, onSave;
beforeEach(() => {
  state = {
    ...structuredClone(saved),
    canManage: true,
    callers: [{ id: 8, name: "Fictional Caller" }],
  };
  posts = [];
  onSave = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, options = {}) => {
      if (options.method !== "POST") return Response.json(state);
      const body = JSON.parse(options.body);
      posts.push(body);
      return Response.json(
        body.operation === "searchPeople"
          ? { people: [person] }
          : { person, fingerprint: "a".repeat(64) },
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("app-only outreach roster controls", () => {
  const mountAdd = () =>
    render(
      <AddOutreachPerson
        endpoint="/outreach"
        report={report}
        saved={state}
        busy={false}
        onSave={onSave}
      />,
    );
  async function search() {
    fireEvent.click(
      screen.getByRole("button", { name: "Add person from NXT" }),
    );
    fireEvent.change(screen.getByLabelText("Name or constituent ID"), {
      target: { value: "Morgan" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search NXT" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Fictional Morgan/ }),
    );
    await screen.findByRole("button", { name: "Choose another person" });
  }
  it("looks up only on request and requires person, caller, date, and explicit confirmation", async () => {
    mountAdd();
    expect(posts).toEqual([]);
    await search();
    expect(posts.map((p) => p.operation)).toEqual([
      "searchPeople",
      "checkPerson",
    ]);
    expect(onSave).not.toHaveBeenCalled();
    const confirm = screen.getByRole("button", {
      name: "Confirm app-only addition & assignment",
    });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Assign to"), {
      target: { value: "8" },
    });
    fireEvent.click(confirm);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "addPerson",
        constituentId: "789",
        fingerprint: "a".repeat(64),
        assigneeId: 8,
        dueDate: "2026-12-31",
        confirm: true,
      }),
    );
    expect(onSave.mock.calls[0][0]).not.toHaveProperty("name");
  });
  it("cancels without an assignment or NXT write and warns about existing/removed people", async () => {
    state.tasks.push({
      ...state.tasks[0],
      constituentId: "789",
      removed: { reason: "Not this cycle" },
    });
    mountAdd();
    await search();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Use the Removed filter",
    );
    expect(
      screen.queryByRole("button", {
        name: "Confirm app-only addition & assignment",
      }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onSave).not.toHaveBeenCalled();
  });
  it("requires a removal reason and preserves the saved version in the request", () => {
    render(
      <RemoveOutreachPerson
        task={state.tasks[0]}
        saved={state}
        busy={false}
        onSave={onSave}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Remove from outreach" }),
    );
    expect(
      screen.getByRole("button", { name: "Confirm removal" }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason for removal"), {
      target: { value: "Already assigned in another project" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm removal" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "removePerson",
        taskId: state.tasks[0].id,
        version: 1,
        reason: "Already assigned in another project",
      }),
    );
  });
  it.each(["draft", "processing", "review"])(
    "disables removal while %s updates need attention",
    (status) => {
      const task = { ...state.tasks[0], events: [{ state: status }] };
      render(
        <RemoveOutreachPerson
          task={task}
          saved={state}
          busy={false}
          onSave={onSave}
        />,
      );
      expect(
        screen.getByRole("button", { name: "Remove from outreach" }),
      ).toBeDisabled();
      expect(onSave).not.toHaveBeenCalled();
    },
  );
  it("offers an explicit restore preserving original caller and due date", () => {
    const task = { ...state.tasks[0], removed: { reason: "Not this cycle" } };
    render(
      <RemoveOutreachPerson
        task={task}
        saved={state}
        busy={false}
        onSave={onSave}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Restore to outreach" }),
    );
    expect(screen.getByText(/Restore Fictional Avery to/)).toHaveTextContent(
      task.dueDate,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm restore" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ operation: "restorePerson", taskId: task.id }),
    );
  });
  it("keeps removed people out of active rows and exposes restore only in the manager filter", async () => {
    state.tasks[0] = {
      ...state.tasks[0],
      removed: { reason: "Not this cycle" },
      inCurrentQuery: false,
    };
    render(<Panel report={report} snapshot={snapshot} />);
    await screen.findByRole("button", { name: "Add person from NXT" });
    expect(
      screen.queryByRole("heading", { name: "Fictional Avery" }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "removed" },
    });
    const card = within(
      screen
        .getByRole("heading", { name: "Fictional Avery" })
        .closest("article"),
    );
    expect(
      card.getByRole("button", { name: "Restore to outreach" }),
    ).toBeEnabled();
    expect(card.getByRole("checkbox")).toBeDisabled();
    expect(posts).toEqual([]);
  });
  it("shows an app-only person in the caller's list without manager controls", async () => {
    state.canManage = false;
    state.manualPeople = [person];
    state.tasks = [
      {
        ...state.tasks[0],
        constituentId: "789",
        name: person.name,
        manuallyAdded: true,
      },
    ];
    render(<Panel report={report} snapshot={snapshot} callerMode />);
    await screen.findByRole("heading", { name: person.name });
    expect(
      screen.queryByRole("button", { name: "Add person from NXT" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove from outreach" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open call details" }),
    ).toBeEnabled();
    expect(posts).toEqual([]);
  });
  it("does not offer add/remove controls in workspace preview", async () => {
    state.canManage = false;
    state.canRecord = false;
    render(
      <Panel
        report={report}
        snapshot={snapshot}
        callerMode
        previewUserId={8}
      />,
    );
    await waitFor(() =>
      expect(
        screen.queryByText("Loading saved outreach..."),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: "Add person from NXT" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove from outreach" }),
    ).not.toBeInTheDocument();
  });
  it("verifies a manager's addition against saved status rather than trusting the POST response", async () => {
    render(<Panel report={report} snapshot={snapshot} />);
    await screen.findByRole("button", { name: "Add person from NXT" });
    await search();
    fireEvent.change(screen.getByLabelText("Assign to"), {
      target: { value: "8" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Confirm app-only addition & assignment",
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "not yet confirmed in saved outreach",
      ),
    );
    expect(posts.map((p) => p.operation)).toEqual([
      "searchPeople",
      "checkPerson",
      "addPerson",
    ]);
    expect(state.tasks.some((task) => task.constituentId === "789")).toBe(
      false,
    );
  });
  it("shows successful additions once and then hides/restores them with saved history", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options = {}) => {
        if (options.method !== "POST") return Response.json(state);
        const body = JSON.parse(options.body);
        posts.push(body);
        if (body.operation === "searchPeople")
          return Response.json({ people: [person] });
        if (body.operation === "checkPerson")
          return Response.json({ person, fingerprint: "a".repeat(64) });
        if (body.operation === "addPerson") {
          state.tasks.push({
            ...state.tasks[0],
            id: "new-task",
            constituentId: "789",
            name: person.name,
            manuallyAdded: true,
          });
          state.manualPeople = [person];
          state.settingsVersion++;
          return Response.json({ id: "new-task" });
        }
        const task = state.tasks.find((task) => task.id === body.taskId);
        task.removed =
          body.operation === "removePerson" ? { reason: body.reason } : null;
        task.inCurrentQuery = !task.removed;
        task.version++;
        state.settingsVersion++;
        state.manualPeople = task.removed ? [] : [person];
        return Response.json({ id: task.id });
      }),
    );
    render(<Panel report={report} snapshot={snapshot} />);
    await screen.findByRole("button", { name: "Add person from NXT" });
    await search();
    fireEvent.change(screen.getByLabelText("Assign to"), {
      target: { value: "8" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Confirm app-only addition & assignment",
      }),
    );
    const heading = await screen.findByRole("heading", { name: person.name });
    const card = within(heading.closest("article"));
    fireEvent.click(card.getByRole("button", { name: "Remove from outreach" }));
    fireEvent.change(card.getByLabelText("Reason for removal"), {
      target: { value: "Fictional reason" },
    });
    fireEvent.click(card.getByRole("button", { name: "Confirm removal" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: person.name }),
      ).not.toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "removed" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Restore to outreach" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm restore" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: person.name }),
      ).not.toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "open" },
    });
    expect(screen.getAllByRole("heading", { name: person.name })).toHaveLength(
      1,
    );
    expect(posts.map((p) => p.operation)).toEqual([
      "searchPeople",
      "checkPerson",
      "addPerson",
      "removePerson",
      "restorePerson",
    ]);
  });
});
