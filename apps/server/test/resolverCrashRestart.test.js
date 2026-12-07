// Phase 7 gate: "kill server mid-job -> resumes from checkpoint" with a REAL
// process kill (the other crash tests only close the store in-process).
//
// Starts the actual src/index.js as a child process (temp database, random
// port, test token, the built-in fake resolver AI: no network, no key),
// starts a job over HTTP, hard-kills the server partway through, then starts
// a new server on the same database and checks the job finishes from where
// it stopped.
//
// Windows notes:
//  - The child is `node src/index.js` run directly (process.execPath), never
//    through npm or a shell: on Windows killing a wrapper can leave the real
//    server running as an orphan.
//  - child.kill() on Windows always terminates the process forcefully
//    (TerminateProcess; there are no POSIX signals), so it is a real crash
//    on every OS. "SIGKILL" makes that explicit on macOS/Linux too.
//  - Windows keeps SQLite files locked while a process has them open, so
//    cleanup waits for every child to exit before deleting the temp folder,
//    and retries the delete.
//
// Real timers (the resolver's 1.5 s pacing between batches), so this takes
// ~10-15 s. Timeouts are generous on purpose.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openJobStore } from "../src/jobs/jobStore.js";
import { DEV_TOKEN } from "./helpers.js";

const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOBS = "/v1/library/resolver-jobs";
const ARTISTS = 200; // 5 artist batches of 40, ~1.5 s apart

const START_TIMEOUT_MS = 30_000;
const EXIT_TIMEOUT_MS = 15_000;
const PROGRESS_TIMEOUT_MS = 60_000;
const FINISH_TIMEOUT_MS = 90_000;
const POLL_MS = 100;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeTracks(n) {
  return Array.from({ length: n }, (_, i) => {
    const artist = "Crash Artist " + String(i).padStart(4, "0");
    return { id: "t_" + i, artist, title: "Song " + i, displayName: artist + " - Song " + i };
  });
}

// Every child this file starts, so cleanup can always reach them.
const children = new Set();

// Last resort: if this test process itself exits early, don't leave a server behind.
process.on("exit", () => {
  for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill("SIGKILL");
});

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server process did not exit within " + timeoutMs + " ms")), timeoutMs);
    child.once("exit", () => { clearTimeout(timer); resolve(); });
  });
}

// Starts src/index.js; resolves once it prints its listening address.
function startServer(dbPath) {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // never a live call, whatever the shell has set
  Object.assign(env, {
    LIVE_AI_CALLS: "false",
    DEV_TOKENS: DEV_TOKEN,
    RESOLVER_DB_PATH: dbPath,
    PORT: "0" // any free port
  });
  const child = spawn(process.execPath, ["src/index.js"], {
    cwd: SERVER_DIR,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  children.add(child);
  child.output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (d) => { child.output += d; });
  child.stderr.on("data", (d) => { child.output += d; });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("server did not start within " + START_TIMEOUT_MS + " ms. Output:\n" + child.output));
    }, START_TIMEOUT_MS);
    const onData = () => {
      const m = child.output.match(/listening on (http:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        child.stdout.off("data", onData);
        child.baseUrl = m[1];
        resolve(child);
      }
    };
    child.stdout.on("data", onData);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("server exited early (code " + code + "). Output:\n" + child.output));
    });
  });
}

async function hardKill(child) {
  child.kill("SIGKILL");
  await waitForExit(child, EXIT_TIMEOUT_MS);
}

async function api(child, method, path, { body, headers = {} } = {}) {
  const res = await fetch(child.baseUrl + path, {
    method,
    headers: {
      authorization: "Bearer " + DEV_TOKEN,
      ...(body ? { "content-type": "application/json" } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, json: await res.json() };
}

async function pollJob(child, jobId, done, timeoutMs, what) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    const res = await api(child, "GET", JOBS + "/" + jobId);
    assert.equal(res.status, 200);
    last = res.json.data;
    if (done(last)) return last;
    await sleep(POLL_MS);
  }
  throw new Error("timed out waiting for " + what + "; last job state: " + JSON.stringify(last));
}

test("resolver job survives a real hard kill of the server and resumes from its checkpoint", { timeout: 240_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ccdj-crash-"));
  const dbPath = join(dir, "resolver-jobs.db");

  // Always runs, pass or fail (including a test timeout): kill any server
  // still alive, wait for it to exit, then delete the temp folder.
  t.after(async () => {
    for (const c of children) {
      if (c.exitCode === null && c.signalCode === null) {
        c.kill("SIGKILL");
        await waitForExit(c, EXIT_TIMEOUT_MS).catch(() => {});
      }
    }
    children.clear();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  // --- Run 1: start a job, then crash mid-job -------------------------------
  const first = await startServer(dbPath);

  const sync = await api(first, "POST", "/v1/library/sync", { body: { tracks: makeTracks(ARTISTS) } });
  assert.equal(sync.status, 200);
  const revision = sync.json.data.libraryRevision;

  const started = await api(first, "POST", JOBS, {
    body: { libraryRevision: revision },
    headers: { "idempotency-key": "crash-restart-1" }
  });
  assert.equal(started.status, 200);
  const jobId = started.json.data.jobId;
  assert.equal(started.json.data.artistTotal, ARTISTS);

  // Wait until at least 2 batches are saved but the artist phase isn't done.
  const before = await pollJob(first, jobId, (j) => j.processed >= 80, PROGRESS_TIMEOUT_MS, "2 saved batches");
  assert.equal(before.status, "running", "job should still be running when the server is killed");
  assert.ok(before.processed < ARTISTS, "job finished before the kill; nothing was tested");

  await hardKill(first);

  // --- Between runs: the database shows a real crash, not a clean stop ----
  // (A clean Ctrl+C would have put the job back to "queued".)
  let store = openJobStore({ path: dbPath });
  let atCrash;
  try {
    atCrash = store.getJobById(jobId);
    assert.equal(atCrash.status, "running", "after a hard kill the job is still marked running");
    assert.ok(atCrash.processed >= before.processed, "saved progress survived the kill");
    assert.ok(atCrash.processed < ARTISTS);
    // Progress is a clean checkpoint: exactly the first `processed` names have outcomes.
    const outcomes = store.getNameOutcomes(jobId, "artist");
    assert.equal(outcomes.length, ARTISTS);
    outcomes.forEach((row, i) => {
      if (i < atCrash.processed) assert.notEqual(row.outcome, null, "name " + i + " was saved before the kill");
      else assert.equal(row.outcome, null, "name " + i + " was not saved before the kill");
    });
  } finally {
    store.close();
  }

  // --- Run 2: a new server on the same database resumes the job ------------
  const second = await startServer(dbPath);
  assert.match(second.output, /Resuming 1 interrupted resolver job/);

  const firstLook = (await api(second, "GET", JOBS + "/" + jobId)).json.data;
  assert.ok(firstLook.processed >= atCrash.processed, "resumed from the checkpoint, not from zero");

  const final = await pollJob(second, jobId, (j) => ["done", "failed", "cancelled"].includes(j.status), FINISH_TIMEOUT_MS, "the job to finish");
  assert.equal(final.status, "done");
  assert.equal(final.failedBatches, 0);
  assert.equal(final.artistTotal, ARTISTS);
  assert.equal(final.processed, final.total);
  // Every name counted exactly once: a re-sent batch would break this sum.
  assert.equal(final.resolved + final.unrecognized, final.total);

  // A clean stop of the second server (as Ctrl+C would) is not needed:
  // t.after() kills it and removes the temp folder.
  await hardKill(second);

  store = openJobStore({ path: dbPath });
  try {
    const artists = store.getNameOutcomes(jobId, "artist");
    assert.ok(artists.every((r) => r.outcome !== null), "every artist has an outcome after the restart");
  } finally {
    store.close();
  }
});
