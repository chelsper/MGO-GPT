import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import RevenueChangePreview, { RevenuePreviewContext } from "./RevenueChangePreview";
import ManualCashPanel from "./ManualCashPanel";
import ManualSavingsPanel from "./ManualSavingsPanel";
import GoalSettings from "./GoalSettings";
import BudgetPledgePanel from "./BudgetPledgePanel";
import { revenuePreviewFixture } from "../../../../../test/fixtures/revenuePreview.mjs";
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
beforeEach(() => { vi.useFakeTimers({toFake:["Date"]}); vi.setSystemTime(new Date("2026-12-07T15:00:00Z")); vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function wrap(sources, child) { return <RevenuePreviewContext.Provider value={sources}>{child}</RevenuePreviewContext.Provider>; }
const preview = () => screen.getByRole("region", {name:"Before you save"});
it("renders separate saved/proposed values and neutral deltas for both goals, without requests", () => {
  render(wrap(revenuePreviewFixture(), <RevenueChangePreview change={{kind:"pledge",operation:"allocate",revision:"pledge-one",key:"1:11",amount:"40000"}} />));
  const panel=within(preview());
  expect(panel.getByRole("article",{name:"Unrestricted revenue goal preview"})).toHaveTextContent("$1,070,000.00");
  expect(panel.getByRole("article",{name:"Campaign funding goal preview"})).toHaveTextContent("$540,000.00");
  expect(panel.getAllByText(/Preview only/)).toHaveLength(1);
  expect(panel.getAllByText(/Increase of/).length).toBeGreaterThan(0);
  expect(panel.getAllByText(/Decrease of/).length).toBeGreaterThan(0);
  expect(fetch).not.toHaveBeenCalled();
});
it("shows missing sources, invalid amounts, and stale revisions without presenting zero forecasts", () => {
  const sources=revenuePreviewFixture(), change={kind:"cash",operation:"save",revision:"cash-one",draft:{key:null,amount:"100",status:"expected"}};
  const view=render(wrap({...sources,cashSnapshot:null},<RevenueChangePreview change={change}/>));
  expect(within(preview()).getAllByText("Awaiting source").length).toBeGreaterThan(0);
  view.rerender(wrap(sources,<RevenueChangePreview change={{...change,draft:{...change.draft,amount:"-1"}}}/>));
  expect(within(preview()).queryByRole("article")).toBeNull();
  expect(within(preview()).getByRole("status")).toHaveTextContent(/Enter an amount/);
  view.rerender(wrap(sources,<RevenueChangePreview change={{...change,revision:"stale"}}/>));
  expect(within(preview()).getByRole("status")).toHaveTextContent(/Saved details changed/);
  expect(fetch).not.toHaveBeenCalled();
});
it.each(["cash", "savings", "goals"])("updates the %s editor preview, and cancels without saving or calling NXT", kind => {
  const sources=revenuePreviewFixture(), onChange=vi.fn();
  const panels={cash:<ManualCashPanel config={sources.config} canManage onChange={onChange}/>,
    savings:<ManualSavingsPanel savings={sources.savings} canManage onChange={onChange}/>,
    goals:<GoalSettings config={sources.config} canEdit onChange={onChange}/>};
  render(wrap(sources,panels[kind]));
  fireEvent.click(screen.getByRole("button",{name:{cash:"Add contribution",savings:"Add savings",goals:"Edit annual goals"}[kind]}));
  if(kind === "cash") { fill("Contribution amount","125000"); fill("Funding source","other_current_year"); }
  if(kind === "savings") { fill("Savings type","operating");fill("Savings amount","125000");fill("Savings status","expected"); }
  if(kind === "goals") fill("Campaign funding annual goal","300000");
  expect(within(preview()).getAllByRole("article")).toHaveLength(2);
  expect(within(preview()).getAllByText(/Increase of|Decrease of/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button",{name:"Cancel",exact:true}));
  expect(screen.queryByRole("region",{name:"Before you save"})).toBeNull();
  expect(fetch).not.toHaveBeenCalled();expect(onChange).not.toHaveBeenCalled();
});
it("hides preview after uncertain savings saves until saved details are reloaded, retaining the draft", async () => {
  const sources=revenuePreviewFixture();
  fetch.mockResolvedValue({ok:false,status:503,json:async()=>({error:"Save not confirmed"})});
  render(wrap(sources,<ManualSavingsPanel savings={sources.savings} canManage onChange={vi.fn()}/>));
  fireEvent.click(screen.getByRole("button",{name:"Add savings"}));
  fill("Savings description","Fictional saving");fill("Savings type","operating");fill("Savings amount","1000");fill("Savings status","expected");
  fill("Savings note or reason","Reviewed");fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button",{name:"Save savings"}));
  await screen.findByRole("alert");
  expect(preview()).toHaveTextContent("Reload saved savings before relying on this preview");
  expect(within(preview()).queryByRole("article")).toBeNull();
  expect(screen.getByLabelText("Savings amount")).toHaveValue("1000");expect(fetch).toHaveBeenCalledTimes(1);
});
it("keeps a pledge preview on the same revision and blocks paging until the edit is finished", async () => {
  const s=revenuePreviewFixture();fetch.mockResolvedValue({ok:true,json:async()=>s.pledgeData});
  const view=render(wrap(s,<BudgetPledgePanel goalConfig={s.config}/>));
  await screen.findByText("$300,000.00");fireEvent.click(screen.getByText("View names, amounts, funds, and due dates"));
  fireEvent.click(screen.getByRole("button",{name:"Split between goals: Fictional Split Donor"}));
  fill("Amount for campaign funding goal","40000");fill("Reason for this split","Reviewed");
  expect(preview()).toHaveTextContent("$1,070,000.00");
  expect(screen.getByRole("button",{name:"Search installments"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Save goal split"})).toBeEnabled();
  const refreshed={...s.pledgeData,revision:"pledge-two"};
  view.rerender(wrap({...s,pledgeData:refreshed},<BudgetPledgePanel goalConfig={s.config} refreshResult={refreshed}/>));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Save goal split"})).toBeDisabled());
  expect(preview()).toHaveTextContent("Saved details changed");expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button",{name:"Cancel split"}));
  expect(screen.queryByRole("region",{name:"Before you save"})).toBeNull();
});
