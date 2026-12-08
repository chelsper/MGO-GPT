import { expect, it } from "vitest";
import { outreachContactRows, outreachPhoneHref, outreachContactMappings } from "./outreachContacts";

it.each([
  ["(904) 555-0100", "tel:9045550100"],
  ["+1 (904) 555-0100", "tel:+19045550100"],
  ["904.555.0100 ext. 123", "tel:9045550100;ext=123"],
  ["9045550100 x42", "tel:9045550100;ext=42"],
  ["555-0100", "tel:5550100"],
  ["+44 20 7946 0958", "tel:+442079460958"],
])("makes a call link only from a single explicit phone: %s", (value, expected) => {
  expect(outreachPhoneHref(value)).toBe(expected);
});
it.each(["",null,123,"911","javascript:alert(1)","5550100/5550101","5550100,5550101","5550100;123","5550100#123","5550100\n123","5550100\r\nX:123","5550100 ext. someone","+1+9045550100","1234567890123456","1-800-FLOWERS","<5550100>","5550100 ext 123456789"])("keeps unsafe or ambiguous phones non-clickable: %j", value => {
  expect(outreachPhoneHref(value)).toBeNull();
});
it("deduplicates the same number across mapped columns but preserves distinct extensions", () => {
  expect(outreachContactRows({phones:["904-555-0100"],alternatePhones:["(904) 555-0100","9045550100 x2"],emails:["avery@example.test","avery@example.test",""]}).map(c=>[c.label,c.href,c.value])).toEqual([
    ["Phone","tel:9045550100","904-555-0100"],
    ["Alternate phone","tel:9045550100;ext=2","9045550100 x2"],
    ["Email",null,"avery@example.test"],
  ]);
});
it("keeps empty optional contacts hidden and never makes email send links", () => {
  expect(outreachContactRows(null)).toEqual([]);
  expect(outreachContactRows({phones:[],emails:["avery@example.test"]})[0].href).toBeNull();
});
it("uses labeled query contacts without falling back to old phone values", () => {
  const rows = outreachContactRows({phones:["904-555-0199"],contactDetails:[
    {label:"Cell phone",type:"phone",values:["904-555-0100"]},
    {label:"Home phone",type:"phone",values:["(904) 555-0100",""]},
    {label:"Business phone",type:"phone",values:["904-555-0101 x2"]},
    {label:"Primary email",type:"email",values:["Avery@example.test"]},
    {label:"Business email",type:"email",values:["avery@example.test","work@example.test"]},
  ]});
  expect(rows.map(c=>c.label)).toEqual(["Cell phone","Business phone","Primary email","Business email"]);
  expect(rows.map(c=>c.value)).not.toContain("904-555-0199");
  expect(rows[1].href).toBe("tel:9045550101;ext=2");
  expect(rows.filter(c=>c.type==="email").every(c=>c.href===null)).toBe(true);
  expect(outreachContactRows({phones:["904-555-0199"],contactDetails:[]})).toEqual([]);
});
it("labels email outputs as email even when NXT calls their value Phone Number", () => {
  expect(outreachContactMappings({phoneColumn:"Cell Phone 1 1 Number",alternatePhoneColumn:"Home Phone 1 Phone Number",
    emailColumn:"Primary Email 1 Phone Number",additionalContacts:[{column:"Business Phone 1 Phone Number",type:"phone",label:"Business phone"}]}))
    .toMatchObject([{label:"Cell phone",type:"phone"},{label:"Home phone",type:"phone"},
      {label:"Business phone",type:"phone"},{label:"Primary email",type:"email"}]);
});
