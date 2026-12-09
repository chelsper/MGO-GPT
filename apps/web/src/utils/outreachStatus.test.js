import { expect, it } from "vitest";
import { outreachEventStatus, outreachEventNotice } from "./outreachStatus";

it.each([
  [{state:"draft"}, "draft", "Draft saved - not sent to NXT"],
  [{state:"confirmed"}, "confirmed", "Saved to NXT"],
  [{state:"confirmed",result:{source:"nxt_existing"}}, "linked", "Already in NXT"],
  [{state:"processing"}, "verification", "NXT save not yet confirmed"],
  [{state:"review"}, "verification", "NXT save not yet confirmed"],
  [{state:"unexpected"}, "verification", "NXT save not yet confirmed"],
  [null, "verification", "NXT save not yet confirmed"],
  [{}, "verification", "NXT save not yet confirmed"],
])("labels saved status %j without inferring submission", (event, key, label) => {
  expect(outreachEventStatus(event)).toMatchObject({key,label});
  expect(outreachEventNotice(event)).toMatch(new RegExp(`^${label}\\. `));
});

it.each(["draft", "processing", "review", "unexpected", undefined])("never calls an existing-action source marker linked in state %s", state => {
  expect(outreachEventStatus({state,result:{source:"nxt_existing"}}).key).not.toBe("linked");
  expect(outreachEventNotice({state,result:{source:"nxt_existing"}})).not.toContain("Already in NXT");
});

it("keeps app-only saves neutral and verification instructions explicit", () => {
  expect(outreachEventNotice({state:"draft"})).toBe("Draft saved - not sent to NXT. Your notes are saved here. Choose Save to NXT when you are ready.");
  expect(outreachEventNotice({state:"review"})).toContain("Please do not enter it again.");
});

it("preserves specific server guidance without duplicating an existing canonical prefix", () => {
  const detail = "Resolve your earlier saved NXT submission first, then submit this same saved outcome.";
  expect(outreachEventNotice({state:"draft"}, detail)).toBe(`Draft saved - not sent to NXT. ${detail}`);
  const linked = "Already in NXT. No new NXT action, message or portfolio change was made.";
  expect(outreachEventNotice({state:"confirmed",result:{source:"nxt_existing"}}, linked)).toBe(linked);
  expect(outreachEventNotice({state:"draft"}, "   ")).toBe(outreachEventNotice({state:"draft"}));
});
