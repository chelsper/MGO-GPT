import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import OutreachBriefing from "./OutreachBriefing";
import Panel from "./ProjectOutreachPanel";
import { report, saved, snapshot } from "../../test/fixtures/projectOutreach";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const details = {gift:{cents:150000,date:"2026-11-20",fund:"Fictional Scholarship Fund"},action:{date:"2026-11-25",summary:"Discussed a campus visit",type:"Phone Call",status:"Completed",notes:"Send dates for January"}};
it("shows a readable briefing with expandable source facts and update date", () => {
  render(<OutreachBriefing context={details} today="2026-12-01" updatedAt="2026-12-01T17:00:00Z" />);
  const brief = screen.getByRole("region",{name:"Donor briefing"});
  expect(brief).toHaveTextContent("Last recorded gift: $1,500.00 on Nov 20, 2026 to Fictional Scholarship Fund.");
  expect(brief).toHaveTextContent("Discussed a campus visit");
  expect(brief).toHaveTextContent("Call list updated Dec 1, 2026");
  fireEvent.click(screen.getByText("Gift and action details"));
  expect(screen.getByText("Send dates for January")).toBeVisible();
  expect(brief).not.toHaveTextContent("AI");
  expect(brief).toHaveClass("donor-briefing");
  expect(within(brief).getAllByRole("term").map(node => node.textContent)).toContain("Last action");
  expect(brief.querySelector(".donor-briefing__sections")).not.toBeNull();
});
it("renders notes as text, not executable markup", () => {
  render(<OutreachBriefing context={{action:{summary:"<img src=x onerror=alert(1)>"}}} today="2026-12-01" />);
  fireEvent.click(screen.getByText("Gift and action details"));
  expect(screen.getAllByText(/<img src=x onerror=alert\(1\)>/)).toHaveLength(2);
  expect(document.querySelector("img")).toBeNull();
});
it("shows missing and conflicting information without claiming no activity", () => {
  render(<OutreachBriefing context={{giftNeedsReview:true,actionNeedsReview:true}} today="2026-12-01" />);
  expect(screen.getByText(/Gift details disagree/)).toBeVisible();
  expect(screen.getByText(/could not identify one latest action/)).toBeVisible();
  expect(screen.getByText(/not available in this list yet/)).toBeVisible();
});
it("keeps phone-list cards compact while displaying the same briefing when expanded", () => {
  render(<OutreachBriefing context={details} compact today="2026-12-01" />);
  expect(screen.getByText(/Last recorded gift:/)).not.toBeVisible();
  fireEvent.click(screen.getByText("Donor briefing"));
  expect(screen.getByText(/Last recorded gift:/)).toBeVisible();
});
it.each([false,true])("shows query facts and pledges in caller/preview mode %s without a provider call or write", async preview => {
  const state = {...structuredClone(saved),canManage:false,canManageAccounts:false,canRecord:!preview};
  if (preview) state.workspace={id:8,name:"Fictional Caller",readOnly:true};
  const extended = {...snapshot,headers:[...snapshot.headers,"Last Gift Amount","Last Gift Date","Last Action Date","Last Action Summary","Gifts 1 1 Installments 1 1 Installment Balance","Gifts 1 1 Installments 1 1 Installment Date Due"],
    tableRows:snapshot.tableRows.map(row=>[...row,"1500","11/1/2026","11/10/2026","Fictional recent action","50","11/15/2026"])};
  const fetchMock=vi.fn(async (url,options={})=>{
    if (url.includes("/briefing?")) return Response.json({error:"Fictional unavailable saved source"},{status:503});
    expect(url).toBe(preview ? "/api/project-outreach/list-fictional-outreach/preview?workspaceId=8" : "/api/reports/lists/list-fictional-outreach/outreach");
    expect(options.method || "GET").toBe("GET");
    return Response.json(state);
  });
  vi.stubGlobal("fetch",fetchMock);
  render(<Panel report={report} snapshot={extended} callerMode previewUserId={preview?8:null} />);
  fireEvent.click(await screen.findByRole("button",{name:preview?"Preview call details":"Open call details"}));
  const brief = screen.getByRole("region",{name:"Donor briefing"});
  expect(within(brief).getByText(/Last recorded gift: \$1,500.00 on Nov 1, 2026/)).toBeVisible();
  expect(brief).toHaveTextContent("Fictional recent action");
  expect(brief).toHaveTextContent("$50.00 remaining / Due Nov 15, 2026");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const call = screen.getByRole("region",{name:preview ? "Call details (read-only)" : "Current call details"});
  expect(within(call).queryByRole("region",{name:"Project instructions"})).not.toBeInTheDocument();
  expect(screen.getAllByRole("region",{name:"Project instructions"})).toHaveLength(1);
  expect(screen.getByRole("region",{name:"Project instructions"})).toHaveTextContent(state.settings.instructions);
});
it("shows future activity as upcoming and missing gift information without implying zero giving", () => {
  render(<OutreachBriefing context={{action:{date:"2026-12-20",summary:"Planned visit",status:"Open"}}} today="2026-12-01" />);
  expect(screen.getByText("Upcoming action",{selector:"dt"})).toBeVisible();
  expect(screen.getByRole("region",{name:"Donor briefing"})).toHaveTextContent("Upcoming NXT action (Dec 20, 2026), Open: Planned visit");
  expect(screen.queryByText(/No gifts|no giving|contacted/)).not.toBeInTheDocument();
});
it("never includes conflicting gift or action facts in the sectioned briefing", () => {
  render(<OutreachBriefing context={{...details,giftNeedsReview:true,actionNeedsReview:true}} today="2026-12-01" />);
  const brief = screen.getByRole("region",{name:"Donor briefing"});
  expect(brief).not.toHaveTextContent("$1,500");
  expect(brief).not.toHaveTextContent("Discussed a campus visit");
  expect(brief).toHaveTextContent("Gift details disagree");
  expect(brief).toHaveTextContent("could not identify one latest action");
});
