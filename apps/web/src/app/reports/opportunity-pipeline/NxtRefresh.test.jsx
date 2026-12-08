import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import NxtRefresh from "./NxtRefresh";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
const complete = { accepted: true, status: "complete", fetched: 5, publishedAt: "2026-12-07T12:00:00Z" };
describe("NXT pipeline refresh control", () => {
  it("holds refresh controls while an administrator edit awaits confirmation", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "complete", pendingAdminChange: true,
      message: "An administrator edit needs confirmation." }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByText("More refresh options"));
    expect(screen.getByRole("button", { name: "Refresh from NXT" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Refresh query prospects" })).toBeDisabled();
    expect(screen.getByText("An administrator edit needs confirmation.")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("shows durable background continuation after reopening and can pause it without a scan", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ accepted: true, status: "running", canResume: true, backgroundEnabled: false }));
    vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "running", canResume: true, backgroundEnabled: true }} canRefresh onChanged={vi.fn()} />);
    expect(screen.getByText(/Refresh will continue in the background/)).toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Pause background refresh" }));
    await waitFor(() => expect(screen.queryByText(/Refresh will continue in the background/)).not.toBeInTheDocument());
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ action: "pause" }); expect(fetch).toHaveBeenCalledOnce();
  });
  it("does not claim a failed Pause stopped background work", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<NxtRefresh source={{ status: "running", canResume: true, backgroundEnabled: true }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Pause background refresh" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
    expect(screen.getByText(/Refresh will continue in the background/)).toBeInTheDocument();
  });
  it("explains the bounded background limit without claiming completion", () => {
    render(<NxtRefresh source={{ status: "running", canResume: true, backgroundLimitReached: true }} canRefresh onChanged={vi.fn()} />);
    expect(screen.getByText(/Background refresh reached its batch limit/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resume NXT refresh" })).toBeEnabled();
    expect(screen.queryByText(/Refresh complete/)).not.toBeInTheDocument();
  });
  it("explains reconciliation and review without claiming missing records were deleted", () => {
    render(<NxtRefresh source={{ ...complete, mode: "query", queryConstituentCount: 2, queryRecheckedCount: 1, missingOpportunities: 2 }} canRefresh onChanged={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("and 1 person from the previous query");
    expect(screen.getByRole("status")).toHaveTextContent("2 saved opportunities were not returned by NXT");
    expect(screen.getByRole("status")).toHaveTextContent("outside active totals");
    expect(screen.getByText(/regular new-and-changed refresh cannot detect every deletion/)).toBeInTheDocument();
  });
  it("offers a query-only check without claiming the whole pipeline was rechecked", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ ...complete, mode: "query", queryConstituentCount: 2,
      publicationScope: "query", globalCheckedAt: "2026-12-01T12:00:00Z" })); vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={vi.fn()} />);
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("More refresh options")); fireEvent.click(screen.getByRole("button", { name: "Refresh query prospects" }));
    expect(await screen.findByText(/5 opportunities checked for 2 query prospects/)).toBeInTheDocument();
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ action: "query" });
    expect(screen.getByText(/Last pipeline-wide check:/)).toBeInTheDocument();
    expect(screen.getByText(/Other saved opportunities were not rechecked/)).toBeInTheDocument();
  });
  it("disables targeted refresh during edits and asks before replacing an unfinished scan", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch); vi.spyOn(window, "confirm").mockReturnValue(false);
    const view = render(<NxtRefresh source={{ status: "running" }} disabled canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByText("More refresh options"));
    expect(screen.getByRole("button", { name: "Refresh query prospects" })).toBeDisabled();
    view.rerender(<NxtRefresh source={{ status: "running" }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh query prospects" }));
    expect(window.confirm).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
  });
  it("honors the query polling delay and keeps pause available", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ accepted: true, status: "running", mode: "query", phase: "query",
      nextTurnAt: new Date(Date.now() + 3000).toISOString(), canResume: true }))); vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByText("More refresh options")); fireEvent.click(screen.getByRole("button", { name: "Refresh query prospects" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2999); }); expect(fetch).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("Preparing your query's prospect list");
    fireEvent.click(screen.getByRole("button", { name: "Pause after this batch" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(fetch.mock.calls.map(call => JSON.parse(call[1].body).action)).toEqual(["query", "pause", "pause"]);
    expect(screen.getByRole("button", { name: "Resume NXT refresh" })).toBeEnabled();
  });
  it("never contacts NXT on page open, and hides mutation controls for viewers", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "idle" }} canRefresh={false} onChanged={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Refresh from NXT" })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("explicitly starts then continues bounded turns and reloads only after completion", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ accepted: true, status: "running", fetched: 2, canResume: true }))
      .mockResolvedValueOnce(Response.json(complete)); vi.stubGlobal("fetch", fetch);
    const reload = vi.fn(); render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={reload} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" }));
    expect(await screen.findByText(/Refresh complete: 5/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(fetch.mock.calls.map(call => JSON.parse(call[1].body).action)).toEqual(["start", "continue"]);
    expect(reload).toHaveBeenCalledOnce();
  });
  it("pauses after the in-flight batch and resumes instead of starting over", async () => {
    let finish;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(Response.json({ accepted: false, status: "idle" }))
      .mockResolvedValueOnce(Response.json({ accepted: true, status: "running", canResume: true, backgroundEnabled: false }))
      .mockResolvedValueOnce(Response.json(complete));
    vi.stubGlobal("fetch", fetch); const reload = vi.fn();
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={reload} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause after this batch" }));
    finish(Response.json({ accepted: true, status: "running", fetched: 2, canResume: true }));
    expect(await screen.findByRole("button", { name: "Resume NXT refresh" })).toBeInTheDocument();
    expect(fetch.mock.calls.map(call => JSON.parse(call[1].body).action)).toEqual(["start", "pause", "pause"]);
    fireEvent.click(screen.getByRole("button", { name: "Resume NXT refresh" }));
    expect(await screen.findByText(/Refresh complete/)).toBeInTheDocument();
    expect(JSON.parse(fetch.mock.calls[3][1].body).action).toBe("continue");
  });
  it("stops on provider pauses and preserves the existing report", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ accepted: true, status: "paused", canResume: true, fetched: 2,
      message: "NXT has paused requests.", retryAt: "2099-01-01" })); vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" }));
    expect(await screen.findByText("NXT has paused requests.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resume NXT refresh" })).toBeDisabled();
    expect(fetch).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Refresh complete/)).not.toBeInTheDocument();
  });
  it("does not retry rejected or failed requests automatically", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("Connection interrupted")); vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Connection interrupted");
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh from NXT" })).toBeEnabled());
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("prevents refresh while edits are open and stops continuing when unmounted", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const view = render(<NxtRefresh source={{ status: "idle" }} canRefresh disabled onChanged={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Refresh from NXT" })).toBeDisabled();
    view.unmount();
    let finish;
    fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const active = render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" })); active.unmount();
    finish(Response.json({ accepted: true, status: "running", fetched: 1 }));
    await new Promise(resolve => setTimeout(resolve, 0)); expect(fetch).toHaveBeenCalledOnce();
  });
  it("paces continuation turns and honors pause while waiting", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ accepted: true, status: "running", fetched: 2, canResume: true })));
    vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(fetch).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Pause after this batch" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(fetch.mock.calls.map(call => JSON.parse(call[1].body).action)).toEqual(["start", "pause", "pause"]);
    expect(screen.getByRole("button", { name: "Resume NXT refresh" })).toBeInTheDocument();
  });
  it("offers an explicit confirmed full check without exposing it to viewers", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const fetch = vi.fn().mockResolvedValue(Response.json(complete)); vi.stubGlobal("fetch", fetch);
    render(<NxtRefresh source={{ status: "complete" }} canRefresh onChanged={vi.fn()} />);
    fireEvent.click(screen.getByText("More refresh options"));
    fireEvent.click(screen.getByRole("button", { name: "Check all opportunities" }));
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Check all opportunities" }));
    expect(await screen.findByText(/Refresh complete: 5/)).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ action: "full" });
  });
  it("describes an empty change check without suggesting that the report is empty", () => {
    render(<NxtRefresh source={{ ...complete, mode: "incremental", fetched: 0 }} canRefresh={false} onChanged={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("no new or changed opportunities found");
    expect(screen.queryByText("More refresh options")).not.toBeInTheDocument();
  });
  it("shows opportunity updates before name checks finish and allows a safe pause", async () => {
    vi.useFakeTimers();
    const ready = { accepted: true, status: "running", phase: "names", opportunitiesPublished: true,
      namesRemaining: 8, namesUpdated: 0, fetched: 5, canResume: true, publishedAt: complete.publishedAt };
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json(ready))); vi.stubGlobal("fetch", fetch);
    const reload = vi.fn();
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={reload} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("Opportunity updates are ready. 8 donor names left to check.");
    fireEvent.click(screen.getByRole("button", { name: "Pause after this batch" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(fetch.mock.calls.map(call => JSON.parse(call[1].body).action)).toEqual(["start", "pause", "pause"]);
    expect(screen.getByRole("status")).toHaveTextContent("resume when ready");
    expect(screen.getByRole("button", { name: "Resume NXT refresh" })).toBeEnabled();
  });
  it("paces name-only report reloads rather than reloading the entire report every batch", async () => {
    vi.useFakeTimers();
    const names = updated => Response.json({ accepted: true, status: "running", phase: "names", opportunitiesPublished: true,
      namesRemaining: 80 - updated, namesUpdated: updated, fetched: 5, canResume: true, publishedAt: complete.publishedAt });
    const fetch = vi.fn().mockResolvedValueOnce(names(0)).mockResolvedValueOnce(names(8)).mockResolvedValueOnce(names(40))
      .mockResolvedValueOnce(Response.json({ ...complete, opportunitiesPublished: true }));
    vi.stubGlobal("fetch", fetch); const reload = vi.fn();
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={reload} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(reload).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(reload).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(reload).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(reload).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("status")).toHaveTextContent("Refresh complete");
  });
});
