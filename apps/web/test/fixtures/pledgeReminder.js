// Fictional data only. Never replace these with a real donor, email, or payment details.
export const reminderToday = "2026-11-20";
export const reminderPledge = {
  id: "1", constituentId: "10", lookupId: "SAMPLE-P100", name: "Avery Example", stale: false,
  totalCents: 1000000, paidToDateCents: 200000, balanceCents: 700000, amountDueCents: 200000,
  dueDate: "2026-11-01", refreshedAt: "2026-11-20T13:00:00Z", fundDescriptions: ["Fictional Scholarship Fund"],
};
export const reminderFields = { Addressee: "Avery Example", Address_Line_1: "10 Fictional Street", Address_Line_2: "Suite 2",
  City: "Jacksonville", State: "FL", Zip: "01234" };
export const reminderDraft = { pledge: reminderPledge, fields: reminderFields, blocked: "", warnings: [], checkedAt: "2026-11-20T14:00:00Z" };
export const reminderSource = { jobId: "fictional-job", today: reminderToday, view: "pastDue", rows: [reminderPledge] };

export function mockPledgeRequests() {
  const requests = [];
  const row = {
    ...reminderPledge,
    payments: [{ giftId: "20", date: "2026-10-10", amountCents: 200000 }],
    installments: [
      { id: "11", date: "2026-11-01", amountCents: 500000, balanceCents: 200000 },
      { id: "12", date: "2027-06-01", amountCents: 500000, balanceCents: 500000 },
    ],
  };
  const report = { today: reminderToday, issues: [], records: [row],
    job: { id: reminderSource.jobId, status: "completed", discoveryComplete: true, success: 1, failed: 0, total: 1 } };
  return { requests, fetch: async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ url, body });
    if (url === "/api/pledge-payments" && !body) return Response.json(report);
    if (url === "/api/pledge-payments" && body?.action === "refresh_one" && body.pledgeId === row.id) {
      row.refreshedAt = "2026-11-20T16:00:00Z";
      row.installments[0].balanceCents = 0;
      row.balanceCents = 500000;
      row.payments.push({ giftId: "21", date: "2026-11-19", amountCents: 200000 });
      return Response.json({ ...report, refreshedPledge: { id: row.id, settled: false } });
    }
    if (url === "/api/pledge-payments/reminders" && body?.operation === "prepare")
      return Response.json({ draft: reminderDraft });
    if (url === "/api/pledge-payments/reminders" && body?.operation === "check")
      return Response.json({ changedPledgeId: row.id, error: "The amount changed in NXT." }, { status: 409 });
    throw new Error("Unexpected pledge operation");
  }};
}
