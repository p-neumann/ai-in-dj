// Tests for the resolver job store (decision 0023, CLAUDE.md 6.6).
// No AI calls, no runner - just: does the store save, scope, count and
// survive a restart correctly.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { openJobStore, ownerIdFromDevToken, JobStoreError, SCHEMA_VERSION } from "../src/jobs/jobStore.js";

const OWNER_A = ownerIdFromDevToken("dev-token-a");
const OWNER_B = ownerIdFromDevToken("dev-token-b");

function names(n, prefix = "Artist ") {
  return Array.from({ length: n }, (_, i) => prefix + i);
}

function memStore() {
  let t = 1000;
  return openJobStore({ path: ":memory:", now: () => ++t });
}

function runningJob(store, opts) {
  const { job } = store.createJob(OWNER_A, opts);
  store.markRunning(job.jobId);
  return job.jobId;
}

test("ownerIdFromDevToken: stable SHA-256, never the token itself", () => {
  const id = ownerIdFromDevToken("dev-token-a");
  assert.match(id, /^dev_[0-9a-f]{64}$/);
  assert.equal(id, OWNER_A);
  assert.ok(!id.includes("dev-token-a"));
  assert.notEqual(OWNER_A, OWNER_B);
});

test("createJob: saves names in order and starts queued in the artist phase", () => {
  const store = memStore();
  const { job, created } = store.createJob(OWNER_A, { artistNames: ["Rihanna", "Drake", "Daddy Yankee"] });
  assert.equal(created, true);
  assert.equal(job.status, "queued");
  assert.equal(job.phase, "artist");
  assert.equal(job.cursor, 0);
  assert.equal(job.batchSize, 40);
  assert.equal(job.total, 3);
  assert.deepEqual(store.getNameOutcomes(job.jobId, "artist").map((r) => r.name), ["Rihanna", "Drake", "Daddy Yankee"]);
  store.close();
});

test("createJob: rejects bad input", () => {
  const store = memStore();
  assert.throws(() => store.createJob(OWNER_A, { artistNames: "Rihanna" }), JobStoreError);
  assert.throws(() => store.createJob(OWNER_A, { artistNames: ["ok", "  "] }), JobStoreError);
  assert.throws(() => store.createJob(OWNER_A, { artistNames: ["ok"], titleCandidates: [{ artist: "x" }] }), JobStoreError);
  assert.throws(() => store.createJob("", { artistNames: ["ok"] }), JobStoreError);
  store.close();
});

test("createJob: same owner + same idempotency key returns the existing job, no duplicate names", () => {
  const store = memStore();
  const first = store.createJob(OWNER_A, { artistNames: names(5), idempotencyKey: "k1" });
  const again = store.createJob(OWNER_A, { artistNames: names(9), idempotencyKey: "k1" });
  assert.equal(again.created, false);
  assert.equal(again.job.jobId, first.job.jobId);
  assert.equal(store.getNameOutcomes(first.job.jobId, "artist").length, 5);
  // A different owner with the same key gets their own job.
  const other = store.createJob(OWNER_B, { artistNames: names(2), idempotencyKey: "k1" });
  assert.equal(other.created, true);
  assert.notEqual(other.job.jobId, first.job.jobId);
  store.close();
});

test("owner scoping: another owner can't read or cancel the job", () => {
  const store = memStore();
  const { job } = store.createJob(OWNER_A, { artistNames: names(3) });
  assert.equal(store.getJob(OWNER_B, job.jobId), null);
  assert.equal(store.requestCancel(OWNER_B, job.jobId), null);
  assert.equal(store.getJob(OWNER_A, job.jobId).status, "queued");
  store.close();
});

test("getNextBatch: 40 at a time from the cursor; last batch is the remainder", () => {
  const store = memStore();
  const jobId = runningJob(store, { artistNames: names(95) });
  const b1 = store.getNextBatch(jobId);
  assert.equal(b1.start, 0);
  assert.equal(b1.names.length, 40);
  assert.equal(b1.names[0], "Artist 0");
  store.checkpointBatch(jobId, { phase: "artist", start: 0, entries: [] });
  store.checkpointBatch(jobId, { phase: "artist", start: 40, entries: [] });
  const b3 = store.getNextBatch(jobId);
  assert.equal(b3.start, 80);
  assert.equal(b3.names.length, 15);
  store.checkpointBatch(jobId, { phase: "artist", start: 80, entries: [] });
  assert.equal(store.getNextBatch(jobId), null);
  store.close();
});

test("checkpointBatch: resolved and unrecognized counted separately; results and aliases saved lowercased", () => {
  const store = memStore();
  const jobId = runningJob(store, { artistNames: ["Diddy", "Rihanna", "Some Pack Name"] });
  const job = store.checkpointBatch(jobId, {
    phase: "artist",
    start: 0,
    resolvedNames: ["diddy", "Rihanna"],
    entries: [
      { kind: "artist", key: "Diddy", year: 1997 },
      { kind: "artist", key: "Puff Daddy", year: 1997 },
      { kind: "artist", key: "Rihanna", year: 2007 }
    ]
  });
  assert.equal(job.resolved, 2);
  assert.equal(job.unrecognized, 1);
  assert.equal(job.failedBatches, 0);
  assert.equal(job.emptyBatches, 0);
  assert.equal(job.processed, 3);
  assert.equal(job.cursor, 3);
  assert.deepEqual(store.getKnownResults(OWNER_A, "artist"), { diddy: 1997, "puff daddy": 1997, rihanna: 2007 });
  assert.deepEqual(store.getNameOutcomes(jobId, "artist").map((r) => r.outcome), ["resolved", "resolved", "unrecognized"]);
  // Results are per owner.
  assert.deepEqual(store.getKnownResults(OWNER_B, "artist"), {});
  store.close();
});

test("checkpointBatch: a failed batch counts as failed, not unrecognized, and keeps lastError", () => {
  const store = memStore();
  const jobId = runningJob(store, { artistNames: names(3) });
  const job = store.checkpointBatch(jobId, {
    phase: "artist",
    start: 0,
    failed: true,
    lastError: "RATE_LIMITED",
    entries: [{ kind: "artist", key: "ignored", year: 2000 }]
  });
  assert.equal(job.failedBatches, 1);
  assert.equal(job.unrecognized, 0);
  assert.equal(job.resolved, 0);
  assert.equal(job.emptyBatches, 0);
  assert.equal(job.lastError, "RATE_LIMITED");
  assert.equal(job.cursor, 3); // moves on, never re-sent by this job (decision 0023 point 6)
  assert.deepEqual(store.getNameOutcomes(jobId, "artist").map((r) => r.outcome), ["failed", "failed", "failed"]);
  assert.deepEqual(store.getKnownResults(OWNER_A, "artist"), {}); // a failed batch saves no results
  store.close();
});

test("checkpointBatch: a successful call with zero answers counts as an empty batch, names unrecognized", () => {
  const store = memStore();
  const jobId = runningJob(store, { artistNames: names(4) });
  const job = store.checkpointBatch(jobId, { phase: "artist", start: 0, resolvedNames: [], entries: [] });
  assert.equal(job.emptyBatches, 1);
  assert.equal(job.unrecognized, 4);
  assert.equal(job.failedBatches, 0);
  store.close();
});

test("checkpointBatch: a replayed or out-of-order batch is refused and changes nothing", () => {
  const store = memStore();
  const jobId = runningJob(store, { artistNames: names(80) });
  store.checkpointBatch(jobId, { phase: "artist", start: 0, resolvedNames: ["Artist 0"], entries: [{ kind: "artist", key: "Artist 0", year: 2001 }] });
  const before = store.getJobById(jobId);
  assert.throws(
    () => store.checkpointBatch(jobId, { phase: "artist", start: 0, resolvedNames: ["Artist 0"], entries: [] }),
    (e) => e.code === "CHECKPOINT_OUT_OF_ORDER"
  );
  assert.throws(
    () => store.checkpointBatch(jobId, { phase: "title", start: 40, entries: [] }),
    (e) => e.code === "CHECKPOINT_OUT_OF_ORDER"
  );
  const after = store.getJobById(jobId);
  assert.equal(after.resolved, before.resolved);
  assert.equal(after.cursor, before.cursor);
  assert.equal(after.processed, before.processed);
  store.close();
});

test("checkpointBatch: a bad entry rolls back the WHOLE batch (all or nothing)", () => {
  const store = memStore();
  const jobId = runningJob(store, { artistNames: ["A", "B"] });
  assert.throws(
    () => store.checkpointBatch(jobId, {
      phase: "artist",
      start: 0,
      resolvedNames: ["A", "B"],
      entries: [{ kind: "artist", key: "A", year: 1999 }, { kind: "artist", key: "B", year: 0 }]
    }),
    (e) => e.code === "VALIDATION"
  );
  const job = store.getJobById(jobId);
  assert.equal(job.cursor, 0);
  assert.equal(job.resolved, 0);
  assert.equal(job.processed, 0);
  assert.deepEqual(store.getNameOutcomes(jobId, "artist").map((r) => r.outcome), [null, null]);
  assert.deepEqual(store.getKnownResults(OWNER_A, "artist"), {}); // "A" was written then rolled back
  store.close();
});

test("checkpointBatch: refused unless the job is running", () => {
  const store = memStore();
  const { job } = store.createJob(OWNER_A, { artistNames: names(2) });
  assert.throws(() => store.checkpointBatch(job.jobId, { phase: "artist", start: 0, entries: [] }), (e) => e.code === "BAD_STATE");
  store.close();
});

test("title phase: saved candidates come back; phase switches only after the artist phase is done", () => {
  const store = memStore();
  const jobId = runningJob(store, {
    artistNames: ["SERAFIN", "Rihanna"],
    titleCandidates: [
      { artist: "SERAFIN", title: "Beyonce - Crazy In Love (SERAFIN Remix)" },
      { artist: "serafin", title: "Beyonce - Crazy In Love (SERAFIN Remix)" }, // duplicate after lowercasing
      { artist: "Rihanna", title: "So Hard" }
    ]
  });
  assert.deepEqual(store.getTitleCandidates(jobId), [
    { artistKey: "serafin", title: "Beyonce - Crazy In Love (SERAFIN Remix)" },
    { artistKey: "rihanna", title: "So Hard" }
  ]);
  assert.throws(() => store.startTitlePhase(jobId, ["x"]), (e) => e.code === "BAD_STATE");
  store.checkpointBatch(jobId, { phase: "artist", start: 0, resolvedNames: ["Rihanna"], entries: [{ kind: "artist", key: "Rihanna", year: 2007 }] });
  const job = store.startTitlePhase(jobId, ["Beyonce - Crazy In Love (SERAFIN Remix)"]);
  assert.equal(job.phase, "title");
  assert.equal(job.cursor, 0);
  assert.equal(job.total, 3);
  const batch = store.getNextBatch(jobId);
  assert.deepEqual(batch, { phase: "title", start: 0, names: ["Beyonce - Crazy In Love (SERAFIN Remix)"] });
  store.checkpointBatch(jobId, {
    phase: "title",
    start: 0,
    resolvedNames: ["Beyonce - Crazy In Love (SERAFIN Remix)"],
    entries: [{ kind: "title", key: "Beyonce - Crazy In Love (SERAFIN Remix)", year: 2003 }]
  });
  assert.deepEqual(store.getKnownResults(OWNER_A, "title"), { "beyonce - crazy in love (serafin remix)": 2003 });
  assert.deepEqual(store.getKnownResults(OWNER_A, "artist"), { rihanna: 2007 }); // title answers never go in the artist cache
  store.close();
});

test("cancel: a queued job is cancelled at once; a running job gets a flag for the runner", () => {
  const store = memStore();
  const queued = store.createJob(OWNER_A, { artistNames: names(2) }).job;
  assert.equal(store.requestCancel(OWNER_A, queued.jobId).status, "cancelled");

  const jobId = runningJob(store, { artistNames: names(2) });
  const flagged = store.requestCancel(OWNER_A, jobId);
  assert.equal(flagged.status, "running");
  assert.equal(flagged.cancelRequested, true);
  assert.equal(store.finishJob(jobId, "cancelled").status, "cancelled");
  store.close();
});

test("one active job per owner and the running count are queryable", () => {
  const store = memStore();
  assert.equal(store.getActiveJobForOwner(OWNER_A), null);
  const jobId = runningJob(store, { artistNames: names(2) });
  store.createJob(OWNER_B, { artistNames: names(2) });
  assert.equal(store.getActiveJobForOwner(OWNER_A).jobId, jobId);
  assert.equal(store.countRunningJobs(), 1);
  store.finishJob(jobId, "done");
  assert.equal(store.getActiveJobForOwner(OWNER_A), null);
  assert.equal(store.countRunningJobs(), 0);
  assert.throws(() => store.finishJob(jobId, "running"), JobStoreError);
  store.close();
});

test("restart: a reopened file database keeps progress; an interrupted job goes back to queued and continues from its cursor", () => {
  const dir = mkdtempSync(join(tmpdir(), "ccdj-jobstore-"));
  const path = join(dir, "resolver-test.db");
  try {
    let store = openJobStore({ path });
    const jobId = runningJob(store, { artistNames: names(100) });
    store.checkpointBatch(jobId, { phase: "artist", start: 0, resolvedNames: ["Artist 1"], entries: [{ kind: "artist", key: "Artist 1", year: 1990 }] });
    store.close(); // "server killed" mid-job, status still running

    store = openJobStore({ path });
    assert.deepEqual(store.resetInterruptedJobs(), [jobId]);
    const job = store.getJob(OWNER_A, jobId);
    assert.equal(job.status, "queued");
    assert.equal(job.cursor, 40);
    assert.equal(job.resolved, 1);
    assert.equal(job.unrecognized, 39);
    assert.deepEqual(store.getKnownResults(OWNER_A, "artist"), { "artist 1": 1990 });
    store.markRunning(jobId);
    assert.equal(store.getNextBatch(jobId).start, 40);
    assert.equal(store.getNextBatch(jobId).names[0], "Artist 40");
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("schema: a database newer than this build is refused, not written to", () => {
  const dir = mkdtempSync(join(tmpdir(), "ccdj-jobstore-"));
  const path = join(dir, "future.db");
  try {
    const raw = new Database(path);
    raw.pragma("user_version = " + (SCHEMA_VERSION + 1));
    raw.close();
    assert.throws(() => openJobStore({ path }), (e) => e.code === "SCHEMA_TOO_NEW");
    const check = new Database(path);
    assert.equal(check.pragma("user_version", { simple: true }), SCHEMA_VERSION + 1);
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'resolver_jobs'").get().n, 0);
    check.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("openJobStore: refuses to start without a path", () => {
  const saved = process.env.RESOLVER_DB_PATH;
  delete process.env.RESOLVER_DB_PATH;
  try {
    assert.throws(() => openJobStore(), (e) => e.code === "VALIDATION");
  } finally {
    if (saved !== undefined) process.env.RESOLVER_DB_PATH = saved;
  }
});
