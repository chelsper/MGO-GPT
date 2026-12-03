import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { workflowEnvironment } from "./workflow-gate.mjs";

// The browser has no application credentials and cannot contact live services.
const run = spawnSync(process.execPath, [fileURLToPath(new URL("../test/browser/run.mjs", import.meta.url))], {
  env: workflowEnvironment(), stdio: "inherit", timeout: 12 * 60 * 1000,
});
if (run.error || run.signal) console.error("Browser checks did not complete. Release is blocked.");
process.exitCode = run.status ?? 1;
