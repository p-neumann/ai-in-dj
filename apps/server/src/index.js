// Entry point for running the server for real (not for tests - tests use
// app.js's buildApp() directly via Fastify's .inject(), no port needed).
//
// Provider selection is deliberately conservative: the mock provider is
// used unless BOTH ANTHROPIC_API_KEY is set AND LIVE_AI_CALLS=true is set.
// Setting LIVE_AI_CALLS=true is a manual, explicit action - never done by
// any code in this repo - and should only happen after you've decided to
// authorize a real (paid) API call.

import { buildApp } from "./app.js";
import { createMockProvider } from "./providers/mockProvider.js";
import { createAnthropicProvider } from "./providers/anthropicProvider.js";
import { createFakeResolverProvider } from "./providers/fakeResolverProvider.js";
import { openJobStore } from "./jobs/jobStore.js";
import { createResolverScheduler } from "./jobs/resolverScheduler.js";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT || 8080);
const devTokens = (process.env.DEV_TOKENS || "").split(",").map((t) => t.trim()).filter(Boolean);

if (devTokens.length === 0) {
  console.error(
    "DEV_TOKENS is not set. Copy .env.example to .env and set at least one " +
      "development token (any random string you choose) before starting the server."
  );
  process.exit(1);
}

let provider;
// The resolver needs its own simulated provider: the general mock doesn't
// know the resolver prompts. Same live/simulated rule as everything else.
let resolverProvider;
if (process.env.LIVE_AI_CALLS === "true" && process.env.ANTHROPIC_API_KEY) {
  console.warn("LIVE_AI_CALLS=true - this server will make REAL, PAID Anthropic API calls.");
  provider = createAnthropicProvider(process.env.ANTHROPIC_API_KEY);
  resolverProvider = provider;
} else {
  console.log("Using the SIMULATED provider - no network calls, no API key needed.");
  provider = createMockProvider();
  resolverProvider = createFakeResolverProvider();
}

// Resolver jobs (Phase 7): SQLite file from RESOLVER_DB_PATH, else
// apps/server/.data/resolver-jobs.db (git-ignored).
const resolverDbPath =
  process.env.RESOLVER_DB_PATH || join(dirname(fileURLToPath(import.meta.url)), "..", ".data", "resolver-jobs.db");
mkdirSync(dirname(resolverDbPath), { recursive: true });
const jobStore = openJobStore({ path: resolverDbPath });
const scheduler = createResolverScheduler(jobStore, { provider: resolverProvider });
const resumed = scheduler.start();
if (resumed.length) console.log(`Resuming ${resumed.length} interrupted resolver job(s).`);

const app = buildApp({ devTokens, provider, resolverJobs: { store: jobStore, scheduler } });

// Ctrl+C / stop: running resolver jobs pause at their next batch and go
// back to "queued" (resumed on the next start). A second Ctrl+C quits at once.
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) process.exit(130);
  shuttingDown = true;
  console.log("");
  console.log("Stopping: letting resolver jobs reach a checkpoint (Ctrl+C again to quit now)...");
  await scheduler.stop();
  await app.close();
  jobStore.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

app.listen({ port: PORT, host: "localhost" }, (err, address) => {
  if (err) {
    console.error(err);
    process.exit(1);
  }
  console.log(`CCDJ server listening on ${address} (provider: ${provider.kind})`);
});
