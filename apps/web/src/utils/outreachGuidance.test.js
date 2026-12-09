import { expect, it } from "vitest";
import { emptyGuidance, guidanceText, hasOutreachGuidance, normalizeGuidance, validateOutreachGuidance, sameGuidance, GUIDANCE_FIELDS, INSTRUCTIONS_OUTLINE, matchesGuidanceFilter, canPrepareGuidance, nextGuidanceTask } from "./outreachGuidance";
import { callerInstructionsText } from "./outreachGuidance";

it("allows clearing guidance, trims boundaries and never includes metadata in the editable fields", () => {
  expect(validateOutreachGuidance(emptyGuidance())).toBeNull();
  expect(guidanceText(null)).toEqual(emptyGuidance());
  expect(hasOutreachGuidance({...emptyGuidance(),objective:"  "})).toBe(false);
  const value = {...emptyGuidance(),objective:"  Arrange a visit  ",talkingPoints:"First topic\nSecond topic"};
  expect(hasOutreachGuidance(value)).toBe(true);
  expect(normalizeGuidance(value).objective).toBe("Arrange a visit");
  expect(guidanceText({...value,actorId:99})).toEqual(value);
  expect(sameGuidance(value,{...value,updatedAt:"later"})).toBe(true);
});
it.each([null, [], "text", {}, {...emptyGuidance(),actorId:99}, {...emptyGuidance(),objective:123}])("rejects malformed guidance %j", value => {
  expect(validateOutreachGuidance(value)).toBeTruthy();
});
it.each(GUIDANCE_FIELDS)("enforces the $key length limit", ({key,maxLength}) => {
  expect(validateOutreachGuidance({...emptyGuidance(),[key]:"a".repeat(maxLength)})).toBeNull();
  expect(validateOutreachGuidance({...emptyGuidance(),[key]:"a".repeat(maxLength+1)})).toBeTruthy();
});
it("keeps the optional outline within the existing project limit and explains no-action and uncertain writes", () => {
  expect(INSTRUCTIONS_OUTLINE.length).toBeLessThanOrEqual(2000);
  expect(INSTRUCTIONS_OUTLINE).toContain("No action needed (app only)");
  expect(INSTRUCTIONS_OUTLINE).toContain("If confirmation is pending, check the saved action instead of entering it again.");
  expect(INSTRUCTIONS_OUTLINE).toContain("Gift, pledge, and recent action details appear in the briefing.");
  expect(INSTRUCTIONS_OUTLINE).toContain("Look for Saved to NXT");
  expect(INSTRUCTIONS_OUTLINE).toContain("Save draft (not sent to NXT)");
  expect(INSTRUCTIONS_OUTLINE).not.toMatch(/check contact preferences/i);
});
it("updates old button names in displayed instructions without changing saved text", () => {
  const original = "Choose Save & submit NXT action or Save outcome only. Ask Pat about next steps.";
  expect(callerInstructionsText(original)).toBe("Choose Save to NXT or Save draft (not sent to NXT). Ask Pat about next steps.");
  expect(original).toContain("Save & submit NXT action");
});
it("updates known stock instructions without removing a manager's specific caution or rewriting saved text", () => {
  const original = "Complete your year-end calls by December 31. Review the giving, pledge, and last-contact details on each card, and check current contact preferences in NXT before calling. Thank them for supporting JU. Do not call until Pat confirms a time.";
  const displayed = callerInstructionsText(original);
  expect(displayed).toContain("Review the donor briefing and notes for each person before calling.");
  expect(displayed).not.toContain("check current contact preferences");
  expect(displayed).toContain("Do not call until Pat confirms a time.");
  expect(original).toContain("check current contact preferences");
  const custom = "Check contact preferences with Sam before arranging this particular visit.";
  expect(callerInstructionsText(custom)).toBe(custom);
  expect(callerInstructionsText(null)).toBe("");
});
it("filters assigned guidance without treating an unassigned person as missing preparation", () => {
  expect(matchesGuidanceFilter(null,"all")).toBe(true);
  expect(matchesGuidanceFilter(null,"shared")).toBe(false);
  expect(matchesGuidanceFilter({guidance:emptyGuidance()},"shared")).toBe(true);
  expect(matchesGuidanceFilter({guidance:{talkingPoints:"A topic"}},"specific")).toBe(true);
  expect(matchesGuidanceFilter({guidance:{objective:"An objective"}},"shared")).toBe(false);
});
const ready = {id:"a",stage:"not_started",inCurrentQuery:true,assigneeAvailable:true};
it.each([{stage:"complete"},{inCurrentQuery:false},{assigneeAvailable:false},{noActionNeeded:{reason:"Handled"}},{guidance:{nextStep:"Already briefed"}}])("excludes unavailable, finished or already briefed tasks %j", patch => {
  expect(canPrepareGuidance({...ready,...patch})).toBe(false);
});
it("keeps the captured order and never adds newly loaded people to preparation", () => {
  const tasks = [{...ready,id:"new"},{...ready,id:"b"},ready];
  expect(nextGuidanceTask(tasks,["a","b"]).id).toBe("a");
  expect(nextGuidanceTask([{...ready,guidance:{objective:"Saved elsewhere"}},tasks[1]],["a","b"]).id).toBe("b");
  expect(nextGuidanceTask(tasks,["removed"])).toBeNull();
  expect(nextGuidanceTask(tasks,[])).toBeNull();
});
