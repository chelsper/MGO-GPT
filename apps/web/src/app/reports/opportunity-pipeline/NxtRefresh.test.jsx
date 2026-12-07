import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import NxtRefresh from "./NxtRefresh";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const complete = { accepted: true, status: "complete", fetched: 5, publishedAt: "2026-12-07T12:00:00Z" };
describe("NXT pipeline refresh control", () => {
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
    expect(await screen.findByText(/Refresh complete: 5/)).toBeInTheDocument();
    expect(fetch.mock.calls.map(call => JSON.parse(call[1].body).action)).toEqual(["start", "continue"]);
    expect(reload).toHaveBeenCalledOnce();
  });
  it("pauses after the in-flight batch and resumes instead of starting over", async () => {
    let finish;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(Response.json(complete));
    vi.stubGlobal("fetch", fetch); const reload = vi.fn();
    render(<NxtRefresh source={{ status: "idle" }} canRefresh onChanged={reload} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from NXT" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause after this batch" }));
    finish(Response.json({ accepted: true, status: "running", fetched: 2, canResume: true }));
    expect(await screen.findByRole("button", { name: "Resume NXT refresh" })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Resume NXT refresh" }));
    expect(await screen.findByText(/Refresh complete/)).toBeInTheDocument();
    expect(JSON.parse(fetch.mock.calls[1][1].body).action).toBe("continue");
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
});
