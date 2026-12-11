import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import Practice from "./OutreachPractice";
import Panel from "./ProjectOutreachPanel";
import { createOutreachPractice } from "@/utils/outreachPractice";

let fetch, storage;
beforeEach(() => {
  fetch = vi.fn(() => { throw new Error("Practice made a network request"); }); vi.stubGlobal("fetch", fetch);
  storage = vi.spyOn(Storage.prototype, "setItem");
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup(); expect(fetch).not.toHaveBeenCalled(); expect(storage).not.toHaveBeenCalled();
  vi.unstubAllGlobals(); vi.restoreAllMocks();
});
const card = () => within(screen.getByRole("article", { name: "Practice Avery" }));
async function start() { render(<Practice />); await screen.findByRole("article", { name: "Practice Avery" }); }
it("shows fictional full briefings with no live profile, call, copy or management controls", async () => {
  await start();
  expect(screen.getByRole("region", { name: "Practice safety notice" })).toBeVisible();
  expect(await card().findByText(/Example lifetime giving/)).toBeVisible();
  expect(card().getByText(/Example pledge/)).toBeVisible();
  expect(document.querySelector('a[href^="tel:"],a[href^="mailto:"],a[href*="blackbaud"]')).toBeNull();
  expect(screen.queryByRole("button", { name: /^Copy / })).not.toBeInTheDocument();
});
it("simulates submission in the real form and resets all temporary history", async () => {
  await start(); fireEvent.click(card().getByRole("button", { name: "Other outcome", exact: true }));
  expect(screen.getByRole("button", { name: "Go to my notes" })).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "Spoke with them", exact: true }));
  fireEvent.change(screen.getByLabelText("Is another contact needed?"), { target: { value: "complete" } });
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Fictional practice call" } });
  const submit = screen.getByRole("button", { name: "Save practice action" });
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/I confirm this records/)); fireEvent.click(submit); fireEvent.click(submit);
  const confirmation = await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(within(confirmation).getByText("No real NXT action is created in practice.")).toBeVisible();
  fireEvent.click(card().getByText("1 recorded outcome(s)"));
  expect(card().getByText(/Practice result saved. No real NXT action was created/)).toBeVisible();
  const restored = new Event("pageshow"); Object.defineProperty(restored, "persisted", { value: true });
  fireEvent(window, restored);
  await screen.findByRole("article", { name: "Practice Avery" });
  expect(screen.queryByText("1 recorded outcome(s)")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Restart practice" }));
  await screen.findByRole("article", { name: "Practice Avery" });
  expect(screen.queryByText("1 recorded outcome(s)")).not.toBeInTheDocument();
  expect(card().getByRole("button", { name: "No action needed", exact: true })).toBeEnabled();
});
it("requires a reason, simulates app-only closure and permits reopening", async () => {
  await start(); fireEvent.click(card().getByRole("button", { name: "No action needed", exact: true }));
  expect(screen.getByRole("button", { name: "Save practice decision" })).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: "Other", exact: true }));
  fireEvent.change(screen.getByLabelText("Explanation (required)"), { target: { value: "Fictional reason" } });
  fireEvent.click(screen.getByRole("button", { name: "Save practice decision" }));
  await card().findByRole("region", { name: "Saved assignment confirmation" });
  expect(screen.queryByText("1 recorded outcome(s)")).not.toBeInTheDocument();
  fireEvent.click(card().getByRole("button", { name: "Reopen assignment" }));
  expect(await card().findByRole("button", { name: "Other outcome", exact: true })).toBeEnabled();
});
it("shows three example actions, requires review, and simulates linking without an NXT lookup", async () => {
  await start(); fireEvent.click(card().getByRole("button", { name: "Already recorded in NXT", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Show example actions" }));
  const recent = await screen.findByRole("list", { name: "Recent completed actions" });
  expect(within(recent).getAllByRole("listitem")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "Review action: Example conversation 1" }));
  await screen.findByRole("region", { name: "Verified action details" });
  expect(screen.getByRole("button", { name: "Link example action" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Recorded interaction outcome"), { target: { value: "reached" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Link example action" }));
  await card().findByRole("region", { name: "Saved assignment confirmation" });
});
it("fails closed if its simulation adapter is missing rather than falling back to live services", async () => {
  const practice = createOutreachPractice(); delete practice.request;
  render(<Panel report={practice.report} snapshot={practice.snapshot} callerMode practice={practice} />);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("article")).not.toBeInTheDocument();
});
