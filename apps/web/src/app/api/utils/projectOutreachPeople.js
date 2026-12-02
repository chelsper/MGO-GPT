import { createHash } from "node:crypto";
import { blackbaudApiFetch, getBlackbaudConstituentById } from "./blackbaud";
import { listError } from "./listConfigurations";
import { canManageWorkspaceRole } from "@/utils/workspaceRoles";

const idPattern = /^[1-9][0-9]{0,18}$/;
const text = (value) =>
  typeof value === "string" ? value.trim().slice(0, 300) : "";
function options(c) {
  if (!canManageWorkspaceRole(c.user.role))
    throw listError("Only project managers can add people.", 403);
  return {
    userId: c.user.id,
    authUserId: c.user.id,
    origin: c.origin,
    method: "GET",
    timeoutMs: 12000,
    maxRetries: 0,
  };
}
export async function searchOutreachPeople(c, query) {
  const request = options(c);
  if (
    typeof query !== "string" ||
    query.trim().length < 2 ||
    query.length > 100
  )
    throw listError(
      "Enter at least two characters of a name or constituent ID.",
    );
  const result = await blackbaudApiFetch(
    "/constituent/v1/constituents/search",
    {
      ...request,
      searchParams: { search_text: query.trim(), limit: 20 },
    },
  );
  const rows = Array.isArray(result) ? result : result?.value;
  if (!Array.isArray(rows))
    throw listError("NXT did not return search results. Try again later.", 502);
  const people = new Map();
  for (const row of rows.slice(0, 20)) {
    const id = String(row?.id ?? "");
    const name =
      text(row?.name) ||
      [text(row?.first), text(row?.middle), text(row?.last)]
        .filter(Boolean)
        .join(" ");
    if (idPattern.test(id) && name)
      people.set(id, {
        constituentId: id,
        name,
        lookupId: text(row.lookup_id),
      });
  }
  return { people: [...people.values()] };
}
export async function checkOutreachPerson(c, constituentId) {
  const request = options(c);
  if (typeof constituentId !== "string" || !idPattern.test(constituentId))
    throw listError("Select an NXT search result.");
  const record = await getBlackbaudConstituentById({
    ...request,
    constituentId,
    requestOptions: { timeoutMs: 12000, maxRetries: 0 },
  });
  if (String(record?.raw?.id ?? "") !== constituentId || !text(record?.name))
    throw listError(
      "NXT could not verify that person. Search again; nothing was added.",
      502,
    );
  const raw = record.raw;
  const phone = raw.phone || raw.primary_phone;
  const email = raw.email || raw.primary_email;
  const number = text(phone?.number) || text(phone);
  const address = text(email?.address) || text(email);
  const person = {
    constituentId,
    name: text(record.name),
    lookupId: text(record.lookupId),
    phones: phone?.inactive || phone?.do_not_call ? [] : number ? [number] : [],
    alternatePhones: [],
    emails:
      email?.inactive || email?.do_not_email ? [] : address ? [address] : [],
    restrictions: [
      ...(phone?.do_not_call ? ["Do not call"] : []),
      ...(raw.deceased ? ["Deceased"] : []),
      ...(raw.inactive ? ["Inactive record"] : []),
    ],
  };
  return {
    person,
    fingerprint: createHash("sha256")
      .update(JSON.stringify(person))
      .digest("hex"),
  };
}
