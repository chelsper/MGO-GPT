import { spawnSync } from "node:child_process";

export const browserStep = "Browser outreach checks (desktop and mobile)";
const repository = "chelsper/MGO-GPT";
const workflow = ".github/workflows/ju-release-gate.yml";

export function githubReleaseRead(route) {
  const result = spawnSync("gh", ["api", "--hostname", "github.com", "--method", "GET", route], {
    encoding: "utf8", timeout: 30000, maxBuffer: 10 * 1024 * 1024,
  });
  // CLI diagnostics may contain credentials; never echo them in release output.
  if (result.error || result.signal || result.status !== 0)
    throw new Error("Cannot verify GitHub release checks. Promotion is blocked; check GitHub access and retry verification.");
  try { return JSON.parse(result.stdout); }
  catch { throw new Error("Invalid GitHub check evidence. Promotion is blocked."); }
}

export async function requireBrowserReleaseGate(commitSha, read = githubReleaseRead) {
  if (!/^[a-f0-9]{40}$/.test(commitSha || "")) throw new Error("Exact commit required for browser release checks.");
  const response = await read(`/repos/${repository}/actions/workflows/ju-release-gate.yml/runs?head_sha=${commitSha}&event=push&per_page=100`);
  const runs = response?.workflow_runs;
  if (!Array.isArray(runs)) throw new Error("GitHub release check evidence is unavailable.");
  const run = runs.filter(item => item.head_sha === commitSha && item.head_branch === "main" &&
    item.event === "push" && item.path === workflow)
    .sort((a, b) => b.run_number - a.run_number || b.run_attempt - a.run_attempt)[0];
  if (!run || !Number.isSafeInteger(run.id) || run.id < 1 || !Number.isSafeInteger(run.run_number) || run.run_number < 1 ||
      !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1 ||
      run.status !== "completed" || run.conclusion !== "success")
    throw new Error("The latest main-branch release gate has not passed for this exact commit. Promotion is blocked.");
  // An earlier successful attempt must not mask a failed, pending, or skipped rerun.
  const jobs = await read(`/repos/${repository}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`);
  const matches = jobs?.jobs?.filter(job => job.name === "JU release gate");
  const job = matches?.length === 1 ? matches[0] : null;
  const steps = job?.steps?.filter(step => step.name === browserStep);
  if (job?.head_sha !== commitSha || job.status !== "completed" || job.conclusion !== "success" ||
      steps?.length !== 1 || steps[0].status !== "completed" || steps[0].conclusion !== "success")
    throw new Error("Mandatory desktop/mobile browser checks did not pass for this release attempt. Promotion is blocked.");
  return { runId: run.id, attempt: run.run_attempt, commitSha, browserChecks: "passed" };
}
