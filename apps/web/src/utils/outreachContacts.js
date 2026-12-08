// Never infer a country/area code, translate letters, or dial a list of numbers.
export function outreachPhoneHref(value) {
  if (typeof value !== "string" || /[\r\n\x00-\x1f\x7f]/.test(value)) return null;
  const match = /^(\+?[\d ().-]+?)(?:\s*(?:ext\.?|x)\s*(\d{1,8}))?$/i.exec(value.trim());
  if (!match) return null;
  const number = match[1].replace(/[ ().-]/g, "");
  if (!/^\+?\d{7,15}$/.test(number)) return null;
  return `tel:${number}${match[2] ? `;ext=${match[2]}` : ""}`;
}

export function outreachContactRows(person) {
  const seen = new Set();
  const groups = Array.isArray(person?.contactDetails) ? person.contactDetails.map(contact =>
    [contact.label, contact.type, contact.values]) : [
    ["Phone", "phone", person?.phones],
    ["Alternate phone", "phone", person?.alternatePhones],
    ["Email", "email", person?.emails],
  ];
  return groups.flatMap(([label, type, values]) => (values || []).flatMap(raw => {
    const value = String(raw ?? "").trim();
    if (!value) return [];
    const href = type === "phone" ? outreachPhoneHref(value) : null;
    const key = `${type}:${href || (type === "email" ? value.toLowerCase() : value)}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{key, label, type, value, href}];
  }));
}

export function outreachContactLabel(column, fallback) {
  const match = /^(Cell|Mobile|Home|Business|Primary|Preferred) (Phone|Email)\b/i.exec(column || "");
  return match ? `${match[1][0].toUpperCase()}${match[1].slice(1).toLowerCase()} ${match[2].toLowerCase()}` : fallback;
}

export function outreachContactMappings(settings = {}) {
  return [
    { column: settings.phoneColumn, type: "phone", label: outreachContactLabel(settings.phoneColumn, "Phone") },
    { column: settings.alternatePhoneColumn, type: "phone", label: outreachContactLabel(settings.alternatePhoneColumn, "Alternate phone") },
    ...(settings.additionalContacts || []).filter(contact => contact.type === "phone"),
    { column: settings.emailColumn, type: "email", label: outreachContactLabel(settings.emailColumn, "Email") },
    ...(settings.additionalContacts || []).filter(contact => contact.type === "email"),
  ].filter(contact => contact.column);
}
