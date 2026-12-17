import { auth } from "@/auth";
import ensureAppSchema from "@/app/api/utils/ensureAppSchema";
import getWorkspaceUser from "@/app/api/utils/getWorkspaceUser";
import { blackbaudApiFetch } from "@/app/api/utils/blackbaud";
import { acquirePledgeStore, pledgeScope, readPledgeCache } from "@/app/api/utils/pledgePaymentStore";
import { newPledgeJob, pendingPledgeJob, refreshSinglePledge, runPledgeBatch } from "@/app/api/utils/pledgePaymentPipeline";
import { isPledgeQueryJob, pledgeQueryTransport } from "@/app/api/utils/pledgeQuerySource";
import { isReviewerRole } from "@/utils/workspaceRoles";
import { getStandingsPeriods } from "@/utils/standingsPeriods";

export const maxDuration = 120;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const fail = (message, status) => Object.assign(new Error(message), { publicStatus: status });
async function contextFor(request) {
  const session = await auth();
  if (!session?.user?.email) throw fail("Please sign in.", 401);
  await ensureAppSchema();
  const { sessionUser } = await getWorkspaceUser(session, request);
  if (!sessionUser || sessionUser.active === false || !isReviewerRole(sessionUser.role)) throw fail("This worklist is restricted to Advancement Services and admins.", 403);
  const origin = new URL(request.url).origin;
  return { userId: sessionUser.id, authUserId: sessionUser.id, origin, scope: pledgeScope(sessionUser.id, origin) };
}
const responseFor = async (scope, extra = {}) => Response.json({ ...await readPledgeCache(scope), today: getStandingsPeriods().asOf, ...extra }, { headers });
const failure = (error) => Response.json({ error: error.publicStatus ? error.message : "Could not load pledge payments. Saved progress is preserved; try Resume." }, { status: error.publicStatus || 500, headers });

export async function GET(request) {
  try { const context = await contextFor(request); return await responseFor(context.scope); }
  catch (error) { return failure(error); }
}

async function refreshOne(store, context, body) {
  const { job } = store;
  if (!isPledgeQueryJob(job) || !job.discoveryComplete || job.id !== body.jobId ||
    !["completed", "completed_with_errors"].includes(job.status))
    throw fail("The list changed or is still refreshing. Reload the list before checking this pledge.", 409);
  const item = await store.itemForRefresh(job.id, body.pledgeId);
  if (!item?.payload || item.payload.id !== body.pledgeId || item.payload.refreshedAt !== body.refreshedAt ||
    !item.payload.constituentId || !["success", "failed"].includes(item.status))
    throw fail("This pledge changed or left the list. Reload the saved list and check again.", 409);
  let updated;
  try {
    updated = await refreshSinglePledge(item, url => blackbaudApiFetch(url, {
      userId: context.userId, authUserId: context.authUserId, origin: context.origin,
      method: "GET", timeoutMs: 10000, maxRetries: 0,
    }));
  } catch (error) {
    if (error.pledgeCode === "single_refresh_limit")
      throw fail("This pledge needs more time. Use Refresh from NXT for the full list.", 409);
    throw fail("NXT could not verify this pledge. The previous amounts are still shown. Please try again later.", 503);
  }
  await store.saveItem(updated);
  if (item.status === "failed" && !(await store.counts(job.id)).failed)
    await store.saveJob({ ...job, status: "completed" });
  return responseFor(context.scope, { refreshedPledge: { id: updated.pledgeId, settled: updated.payload === null } });
}

export async function POST(request) {
  let store;
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw fail("Invalid request origin.", 403);
    const context = await contextFor(request);
    let body;
    try { body = await request.json(); } catch { throw fail("Invalid refresh request.", 400); }
    const { action } = body || {};
    if (!["start", "resume", "retry_failed", "cancel", "refresh_one"].includes(action)) throw fail("Choose a valid refresh action.", 400);
    if (action === "refresh_one") {
      if (!origin || !request.headers.get("content-type")?.startsWith("application/json")) throw fail("Refresh from the pledge list.", 403);
      if (typeof body.pledgeId !== "string" || !/^[1-9]\d{0,19}$/.test(body.pledgeId) ||
        typeof body.refreshedAt !== "string" || !Number.isFinite(Date.parse(body.refreshedAt)))
        throw fail("Choose a saved pledge to refresh.", 400);
    }
    store = await acquirePledgeStore(context.scope, context.userId);
    if (!store) throw fail("Another batch is running. Wait a moment, then resume.", 409);
    if (action === "refresh_one") return await refreshOne(store, context, body);
    let job = store.job;
    if (action === "start") {
      if (pendingPledgeJob(job) && isPledgeQueryJob(job)) throw fail("A refresh is already saved. Resume or cancel it first.", 409);
      job = newPledgeJob();
      await store.saveJob(job);
    } else {
      if (!job || body.jobId !== job.id) throw fail("This refresh has changed. Reload the page.", 409);
      if (action === "cancel") {
        await store.saveJob({ ...job, status: "cancelled", resumeAfter: null });
        return await responseFor(context.scope);
      }
      if (!isPledgeQueryJob(job)) throw fail("This saved refresh used the old all-pledges source. Select Use query 12033 to start the query-scoped worklist. Cached results are preserved.", 409);
      if (action === "retry_failed") {
        if (!job.discoveryComplete) throw fail("Finish finding pledges before retrying failed items.", 409);
        await store.retryFailed(job.id);
        job = { ...job, status: "running", completedAt: null, error: null };
      }
    }
    await runPledgeBatch({ job, store, query: pledgeQueryTransport(context), read: (url) => blackbaudApiFetch(url, {
      userId: context.userId, authUserId: context.authUserId, origin: context.origin,
      timeoutMs: 12000, maxRetries: 1,
    }) });
    return await responseFor(context.scope);
  } catch (error) { return failure(error); }
  finally { if (store) await store.release().catch(() => {}); }
}
