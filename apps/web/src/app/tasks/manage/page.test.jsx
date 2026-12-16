import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import Page from "./page";
import { mockTeamRequests } from "../../../../test/fixtures/teamOutreach";
import { teamCounts, teamRows } from "@/utils/outreachManagement";
let fixture;
beforeEach(()=>{
  fixture=mockTeamRequests();
  vi.stubGlobal("fetch",vi.fn(fixture.fetch));
});
afterEach(()=>{ cleanup();vi.unstubAllGlobals(); });
it("counts each assignment once, keeps pending saves separate and exposes app-only reasons",async()=>{
  fixture.data.rows.push({...fixture.data.rows[4], id:"previous",pending:true});
  expect(teamCounts(teamRows(fixture.data))).toMatchObject({all:6,review:2,followup:1,unassigned:1,closed:1,done:1});
  render(<Page/>);
  await screen.findByText("Fictional Blair");
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(screen.getByText("NXT not confirmed")).toBeVisible();
  fireEvent.click(screen.getByText("Reason"));
  expect(screen.getByText("Duplicate outreach")).toBeVisible();
  fireEvent.click(screen.getByText("Show 1 overdue"));
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByRole("link",{name:"Review in Pool"})).toHaveAttribute("href","/prospect-pool?team=1");
  expect(fixture.requests).toHaveLength(1);
});
it("shows a review before saving and confirms the exact assignment on reload",async()=>{
  render(<Page/>);
  fireEvent.click(await screen.findByRole("checkbox",{name:"Fictional Addison"}));
  fireEvent.change(screen.getByLabelText("Assign to"),{target:{value:"8"}});
  fireEvent.click(screen.getByText("Review assignments"));
  const panel=screen.getByRole("region",{name:"Assign project calls"});
  expect(within(panel).getByText("Fictional Addison")).toBeVisible();
  expect(fixture.requests).toHaveLength(1);
  fireEvent.click(screen.getByText("Confirm assignments"));
  await screen.findByText(/Confirmed: 1/);
  expect(fixture.requests.map(r=>r.method)).toEqual(["GET","POST","GET"]);
  expect(screen.getByLabelText("Caller")).toHaveValue("8");
});
it("does not label an unverified save successful or automatically retry",async()=>{
  render(<Page/>);
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Assign to"),{target:{value:"8"}});
  fireEvent.click(screen.getByText("Review assignments"));
  fetch.mockResolvedValueOnce(Response.json({changed:1}));
  fireEvent.click(screen.getByText("Confirm assignments"));
  expect(await screen.findByRole("alert")).toHaveTextContent("could not confirm");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("article")).toBeNull();
});
it("never displays a roster after access is revoked",async()=>{
  render(<Page/>);
  await screen.findByText("Fictional Addison");
  fetch.mockResolvedValueOnce(Response.json({}, {status:403}));
  fireEvent.click(screen.getByText("Reload"));
  expect(await screen.findByRole("alert")).toHaveTextContent("own workspace");
  expect(screen.queryByRole("article")).toBeNull();
});
