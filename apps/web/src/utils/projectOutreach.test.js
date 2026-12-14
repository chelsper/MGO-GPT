import { describe, it, expect } from "vitest";
import {
  outreachCounts,
  outreachPeople,
  outreachPledgeContext,
  outreachPledgeColumns,
  outreachFollowUpDates,
  validateOutreachOutcome,
  validateOutreachSettings,
  validateOutreachDisposition,
  outreachDispositionReason,
  OUTREACH_NO_ACTION_REASONS,
} from "./projectOutreach";
import {
  report,
  snapshot,
  settings,
  result,
  saved,
} from "../../test/fixtures/projectOutreach";
describe("project outreach rules", () => {
  it("maps all explicitly selected contact types by exact header and constituent ID", () => {
    const data={...snapshot,headers:[...snapshot.headers,"Business Phone 1 Phone Number","Business Email 1 Phone Number"],
      tableRows:snapshot.tableRows.map(row=>[...row,row[0]==="456"?"904-555-0101":"","work@example.test"])};
    const mapped={...settings,additionalContacts:[
      {column:"Business Phone 1 Phone Number",type:"phone",label:"Business phone"},
      {column:"Business Email 1 Phone Number",type:"email",label:"Business email"},
    ]};
    expect(validateOutreachSettings(mapped,data.headers)).toBeNull();
    const people=outreachPeople(data,report.dataConfiguration,mapped);
    expect(people.find(p=>p.constituentId==="456").contactDetails).toContainEqual({
      column:"Business Phone 1 Phone Number",type:"phone",label:"Business phone",values:["904-555-0101"]});
    expect(people.find(p=>p.constituentId!=="456").contactDetails.find(c=>c.label==="Business phone").values).toEqual([]);
    const missing={...data,headers:data.headers.map(h=>h==="Business Phone 1 Phone Number"?"Different phone":h)};
    expect(validateOutreachSettings(mapped,missing.headers)).toBeTruthy();
    expect(outreachPeople(missing,report.dataConfiguration,mapped).every(p=>!p.contactDetails.some(c=>c.label==="Business phone"))).toBe(true);
    const duplicate={...data,headers:[...data.headers,"Business Phone 1 Phone Number"]};
    expect(outreachPeople(duplicate,report.dataConfiguration,mapped).every(p=>!p.contactDetails.some(c=>c.label==="Business phone"))).toBe(true);
  });
  it("rejects ambiguous, oversized, or malformed additional contact mappings", () => {
    const good={column:"Phone",type:"phone",label:"Business phone"};
    for (const additionalContacts of [null,{},Array(11).fill(good),[good],
      [{...good,column:"Missing"}],[{...good,type:"url"}],[{...good,label:""}],
      [{...good,label:"x".repeat(41)}],[{...good,label:"Bad\nlabel"}],[{...good,unknown:true}]])
      expect(validateOutreachSettings({...settings,additionalContacts},snapshot.headers)).toBeTruthy();
    expect(validateOutreachSettings({...settings,additionalContacts:[]},snapshot.headers)).toBeNull();
  });
  it.each([
    ["2026-11-22", "2026-11-23", "2026-11-29"],
    ["2026-12-31", "2027-01-01", "2027-01-07"],
    ["2028-02-28", "2028-02-29", "2028-03-06"],
    ["2027-02-28", "2027-03-01", "2027-03-07"],
    ["2026-03-07", "2026-03-08", "2026-03-14"],
    ["2026-10-31", "2026-11-01", "2026-11-07"],
  ])("uses calendar days for follow-up shortcuts from %s", (today, tomorrow, nextWeek) => {
    expect(outreachFollowUpDates(today)).toEqual([
      {label:"Tomorrow",value:tomorrow}, {label:"Next week",value:nextWeek},
    ]);
  });
  it.each([undefined, null, "", "2026-02-30", "11/22/2026", "2026-11-22T00:00:00Z", "9999-12-31"])("does not invent follow-up dates from %s", today => {
    expect(outreachFollowUpDates(today)).toEqual([]);
  });
  it("deduplicates only explicit system IDs and retains all contact warnings", () => {
    expect(
      outreachPeople(snapshot, report.dataConfiguration, settings),
    ).toEqual([
      {
        constituentId: "123",
        name: "Fictional Avery",
        phones: ["555-0100", "555-0101"],
        alternatePhones: [],
        emails: [],
        restrictions: ["Do not call"],
      },
      {
        constituentId: "456",
        name: "Fictional Blake",
        phones: [],
        alternatePhones: [],
        emails: [],
        restrictions: [],
      },
    ]);
    expect(
      outreachPeople(snapshot, { systemIdColumn: "Lookup ID" }, settings),
    ).toEqual([]);
  });
  it("requires explicit, unambiguous contact mapping and valid settings", () => {
    expect(validateOutreachSettings(settings, snapshot.headers)).toBeNull();
    expect(
      validateOutreachSettings(settings, [...snapshot.headers, "Name"]),
    ).toMatch(/name/);
    for (const patch of [
      { deadline: "2026-02-30" },
      { interactionType: "Invented" },
      { phoneColumn: "Missing" },
      { instructions: "x".repeat(2001) },
      { unknown: true },
    ])
      expect(
        validateOutreachSettings({ ...settings, ...patch }, snapshot.headers),
      ).toBeTruthy();
  });
  it("supports optional contact columns without guessing or changing existing settings", () => {
    const extended = {...snapshot,headers:[...snapshot.headers,"Home phone","Preferred email"],tableRows:snapshot.tableRows.map(row=>[...row,"(555) 010-0999","avery@example.test"])};
    const mapped = {...settings,alternatePhoneColumn:"Home phone",emailColumn:"Preferred email"};
    expect(validateOutreachSettings(settings, extended.headers)).toBeNull();
    expect(validateOutreachSettings(mapped, extended.headers)).toBeNull();
    expect(outreachPeople(extended,report.dataConfiguration,settings)[0].emails).toEqual([]);
    expect(outreachPeople(extended,report.dataConfiguration,mapped)[0]).toMatchObject({alternatePhones:["(555) 010-0999"],emails:["avery@example.test"]});
    for (const key of ["alternatePhoneColumn","emailColumn"]) {
      for (const value of [null, 3, "Missing column"]) expect(validateOutreachSettings({...settings,[key]:value},extended.headers)).toMatch(/optional contact/);
      expect(validateOutreachSettings({...settings,[key]:"Home phone"},[...extended.headers,"Home phone"])).toMatch(/optional contact/);
      expect(validateOutreachSettings({...settings,[key]:""},snapshot.headers)).toBeNull();
    }
  });
  it("accepts the six supported per-call types or an omitted legacy type, but not a blank or invented type", () => {
    const validate = patch => validateOutreachOutcome({ ...result, ...patch }, "2026-11-20");
    expect(validate({})).toBeNull();
    for (const interactionType of ["Cultivation", "Identification / Discovery", "Other",
      "Qualification / Re-engagement", "Solicitation", "Stewardship"])
      expect(validate({ interactionType })).toBeNull();
    for (const interactionType of ["", null, "Unknown", " Cultivation", ["Cultivation"], {}, 42])
      expect(validate({ interactionType })).toBe("Choose an NXT action type.");
  });
  it("validates outcomes, actual dates, follow-up dates and contact acknowledgment", () => {
    expect(validateOutreachOutcome(result, "2026-11-20")).toBeNull();
    for (const patch of [
      { eventId: "bad" },
      { version: -1 },
      { notes: " " },
      { notes: "x".repeat(4001) },
      { actionDate: "2026-11-21" },
      { stage: "follow_up", nextDate: "" },
      { nextDate: "2026-12-01" },
      { contactReviewed: false },
      { outcome: "__proto__" },
      { unexpected: true },
    ])
      expect(
        validateOutreachOutcome({ ...result, ...patch }, "2026-11-20"),
      ).toBeTruthy();
    expect(
      validateOutreachOutcome(
        { ...result, stage: "follow_up", nextDate: "2026-11-21" },
        "2026-11-20",
      ),
    ).toBeNull();
  });
  it("requires explicit outcome confirmation without inventing a contact-preference review", () => {
    const { contactReviewed, ...newResult } = result;
    expect(validateOutreachOutcome({...newResult,outcomeConfirmed:true}, "2026-11-20")).toBeNull();
    for (const confirmation of [false, undefined, null, "true", 1]) {
      expect(validateOutreachOutcome({...newResult,outcomeConfirmed:confirmation}, "2026-11-20")).toBe("Confirm this records what actually happened.");
      expect(validateOutreachOutcome({...result,outcomeConfirmed:confirmation}, "2026-11-20")).toBeTruthy();
    }
    expect(validateOutreachOutcome(newResult, "2026-11-20")).toBeTruthy();
    expect(validateOutreachOutcome(result, "2026-11-20")).toBeNull();
  });
  it("keeps local completion separate from NXT and does not imply a follow-up was reached", () => {
    const tasks = [
      {
        ...saved.tasks[0],
        stage: "complete",
        events: [{ result: { outcome: "follow_up" }, state: "review" }],
      },
    ];
    expect(outreachCounts(tasks)).toEqual({
      assigned: 1,
      attempted: 1,
      reached: 0,
      followUp: 0,
      complete: 1,
      noActionNeeded: 0,
      pendingNxt: 1,
    });
  });
  it("requires a reason for app-only closure without inventing an interaction", () => {
    const body = {taskId: result.taskId, version: 1, reason: "Handled by another team"};
    expect(validateOutreachDisposition(body)).toBeNull();
    for (const patch of [{reason: " "}, {reason: "x".repeat(2001)}, {taskId: "bad"}, {version: -1}])
      expect(validateOutreachDisposition({...body,...patch})).toBeTruthy();
    expect(validateOutreachDisposition({taskId: result.taskId, version: 2}, true)).toBeNull();
    expect(validateOutreachOutcome({...result, outcome: "no_action_needed"}, saved.today)).toBeTruthy();
  });
  it.each(Object.entries(OUTREACH_NO_ACTION_REASONS))("formats the %s quick reason with optional notes using the existing disposition contract", (code, label) => {
    const draft = outreachDispositionReason(code, "  Fictional detail.\nSecond line.  ");
    expect(draft).toEqual({reason:`${label}\n\nFictional detail.\nSecond line.`,error:null});
    expect(validateOutreachDisposition({taskId:result.taskId,version:1,reason:draft.reason})).toBeNull();
    if (code !== "other") expect(outreachDispositionReason(code, " \n ")).toEqual({reason:label,error:null});
  });
  it.each(["", " ", "\n\t"])("requires a nonblank explanation for Other (%j)", notes => {
    expect(outreachDispositionReason("other", notes).error).toMatch(/Explain/);
  });
  it.each([undefined, null, "", "unknown", "__proto__", "toString", 1, {}, []])("rejects missing or unknown quick reasons (%j)", code => {
    expect(outreachDispositionReason(code, "Fictional detail")).toEqual({reason:"",error:"Choose a reason before saving."});
  });
  it.each([null, 2, {}, []])("rejects nontext reason details (%j)", notes => {
    expect(outreachDispositionReason("handled", notes).error).toMatch(/text/);
  });
  it.each(Object.entries(OUTREACH_NO_ACTION_REASONS))("counts the %s label and separator in the 2,000-character limit without truncating", (code, label) => {
    const notes = "x".repeat(2000 - label.length - 2);
    const exact = outreachDispositionReason(code, notes);
    expect(exact.error).toBeNull();
    expect(exact.reason).toHaveLength(2000);
    const tooLong = outreachDispositionReason(code, `${notes}x`);
    expect(tooLong.reason).toBe(`${label}\n\n${notes}x`);
    expect(tooLong.error).toMatch(/Shorten/);
    expect(validateOutreachDisposition({taskId:result.taskId,version:1,reason:tooLong.reason})).toBeTruthy();
  });
  it("counts app-only closures separately without creating calls or NXT backlog", () => {
    expect(outreachCounts([{...saved.tasks[0],stage:"complete",noActionNeeded:{reason:"Not appropriate"}}])).toEqual({
      assigned:1,attempted:0,reached:0,followUp:0,complete:0,noActionNeeded:1,pendingNxt:0,
    });
  });
});

describe("optional saved pledge reminders", () => {
  const slot = "Gifts 1 1 Installments 1 1";
  const headers = ["System ID", `${slot} Installment Balance`, `${slot} Installment Date Due`];
  const enabled = { ...settings, showPledgeContext: true };
  const context = (rows, options = enabled) => outreachPledgeContext(
    { headers, tableRows: rows }, report.dataConfiguration, options, "2026-11-22",
  );
  it("shows available pledge details by default while honoring an explicit opt-out", () => {
    expect(context([["123", "100", "11/1/2026"]], settings).size).toBe(1);
    expect(context([["123", "100", "11/1/2026"]], {...settings,showPledgeContext:false}).size).toBe(0);
    expect(validateOutreachSettings(settings, snapshot.headers)).toBeNull();
    expect(validateOutreachSettings({ ...settings, showPledgeContext: "yes" }, snapshot.headers)).toMatch(/reminders/);
    expect(validateOutreachSettings(enabled, snapshot.headers)).toMatch(/matching/);
    expect(validateOutreachSettings(enabled, [...snapshot.headers, ...headers.slice(1)])).toBeNull();
  });
  it("shows overdue, today and upcoming unpaid balances, not original installment amounts", () => {
    const result = context([
      ["123", "$1,250.50", "11/1/2026"],
      ["456", "25", "2026-12-31"],
      ["789", "10.5", "11/22/2026"],
    ]);
    expect(result.get("123").installments).toEqual([{ slot, cents: 125050, date: "2026-11-01", status: "Past due" }]);
    expect(result.get("456").installments[0]).toMatchObject({ status: "Upcoming", cents: 2500 });
    expect(result.get("789").installments[0]).toMatchObject({ status: "Due today", cents: 1050 });
  });
  it("hides paid, empty and later installments instead of displaying empty columns", () => {
    expect(context([
      ["123", "0.00", "11/1/2026"],
      ["456", "", ""],
      ["789", "100.00", "1/1/2027"],
    ]).size).toBe(0);
  });
  it("does not guess invalid or incomplete amounts and dates", () => {
    for (const [amount, date] of [["", "11/1/2026"], ["100", ""], ["1,2", "11/1/2026"], ["-100", "11/1/2026"], ["100", "2/30/2026"], ["1e3", "11/1/2026"]]) {
      expect(context([["123", amount, date]]).get("123")).toEqual({ installments: [], needsReview: true });
    }
  });
  it("does not pair separate rows or add repeated query values together", () => {
    expect(context([["123", "100", ""], ["123", "", "11/1/2026"]]).get("123"))
      .toEqual({ installments: [], needsReview: true });
    expect(context([["123", "100", "11/1/2026"], ["123", "$100.00", "2026-11-01"]]).get("123").installments).toHaveLength(1);
    expect(context([["123", "100", "11/1/2026"], ["123", "200", "11/1/2026"]]).get("123"))
      .toEqual({ installments: [], needsReview: true });
  });
  it("pairs only exact unique gift/installment slots and never pledge-level balance", () => {
    expect(outreachPledgeColumns([headers[1], "Gifts 1 2 Installments 1 1 Installment Date Due"])).toEqual([]);
    expect(outreachPledgeColumns([...headers, headers[2]])).toEqual([]);
    expect(outreachPledgeColumns(["Gifts 1 1 Pledge Balance", headers[2]])).toEqual([]);
    expect(context([["bad", "100", "11/1/2026"]]).size).toBe(0);
  });
});
