import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Briefing from "./OutreachDonorBriefing";
import { saved } from "../../test/fixtures/projectOutreach";
const task = saved.tasks[0];
const person = {briefing:{gift:{cents:150000,date:"2026-11-01",fund:"Fictional Fund"},action:{date:"2026-11-10",summary:"Query action title"}}};
let payload;
const props = {reportKey:"list-fictional",task,person,saved};
beforeEach(()=>{
  payload={taskId:task.id,constituentId:task.constituentId,version:task.version,workspaceUserId:saved.viewerId,revision:saved.revision,
    settingsVersion:saved.settingsVersion,snapshotAt:saved.snapshotAt,incomplete:false,activityCheckedAt:{action:"2026-12-03T12:00:00Z"},sections:[
      {key:"relationship",title:"Connection",text:"The saved business relationship is with Fictional Business.",source:"NXT summary · Checked Dec 2, 2026"},
      {key:"giving",title:"Giving",text:"Recorded lifetime giving is $1,000,000.00.",source:"NXT giving summary · Checked Dec 3, 2026"},
      {key:"action",title:"Last action",text:"Lunch: discussed scholarship plans.",source:"NXT activity · Checked Dec 3, 2026"},
      {key:"pledges",title:"Pledges",text:"3 active pledges with $272,500.00 remaining. Next payment Jan 30, 2027.",source:"Pledge Payments report · Checked Nov 18, 2026"},
    ]};
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json(payload)));
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it.each([false,true])("loads the current person's richer saved portfolio briefing in caller/preview mode %s",async preview=>{
  const state=preview?{...saved,workspace:{id:saved.viewerId,readOnly:true}}:saved;
  render(<Briefing {...props} saved={state}/>);
  expect(screen.getByText(/Last recorded gift:/)).toBeVisible();
  await screen.findByText(/Recorded lifetime giving/);
  expect(screen.getByText(/Fictional Business/)).toBeVisible();
  expect(screen.getByText(/Lunch: discussed scholarship plans/)).toBeVisible();
  expect(screen.getByText(/3 active pledges/)).toBeVisible();
  expect(screen.queryByText(/Query action title/)).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url,options]=fetch.mock.calls[0];
  expect(url).toContain(`/briefing?taskId=${task.id}`);
  expect(url.includes("workspaceId=")).toBe(preview);
  expect(url).not.toContain("constituentId=");
  expect(options.method || "GET").toBe("GET");
});
it("keeps a newer query's action rather than overriding it with an older portfolio check",async()=>{
  payload.activityCheckedAt.action="2000-01-01T12:00:00Z";
  render(<Briefing {...props}/>); await screen.findByText(/Recorded lifetime giving/);
  expect(screen.getAllByText(/Query action title/).length).toBeGreaterThan(0);
  expect(screen.queryByText(/Lunch: discussed/)).not.toBeInTheDocument();
});
it.each(["constituentId","workspaceUserId","taskId","version","revision","settingsVersion","snapshotAt"])("rejects a mismatched %s without showing another person's details",async key=>{
  payload[key]=key==="workspaceUserId"?99:"different";
  render(<Briefing {...props}/>);
  await screen.findByRole("button",{name:"Try briefing again"});
  expect(screen.queryByText(/Fictional Business/)).not.toBeInTheDocument();
  expect(screen.getByText(/Last recorded gift:/)).toBeVisible();
});
it("discards late results when switching people",async()=>{
  let finish;
  fetch.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const view=render(<Briefing {...props}/>);
  view.rerender(<Briefing {...props} task={{...task,id:"22222222-2222-4222-8222-222222222222",constituentId:"456"}} person={null}/>);
  await act(async()=>{finish(Response.json(payload));});
  await waitFor(()=>expect(screen.queryByText(/Loading saved portfolio/)).not.toBeInTheDocument());
  expect(screen.queryByText(/Fictional Business/)).not.toBeInTheDocument();
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
});
it("keeps query facts on failure and retries only on request",async()=>{
  fetch.mockRejectedValueOnce(new Error("Fictional network failure"));
  render(<Briefing {...props}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Try briefing again"}));
  await screen.findByText(/Recorded lifetime giving/);
  expect(screen.getByText(/Last recorded gift:/)).toBeVisible(); expect(fetch).toHaveBeenCalledTimes(2);
});
it("does not load unavailable or hidden assignments",async()=>{
  const view=render(<Briefing {...props} active={false}/>); expect(fetch).not.toHaveBeenCalled();
  view.rerender(<Briefing {...props} task={{...task,inCurrentQuery:false}}/>); expect(fetch).not.toHaveBeenCalled();
});
