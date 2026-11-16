// Resolver demo (Phase 7) - runs a resolver job in the terminal so you
// can watch it go batch by batch, press Ctrl+C, run it again, and see it
// continue where it stopped.
//
// SAFE BY DESIGN:
//   - made-up artist names only ("Demo Artist 00001" ...), no library file read
//   - FAKE AI (providers/fakeResolverProvider.js): no network, no key, no cost
//   - its own throwaway database in apps/server/.demo/ (git-ignored),
//     never the real RESOLVER_DB_PATH
//
// Usage (PowerShell, in apps/server):
//   npm run demo:resolver                 start, or resume an interrupted run
//   npm run demo:resolver -- --reset      delete the demo database and start over
//   npm run demo:resolver -- --artists 2000 --pacing 100 --no-faults
//
// Demo-only speedups (printed when it starts): the pause between batches
// and the retry waits are shortened so the demo doesn't take an hour.
// The real runner uses 1500 ms between batches and 2 s / 4 s retry waits.

import { mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openJobStore, ownerIdFromDevToken } from "../src/jobs/jobStore.js";
import { createResolverJob, runResolverJob, RESOLVER_PACING_MS } from "../src/jobs/resolverRunner.js";
import { RESOLVER_BASE_DELAY_MS } from "../src/jobs/resolverProvider.js";
import { createFakeResolverProvider } from "../src/providers/fakeResolverProvider.js";

const here = dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = join(here, "..", ".demo");
const DEMO_DB = join(DEMO_DIR, "resolver-demo.db");
const DEMO_OWNER = ownerIdFromDevToken("demo-only-not-a-real-token");

function parseArgs(argv) {
  const opts = { reset: false, artists: 5000, pacing: 150, retryBase: 300, faults: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--reset") opts.reset = true;
    else if (a === "--no-faults") opts.faults = false;
    else if (a === "--artists") opts.artists = parseInt(argv[++i], 10);
    else if (a === "--pacing") opts.pacing = parseInt(argv[++i], 10);
    else if (a === "--retry-base") opts.retryBase = parseInt(argv[++i], 10);
    else if (a === "--help" || a === "-h") opts.help = true;
    else {
      console.error("Unknown option: " + a);
      opts.help = true;
    }
  }
  if (!Number.isInteger(opts.artists) || opts.artists < 1) opts.artists = 5000;
  if (!Number.isInteger(opts.pacing) || opts.pacing < 0) opts.pacing = 150;
  if (!Number.isInteger(opts.retryBase) || opts.retryBase < 0) opts.retryBase = 300;
  return opts;
}

function n(x) {
  return Number(x).toLocaleString("en-US");
}

// Made-up library: artist i has (i % 4) + 1 tracks, so the "most-used
// first" ordering is visible. No real names, no real paths.
function demoLibrary(count) {
  const lib = [];
  for (let i = 1; i <= count; i++) {
    const artist = "Demo Artist " + String(i).padStart(5, "0");
    const tracks = (i % 4) + 1;
    for (let j = 1; j <= tracks; j++) {
      lib.push({ id: "demo_" + i + "_" + j, artist, title: "Demo Song " + j, displayName: artist + " - Demo Song " + j });
    }
  }
  return lib;
}

// Fake AI trouble, deterministic: about 1 call in 9 is "too busy" (429),
// about 1 in 23 is "overloaded" (529). One specific batch fails all 3
// attempts so the "failed batches" count is visible too.
function demoFaults(enabled) {
  if (!enabled) return () => null;
  return (callNumber, names) => {
    if (names.includes("Demo Artist 00044")) return { code: "PROVIDER_OVERLOADED" };
    if (callNumber % 23 === 0) return { code: "PROVIDER_OVERLOADED" };
    if (callNumber % 9 === 0) return { code: "RATE_LIMITED" };
    return null;
  };
}

function batchLabel(job) {
  const size = job.batchSize;
  if (job.phase === "artist") {
    const total = Math.ceil(job.artistTotal / size);
    return "artist batch " + Math.ceil(job.cursor / size) + "/" + total;
  }
  const total = Math.ceil(job.titleTotal / size);
  return "title batch  " + Math.ceil(job.cursor / size) + "/" + total;
}

function countsLine(job) {
  return (
    "resolved " + n(job.resolved) +
    " | unrecognized " + n(job.unrecognized) +
    " | failed batches " + n(job.failedBatches) +
    " | " + n(job.processed) + "/" + n(job.total) + " names"
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log("Usage: npm run demo:resolver [-- --reset] [--artists N] [--pacing MS] [--retry-base MS] [--no-faults]");
    return;
  }

  if (opts.reset && existsSync(DEMO_DIR)) {
    rmSync(DEMO_DIR, { recursive: true, force: true });
    console.log("Demo database deleted. Starting fresh.\n");
  }
  mkdirSync(DEMO_DIR, { recursive: true });

  const store = openJobStore({ path: DEMO_DB });

  console.log("=== CCDJ resolver demo ===");
  console.log("Fake AI (no network, no cost). Made-up artist names. Throwaway database:");
  console.log("  " + DEMO_DB);
  console.log(
    "Demo speedups: " + opts.pacing + " ms between batches (real: " + RESOLVER_PACING_MS + " ms), " +
    "retry waits start at " + opts.retryBase + " ms (real: " + RESOLVER_BASE_DELAY_MS + " ms)."
  );
  console.log("Press Ctrl+C at any time, then run the same command again to resume.\n");

  // A run that was Ctrl+C'd is still marked "running" - exactly what a
  // crashed server leaves behind. Put it back in the queue to resume it.
  const interrupted = store.resetInterruptedJobs();
  let job = store.getActiveJobForOwner(DEMO_OWNER);

  if (job) {
    const label = interrupted.includes(job.jobId) ? "Found an interrupted job" : "Found a queued job";
    console.log(label + " (" + job.jobId + ").");
    console.log("Resuming from where it stopped: " + batchLabel(job) + " already saved.");
    console.log("Saved so far: " + countsLine(job) + "\n");
  } else {
    const finished = store.listJobsByStatus("done").filter((j) => j.ownerId === DEMO_OWNER);
    if (finished.length && !opts.reset) {
      const last = finished[finished.length - 1];
      console.log("The last demo job already finished: " + countsLine(last));
      console.log("Run  npm run demo:resolver -- --reset  to start a new one.");
      store.close();
      return;
    }
    const lib = demoLibrary(opts.artists);
    const created = createResolverJob(store, DEMO_OWNER, lib);
    job = created.job;
    console.log(
      "New job " + job.jobId + ": " + n(lib.length) + " made-up tracks, " +
      n(created.distinctArtists) + " distinct artists, " + n(job.artistTotal) + " need an era."
    );
    console.log("Batches of " + job.batchSize + ", most-used artists first.\n");
  }

  let stopping = false;
  process.on("SIGINT", () => {
    if (stopping) process.exit(130);
    stopping = true;
    const now = store.getJobById(job.jobId);
    console.log("\n\nStopped (Ctrl+C). Progress is saved up to the last finished batch:");
    console.log("  " + batchLabel(now) + " | " + countsLine(now));
    console.log("Run  npm run demo:resolver  again to continue from here.");
    // Exit without marking the job finished - the same state a crash leaves.
    process.exit(130);
  });

  const provider = createFakeResolverProvider({ fault: demoFaults(opts.faults) });
  const startedAt = Date.now();

  const final = await runResolverJob(store, job.jobId, {
    provider,
    pacingMs: opts.pacing,
    providerOptions: {
      baseDelayMs: opts.retryBase,
      onRetry: ({ attempt, code, delayMs }) => {
        console.log("    ! " + code + " on attempt " + attempt + " - waiting " + delayMs + " ms, then retrying");
      }
    },
    onProgress: (j, info) => {
      if (info.event === "titlePhaseStarted") {
        console.log("\nArtist pass finished. Title pass: " + n(j.titleTotal) + " song titles from artists with no answer.\n");
        return;
      }
      const note = info.failed ? "   <- gave up on this batch (" + info.failureCode + "), moving on" : "";
      console.log("  " + batchLabel(j) + " | " + countsLine(j) + note);
    }
  });

  const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log("\n=== Job " + final.status + " in " + secs + " s ===");
  console.log("  resolved:        " + n(final.resolved) + "   (got an era)");
  console.log("  unrecognized:    " + n(final.unrecognized) + "   (AI answered, didn't know the name)");
  console.log("  failed batches:  " + n(final.failedBatches) + "   (never got an answer; a later job re-sends these names)");
  console.log("  empty batches:   " + n(final.emptyBatches));
  if (final.lastError) console.log("  last error:      " + final.lastError);
  console.log("  fake AI calls:   " + n(provider.calls) + " this run (including retries)");
  console.log("\nRun  npm run demo:resolver -- --reset  to start over.");
  store.close();
}

main().catch((err) => {
  console.error("Demo failed: " + (err && err.message ? err.message : err));
  process.exit(1);
});
