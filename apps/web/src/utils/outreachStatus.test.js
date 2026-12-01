import { expect, it } from "vitest";
import { outreachEventStatus, outreachEventNotice } from "./outreachStatus";

it.each([
  [{state:"draft"}, "draft", "Saved in app only"],
  [{state:"confirmed"}, "confirmed", "Confirmed in NXT"],
  [{state:"confirmed",result:{source:"nxt_existing"}}, "linked", "Existing NXT action linked"],
  [{state:"processing"}, "verification", "Needs NXT verification"],
  [{state:"review"}, "verification", "Needs NXT verification"],
  [{state:"unexpected"}, "verification", "Needs NXT verification"],
  [null, "verification", "Needs NXT verification"],
  [{}, "verification", "Needs NXT verification"],
])("labels saved status %j without inferring submission", (event, key, label) => {
  expect(outreachEventStatus(event)).toMatchObject({key,label});
  expect(outreachEventNotice(event)).toMatch(new RegExp(`^${label}\\. `));
});

it.each(["draft", "processing", "review", "unexpected", undefined])("never calls an existing-action source marker linked in state %s", state => {
  expect(outreachEventStatus({state,result:{source:"nxt_existing"}}).key).not.toBe("linked");
  expect(outreachEventNotice({state,result:{source:"nxt_existing"}})).not.toContain("Existing NXT action linked");
});

it("keeps app-only saves neutral and verification instructions explicit", () => {
  expect(outreachEventNotice({state:"draft"})).toBe("Saved in app only. Your outcome is saved. No NXT action has been submitted for it.");
  expect(outreachEventNotice({state:"review"})).toContain("Verify the existing action; do not submit a replacement.");
});

it("preserves specific server guidance without duplicating an existing canonical prefix", () => {
  const detail = "Resolve your earlier saved NXT submission first, then submit this same saved outcome.";
  expect(outreachEventNotice({state:"draft"}, detail)).toBe(`Saved in app only. ${detail}`);
  const linked = "Existing NXT action linked. No new NXT action, message or portfolio change was made.";
  expect(outreachEventNotice({state:"confirmed",result:{source:"nxt_existing"}}, linked)).toBe(linked);
  expect(outreachEventNotice({state:"draft"}, "   ")).toBe(outreachEventNotice({state:"draft"}));
});
