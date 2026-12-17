import { auth } from "@/auth";
import ensureAppSchema from "@/app/api/utils/ensureAppSchema";
import getWorkspaceUser from "@/app/api/utils/getWorkspaceUser";
import { blackbaudApiFetch } from "@/app/api/utils/blackbaud";
import { pledgeScope, readReminderSelection } from "@/app/api/utils/pledgePaymentStore";
import { isReviewerRole } from "@/utils/workspaceRoles";
import { getStandingsPeriods } from "@/utils/standingsPeriods";
import { normalizePledge, normalizeInstallments, OPEN_PLEDGE_QUERY_ID, pledgeWorklist } from "@/utils/pledgePayments";
import { PLEDGE_REMINDER_LIMIT, REMINDER_FIELDS, pledgeReminderIssue, pledgeReminderRecipient } from "@/utils/pledgeReminders";
import { calendarDate } from "@/utils/prospectActivity";
import { pledgeReminderEmailRecipient, reminderEmailText, reminderPdfFilename } from "@/utils/pledgeReminderHandoff";
import { renderPledgeReminderPdf } from "@/app/api/utils/pledgeReminderPdf";
import { createReminderLogStore } from "@/app/api/utils/pledgeReminderLogStore";

export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const fail = (message, status = 409) => Object.assign(new Error(message), { publicStatus: status });
const hold = (row, reason) => Object.assign(fail(`Pledge ${row.lookupId}: ${reason}`), { changedPledgeId: row.id });

async function verifyBalance(row, connection) {
  const read = path => blackbaudApiFetch(path, { ...connection, timeoutMs: 6500 });
  try {
    const gift = normalizePledge(await read(`/gift/v1/gifts/${row.id}`), row.id);
    if (gift.constituentId !== row.constituentId || gift.lookupId !== row.lookupId)
      throw hold(row, "The pledge details changed in NXT. Review this pledge before continuing.");
    if (!gift.balanceCents) throw hold(row, "NXT shows no balance remaining. No reminder is needed.");
    if (gift.balanceCents !== row.balanceCents || gift.totalCents !== row.totalCents)
      throw hold(row, "The amount changed in NXT. Refresh this pledge and review the new amount.");
    // A payment can move between installments without changing the pledge total.
    const schedule = normalizeInstallments(await read(`/gft-gifts/v2/gifts/${row.id}/installments`), gift);
    if (schedule.length !== row.installments.length || schedule.some((entry, index) => {
      const saved = row.installments[index];
      return entry.id !== saved.id || entry.date !== saved.date || entry.balanceCents !== saved.balanceCents ||
        entry.amountCents !== saved.amountCents;
    })) throw hold(row, "The payment schedule changed in NXT. Refresh this pledge and review the new due date and amount.");
  } catch (error) {
    if (error.changedPledgeId === row.id) throw error;
    throw fail(`Pledge ${row.lookupId}: We couldn't confirm the balance with NXT. Nothing was sent. Please try again.`, 503);
  }
}
function selectedRows(cache, body, today) {
  if (cache.requiresQueryRefresh || String(cache.source?.queryId) !== OPEN_PLEDGE_QUERY_ID || cache.job?.id !== body.jobId ||
    !cache.job?.discoveryComplete || !["completed", "completed_with_errors"].includes(cache.job.status) || body.today !== today)
    throw fail("The saved worklist changed or is still refreshing. Reload it before preparing reminders.");
  const rows = pledgeWorklist(cache.records, today)[body.view];
  return body.pledges.map(ref => {
    const matches = rows.filter(row => row.id === ref.id);
    if (matches.length !== 1 || matches[0].refreshedAt !== ref.refreshedAt) throw fail("A selected pledge changed or is no longer due in this view. Reload the worklist.");
    const issue = pledgeReminderIssue(matches[0]);
    if (issue) throw fail(issue);
    return matches[0];
  });
}
export async function POST(request) {
  try {
    const origin = new URL(request.url).origin;
    if (request.headers.get("origin") !== origin || !request.headers.get("content-type")?.startsWith("application/json")) throw fail("Open pledge reminders in the app before continuing.", 403);
    const session = await auth();
    if (!session?.user?.email) throw fail("Please sign in.", 401);
    await ensureAppSchema();
    const { sessionUser: user } = await getWorkspaceUser(session, request);
    if (!user || user.active !== true || !isReviewerRole(user.role)) throw fail("Pledge reminders are restricted to Advancement Services and admins.", 403);
    const raw = await request.text();
    if (raw.length > 40000) throw fail("Select fewer pledges.", 413);
    let body; try { body = JSON.parse(raw); } catch { throw fail("Invalid reminder request.", 400); }
    if (!body || !["prepare", "check", "pdf", "check_selection"].includes(body.operation) || !["pastDue", "upcoming"].includes(body.view) ||
      typeof body.jobId !== "string" || !Array.isArray(body.pledges) || !body.pledges.length || body.pledges.length > PLEDGE_REMINDER_LIMIT ||
      (body.operation !== "check_selection" && body.pledges.length !== 1) || new Set(body.pledges.map(ref => ref?.id)).size !== body.pledges.length ||
      body.pledges.some(ref => !ref || typeof ref.id !== "string" || !/^[1-9]\d{0,18}$/.test(ref.id) || typeof ref.refreshedAt !== "string" || ref.refreshedAt.length > 40))
      throw fail("Choose saved pledges from this worklist.", 400);
    if (body.operation === "pdf" && (body.confirm !== true || calendarDate(body.letterDate) !== body.letterDate ||
      !body.fields || typeof body.fields !== "object" || Array.isArray(body.fields) ||
      REMINDER_FIELDS.some(key => typeof body.fields[key] !== "string" || body.fields[key].length > 500)))
      throw fail("Review the recipient, letter date and saved pledge amounts before preparing the PDF.", 400);
    const today = getStandingsPeriods().asOf;
    const scope = pledgeScope(user.id, origin);
    const ids = body.pledges.map(ref => ref.id);
    const recheckSelection = async () => selectedRows(await readReminderSelection(scope, ids), body, getStandingsPeriods().asOf);
    const rows = await recheckSelection();
    // After serial live checks, catch any concurrent list refresh across the batch.
    if (body.operation === "check_selection") return Response.json({ selectionCurrent: true }, { headers });
    const row = rows[0];
    const connection = { userId: user.id, authUserId: user.id, origin, method: "GET", maxRetries: 0 };
    await verifyBalance(row, connection);
    if (body.operation === "check") {
      await recheckSelection();
      return Response.json({ verified: true, pledgeId: row.id, refreshedAt: row.refreshedAt }, { headers });
    }
    const profile = await blackbaudApiFetch(`/constituent/v1/constituents/${row.constituentId}`, { ...connection, timeoutMs: 8000 });
    const recipient = pledgeReminderRecipient(profile, row.constituentId, today);
    if (body.operation === "pdf") {
      const fields = Object.fromEntries(REMINDER_FIELDS.map(key => [key, body.fields[key].trim()]));
      const draft = { pledge: row, ...recipient, fields };
      const pdf = await renderPledgeReminderPdf(draft, { letterDate: body.letterDate, today, view: body.view });
      await recheckSelection();
      const email = pledgeReminderEmailRecipient(profile, row.constituentId);
      const filename = reminderPdfFilename(row, body.letterDate);
      let recording = null;
      if (!email.reason) {
        try { recording = await createReminderLogStore().prepare({ ownerId: user.id, origin, draft, email: email.address,
          letterDate: body.letterDate, today, view: body.view, filename }); } catch { /* PDF/email preparation still works if local tracking is unavailable. */ }
      }
      return Response.json({ handoff: {
        pledgeId: row.id, refreshedAt: row.refreshedAt, letterDate: body.letterDate, checkedAt: new Date().toISOString(),
        filename, pdf: pdf.toString("base64"), recording,
        email, ...reminderEmailText(fields.Addressee),
      } }, { headers });
    }
    await recheckSelection();
    return Response.json({ draft: { pledge: row, ...recipient, checkedAt: new Date().toISOString() } }, { headers });
  } catch (error) {
    return Response.json({ changedPledgeId: error.changedPledgeId, error: error.publicStatus ? error.message : "Mailing details could not be verified. Saved pledges are unchanged. Check your NXT connection, then continue preparation." },
      { status: error.publicStatus || 503, headers });
  }
}
