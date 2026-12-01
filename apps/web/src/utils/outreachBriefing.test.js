import { describe, expect, it } from "vitest";
import { outreachBriefings, outreachBriefingSummary, outreachBriefingDate, outreachBriefingMoney } from "./outreachBriefing";

const source = {systemIdColumn:"System Record ID"};
const today = "2026-12-01";
const headers = ["System Record ID", "Last Gift Amount", "Last Gift Date", "Last Gift 1 Funds 1 1 Fund Description", "Last Action Date", "Last Action Summary", "Last Action Status"];
const row = ["123", "$1,500.00", "11/20/2026", "Fictional Scholarship Fund", "11/25/2026", "Requested information about a campus visit", "Completed"];
const brief = (tableRows = [row], selectedHeaders = headers, selectedSource = source) => outreachBriefings({headers:selectedHeaders,tableRows},selectedSource,today);

describe("saved outreach briefings", () => {
  it("uses the explicit constituent system ID and known output fields", () => {
    expect(brief().get("123")).toEqual({gift:{cents:150000,date:"2026-11-20",fund:"Fictional Scholarship Fund"},action:{date:"2026-11-25",summary:row[5],status:"Completed"},giftNeedsReview:false,actionNeedsReview:false});
    expect(brief([row],headers,{systemIdColumn:"Lookup ID"}).size).toBe(0);
    expect(brief([["bad",...row.slice(1)]]).size).toBe(0);
  });
  it("deduplicates identical rows and formatting without adding their gift amounts", () => {
    const context = brief([row,[...row], ["123","1500","2026-11-20",...row.slice(3)]]).get("123");
    expect(context.gift.cents).toBe(150000);
    expect(context.giftNeedsReview).toBe(false);
  });
  it("keeps people separate even if a lookup ID or name is identical", () => {
    expect(brief([row,["456",...row.slice(1)]]).size).toBe(2);
  });
  it("does not splice a gift amount and date from different rows", () => {
    const context = brief([["123","100","","","","",""],["123","","11/20/2026","","","",""]]).get("123");
    expect(context).toMatchObject({gift:null,giftNeedsReview:true});
    expect(outreachBriefingSummary(context,null,today)).not.toContain("$100");
  });
  it("does not blend different actions on repeated rows", () => {
    const context = brief([row,[...row.slice(0,5),"Different action",row[6]]]).get("123");
    expect(context).toMatchObject({action:null,actionNeedsReview:true});
  });
  it("does not use ambiguous duplicate or alias columns", () => {
    const context = brief([[...row,"999"]],[...headers,"Last Gift Amount"]).get("123");
    expect(context).toMatchObject({gift:null,giftNeedsReview:true});
    expect(brief([[...row,"Different summary"]],[...headers,"Last Action Description"]).get("123")).toMatchObject({action:null,actionNeedsReview:true});
  });
  it.each(["-1","1e3","1,2","9007199254740992","NaN","$100 | $200"])("does not invent a gift amount for %s", amount => {
    const context=brief([[row[0],amount,...row.slice(2)]]).get("123");
    expect(context).toMatchObject({gift:null,giftNeedsReview:true});
  });
  it.each(["2/30/2026","2026-12-02","unknown","11/20/2026 | 11/21/2026"])("flags an invalid, future or aggregated gift date %s", date => {
    expect(brief([[row[0],row[1],date,...row.slice(3)]]).get("123")).toMatchObject({gift:null,giftNeedsReview:true});
  });
  it("does not mistake missing details for no giving or no previous contact", () => {
    const context = brief([["123","","","","","",""]]).get("123");
    expect(context.gift).toBeNull(); expect(context.action).toBeNull();
    expect(outreachBriefingSummary(context,null,today)).toBe("Giving and activity details are not available in this list yet.");
    expect(brief([["123","0","","","","",""]]).get("123").gift.cents).toBe(0);
  });
  it("does not borrow largest gift, spouse, gift history or current balance columns", () => {
    const context = brief([["123","9999","11/30/2026","1000"]],["System Record ID","Largest Gift Amount","Spouse Last Gift Date","Gifts 1 1 Pledge Balance"]).get("123");
    expect(context.gift).toBeNull();
  });
  it("supports single-row last-action labels and preserves notes as text", () => {
    const context = brief([["123","11/25/2026","Phone Call","Fictional note"]],["System Record ID","Last Action 1 Action Date","Last Action 1 Action Type","Last Action 1 Notes"]).get("123");
    expect(context.action).toEqual({date:"2026-11-25",type:"Phone Call",notes:"Fictional note"});
  });
  it("chooses the latest past action within complete action slots, never the largest other date", () => {
    const context = brief([["123","11/10/2026","Older","11/25/2026","Latest","12/15/2026","Future"]],["System Record ID","Actions 1 1 Action Date","Actions 1 1 Summary","Actions 1 2 Action Date","Actions 1 2 Summary","Actions 1 3 Action Date","Actions 1 3 Summary"]).get("123");
    expect(context.action).toEqual({date:"2026-11-25",summary:"Latest"});
  });
  it("does not choose arbitrarily between conflicting same-day actions", () => {
    const context = brief([["123","11/10/2026","First","11/10/2026","Second"]],["System Record ID","Actions 1 1 Date","Actions 1 1 Summary","Actions 1 2 Date","Actions 1 2 Summary"]).get("123");
    expect(context).toMatchObject({action:null,actionNeedsReview:true});
  });
  it("does not label a future/planned action as completed contact", () => {
    const context = brief([[...row.slice(0,4),"12/15/2026","Planned visit","Open"]]).get("123");
    expect(outreachBriefingSummary(context,null,today)).toContain("Upcoming NXT action (Dec 15, 2026), Open: Planned visit");
    expect(outreachBriefingSummary(context,null,today)).not.toContain("contacted");
  });
  it("describes only verified installment entries without summing pledge balances", () => {
    const pledge = {installments:[{status:"Past due"},{status:"Upcoming"},{status:"Upcoming"}],needsReview:true};
    const summary = outreachBriefingSummary(brief().get("123"),pledge,today);
    expect(summary).toContain("1 pledge payment is listed as past due.");
    expect(summary).toContain("2 pledge payments are listed as upcoming.");
    expect(summary).toContain("$1,500.00 on Nov 20, 2026");
  });
  it("caps the summary excerpt without discarding the original details", () => {
    const context = brief([[...row.slice(0,5),"A".repeat(500),row[6]]]).get("123");
    expect(context.action.summary).toHaveLength(500);
    expect(outreachBriefingSummary(context,null,today)).not.toContain("A".repeat(221));
  });
  it("validates calendar dates and money rather than relying on permissive parsing", () => {
    expect(outreachBriefingDate("2/29/2028")).toBe("2028-02-29");
    expect(outreachBriefingDate("2/29/2026")).toBeNull();
    expect(outreachBriefingMoney("$1,234.50")).toBe(123450);
    expect(outreachBriefingMoney("")).toBeNull();
  });
});
