import { expect, it } from "vitest";
import { emptyGuidance, guidanceText, hasOutreachGuidance, normalizeGuidance, validateOutreachGuidance, sameGuidance, GUIDANCE_FIELDS, INSTRUCTIONS_OUTLINE } from "./outreachGuidance";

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
  expect(INSTRUCTIONS_OUTLINE).toContain("verify the existing action rather than submitting another one");
});
