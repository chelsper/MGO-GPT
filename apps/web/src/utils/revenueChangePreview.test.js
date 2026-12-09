// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("@/app/api/utils/sql", () => ({ default: () => { throw new Error("Live SQL forbidden"); } }));
import { revenuePreviewFixture } from "../../test/fixtures/revenuePreview.mjs";
import { previewAmount, previewGoalTotals, revenueChangePreview } from "./revenueChangePreview";
import { publicBudgetPledgeState, savePledgeAdjustment, savePledgeAllocation } from "@/app/api/utils/fyBudgetPledges";
import { manualGoalConfig, saveManualGoalEntry, saveRevenueGoalTargets, adjustmentAmount } from "@/app/api/utils/fyRevenueAdjustments";
import { publicSavingsState, saveManualSavings } from "@/app/api/utils/fyRevenueSavings";
const user = { id: 7, name: "Fictional Administrator" };
const reason = "Fictional reviewed change";
function database(state) {
  let stored = structuredClone(state);
  return { db: vi.fn(async (strings, ...args) => {
    if (strings[0].startsWith("SELECT")) return [{ payload: structuredClone(stored) }];
    stored = JSON.parse(strings[0].startsWith("INSERT") ? args[1] : args[0]); return [{ report_key: "saved" }];
  }) };
}
function pledgeState(s) {
  return { revision: s.pledgeData.revision, snapshot: { ...s.pledgeData.snapshot, rows: s.pledgeData.rows }, adjustments: {}, allocations: {}, job: null };
}
const change = (kind, draft, extra = {}) => ({ kind, operation: "save", revision: `${kind}-one`, draft, ...extra });
it.each(["0", "0.01", "125.99", "1000000000000.01", " 1.2 "])("uses exact save-compatible cents for %s", amount => {
  expect(previewAmount(amount)).toBe(adjustmentAmount(amount));
});
it.each(["", "-1", "1e3", "1.001", "$1,000", "99999999999999", "Infinity", ".5"])("rejects invalid preview amounts %s", amount => {
  expect(() => previewAmount(amount)).toThrow();
});
it("leaves saved inputs untouched and transfers an installment only once between goals", () => {
  const s = revenuePreviewFixture(), before = structuredClone(s);
  const preview = revenueChangePreview(s, { kind:"pledge",operation:"allocate",revision:"pledge-one",key:"1:11",amount:"40000" });
  expect(preview.error).toBeUndefined(); expect(s).toEqual(before);
  expect(preview.proposed.unrestricted.coveredCents + preview.proposed.salary.coveredCents).toBe(preview.current.unrestricted.coveredCents + preview.current.salary.coveredCents);
  expect(preview.proposed.salary.coveredCents).toBe(54000000);
  expect(preview.proposed.unrestricted.coveredCents).toBe(107000000);
});
it.each(["allocate", "reset-allocation", "adjust", "reset-adjustment"])("matches actual saved pledge totals for %s, including hidden rows", async operation => {
  const s = revenuePreviewFixture(), state = pledgeState(s), row = state.snapshot.rows[0];
  const key = `${s.config.startsOn}:${row.key}`;
  state.adjustments[key] = { ...row, approvedCents:15000000,excludedCents:5000000 };
  state.allocations[key] = { ...row,salaryCents:7500000,eligibleCents:15000000,adjustmentApprovedCents:15000000 };
  s.pledgeData = publicBudgetPledgeState(state);
  s.pledgeData.rows = s.pledgeData.rows.slice(0,1); // The complete total must not lose the second row.
  const input = { key:row.key,reason,...(operation === "allocate" ? {salaryAmount:"40000"} : operation === "adjust" ? {amount:"100000"} : {}) };
  const preview = revenueChangePreview(s,{kind:"pledge",operation,revision:state.revision,key:row.key,amount:input.salaryAmount ?? input.amount});
  const save = operation.includes("allocation") || operation === "allocate" ? savePledgeAllocation : savePledgeAdjustment;
  const saved = await save({...database(state),operation,input,revision:state.revision,user,now:s.now});
  expect(preview.error).toBeUndefined();
  expect(preview.proposed).toEqual(previewGoalTotals({...s,pledgeData:publicBudgetPledgeState(saved)}));
  expect(Boolean(preview.warning)).toBe(["adjust","reset-adjustment"].includes(operation));
});
it("keeps proportional splits exact after partial payment and permits a zero campaign funding portion", async () => {
  const s = revenuePreviewFixture(), state=pledgeState(s), row=state.snapshot.rows[0];
  row.outstandingCents = 10000001; state.snapshot.outstandingCents = 20000001;
  state.allocations[`${s.config.startsOn}:${row.key}`] = {...row,salaryCents:6666667,eligibleCents:20000000,adjustmentApprovedCents:null};
  s.pledgeData=publicBudgetPledgeState(state);
  const input={key:row.key,salaryAmount:"0",reason};
  const preview=revenueChangePreview(s,{kind:"pledge",operation:"allocate",revision:state.revision,key:row.key,amount:"0"});
  const saved=await savePledgeAllocation({...database(state),operation:"allocate",input,revision:state.revision,user,now:s.now});
  expect(preview.proposed).toEqual(previewGoalTotals({...s,pledgeData:publicBudgetPledgeState(saved)}));
});
it.each(["save", "archive", "restore"])("matches saved prior-year contributions and scenarios on %s", async operation => {
  const s=revenuePreviewFixture(), entries=structuredClone(s.config.manual.entries);
  if(operation === "restore") entries[0].archived=true;
  const state={revision:"cash-one",period:s.config.startsOn,entries,history:[]}; s.config=manualGoalConfig(state);
  const draft={key:entries[0].key,label:entries[0].label,amount:"125000.01",conservativeAmount:"0",highEndAmount:"150000",status:"expected",expectedDate:"",receivedDate:"",confirmed:true,reason};
  const preview=revenueChangePreview(s,change("cash",draft,{operation}));
  const config=await saveManualGoalEntry({...database(state),operation,input:draft,revision:state.revision,user,now:s.now});
  expect(preview.error).toBeUndefined(); expect(preview.proposed).toEqual(previewGoalTotals({...s,config}));
  expect(preview.proposed.salary).toEqual(preview.current.salary);
});
it.each(["save", "archive", "restore"])("matches saved savings on %s, including changing status when restoring", async operation => {
  const s=revenuePreviewFixture(), entries=structuredClone(s.savings.entries);
  if(operation === "restore") entries[1].archived=true;
  const state={revision:"savings-one",period:s.config.startsOn,entries,history:[]}; s.savings=publicSavingsState(state,s.now);
  const draft={key:entries[1].key,label:entries[1].label,category:"salary",amount:"500000",status:"realized",date:"2026-12-01",confirmed:true,reason};
  const preview=revenueChangePreview(s,change("savings",draft,{operation}));
  const savings=await saveManualSavings({...database(state),operation,input:draft,revision:state.revision,user,now:s.now});
  expect(preview.error).toBeUndefined(); expect(preview.proposed).toEqual(previewGoalTotals({...s,savings}));
});
it("matches saved goals when a smaller salary target releases Impact cash to revenue", async () => {
  const s=revenuePreviewFixture(), state={revision:"cash-one",period:s.config.startsOn,entries:s.config.manual.entries};
  s.config=manualGoalConfig(state);
  const draft={unrestrictedAmount:"7000000",salaryAmount:"300000",confirmed:true,reason};
  const preview=revenueChangePreview(s,change("goals",draft,{revision:"cash-one"}));
  const config=await saveRevenueGoalTargets({...database(state),input:draft,revision:state.revision,user,now:s.now});
  expect(preview.proposed).toEqual(previewGoalTotals({...s,config}));
  expect(preview.proposed.unrestricted.countedCents).toBeGreaterThan(preview.current.unrestricted.countedCents);
  expect(preview.proposed.salary.countedCents).toBeLessThan(preview.current.salary.countedCents);
});
it.each(["cash", "savings"])("previews a new %s item rather than modifying any saved entry", kind => {
  const s=revenuePreviewFixture();
  const preview=revenueChangePreview(s,change(kind,{key:null,amount:"10000",category:"operating",status:kind === "cash" ? "expected" : "realized"}));
  expect(preview.error).toBeUndefined();
  expect(preview.proposed.unrestricted.coveredCents-preview.current.unrestricted.coveredCents).toBe(1000000);
});
it("shows expected savings only in bars and forecasts, not the headline", () => {
  const s=revenuePreviewFixture(), preview=revenueChangePreview(s,change("savings",{key:null,amount:"10000",category:"operating",status:"expected"}));
  expect(preview.proposed.unrestricted.coveredCents).toBe(preview.current.unrestricted.coveredCents);
  expect(preview.proposed.unrestricted.barCents-preview.current.unrestricted.barCents).toBe(1000000);
  expect(preview.proposed.unrestricted.projectedCents-preview.current.unrestricted.projectedCents).toBe(1000000);
});
it.each(["cashSnapshot", "reinvestmentSnapshot", "savings", "pledgeData"])("does not turn missing %s into zero totals", source => {
  const s=revenuePreviewFixture(); s[source]=null;
  const preview=revenueChangePreview(s,change("cash",{key:null,amount:"1",status:"expected"}));
  expect(preview.error).toBeUndefined();
  expect(preview.proposed.unrestricted.coveredCents).toBeNull(); expect(preview.proposed.salary.projectedCents).toBeNull();
});
it("waits for missing forecasts, wrong fiscal years and mismatched pledge freshness", () => {
  for(const patch of [{opportunityForecast:null},{comparison:{ready:false}},{now:new Date('2027-07-01T12:00:00Z')}]) {
    const s={...revenuePreviewFixture(),...patch};
    expect(revenueChangePreview(s,change("cash",{key:null,amount:"1",status:"expected"})).proposed.unrestricted.projectedCents).toBeNull();
  }
  const s=revenuePreviewFixture();s.opportunityForecast.pledgeRefreshedAt='old';
  expect(revenueChangePreview(s,change("cash",{key:null,amount:"1",status:"expected"})).proposed.unrestricted.projectedCents).toBeNull();
});
it("refuses stale drafts and invalid or excessive amounts instead of suggesting usable totals", () => {
  const s=revenuePreviewFixture();
  for(const c of [change("cash",{amount:"10"},{revision:"old"}),change("cash",{key:"missing",amount:"10"}),
    change("goals",{unrestrictedAmount:"0",salaryAmount:"1"},{revision:"cash-one"}),
    change("cash",{amount:"10",conservativeAmount:"11"}),change("cash",{amount:"10",highEndAmount:"9"}),
    {kind:"pledge",operation:"allocate",revision:"pledge-one",key:"1:11",amount:"200001"},
    {kind:"pledge",operation:"adjust",revision:"pledge-one",key:"1:11",amount:"200001"}]) {
    expect(revenueChangePreview(s,c)).toEqual({error:expect.any(String)});
  }
});
