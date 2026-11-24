// Tests for the resolver scheduler (Phase 7 step 4): one active job per
// owner, global limit, oldest first, resume after restart, clean stop.
// Fake provider, temp/in-memory job store, made-up names. No network,
// no real data, no real waiting.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openJobStore, ownerIdFromDevToken, JobStoreError } from "../src/jobs/jobStore.js";
import { createResolverJob, runResolverJob } from "../src/jobs/resolverRunner.js";
import { createResolverScheduler, maxConcurrentFromEnv, DEFAULT_MAX_CONCURRENT } from "../src/jobs/resolverScheduler.js";
import { createFakeResolverProvider } from "../src/providers/fakeResolverProvider.js";

const owner = (n) => ownerIdFromDevToken("dev-token-sched-" + n);

function names(n, prefix = "Sched Artist ") {
  return Array.from({ length: n }, (_, i) => prefix + String(i).padStart(4, "0"));
}

function memStore() {
  let t = 1000;
  return openJobStore({ path: ":memory:", now: () => t++ });
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

// Let queued promise callbacks run.
const tick = () => new Promise((r) => setImmediate(r));

// A stand-in runner that marks the job running and then waits until the
// test releases it - lets a test hold jobs "in flight".
function heldRunner() {
  const gates = new Map();
  const started = [];
  async function runJob(store, jobId) {
    store.markRunning(jobId);
    started.push(jobId);
    const g = deferred();
    gates.set(jobId, g);
    await g.promise;
    return store.finishJob(jobId, "done");
  }
  return { runJob, started, release: (jobId) => gates.get(jobId).resolve() };
}

test("createJob: a second active job for the same owner is refused with the active job's ID", () => {
  const store = memStore();
  const first = store.createJob(owner(1), { artistNames: names(3) }).job;
  assert.throws(
    () => store.createJob(owner(1), { artistNames: names(2) }),
    (e) => e instanceof JobStoreError && e.code === "JOB_ALREADY_ACTIVE" && e.activeJobId === first.jobId
  );
  // Other owners are not affected.
  assert.equal(store.createJob(owner(2), { artistNames: names(2) }).created, true);
  // Once the first job ends, the owner may start another.
  store.markRunning(first.jobId);
  store.finishJob(first.jobId, "done");
  assert.equal(store.createJob(owner(1), { artistNames: names(2) }).created, true);
  store.close();
});

test("createJob: a retried request with the same idempotency key gets its job back, not JOB_ALREADY_ACTIVE", () => {
  const store = memStore();
  const first = store.createJob(owner(1), { artistNames: names(3), idempotencyKey: "k1" });
  const again = store.createJob(owner(1), { artistNames: names(3), idempotencyKey: "k1" });
  assert.equal(again.created, false);
  assert.equal(again.job.jobId, first.job.jobId);
  // A different key while the first is still active is a new request -> refused.
  assert.throws(() => store.createJob(owner(1), { artistNames: names(3), idempotencyKey: "k2" }), (e) => e.code === "JOB_ALREADY_ACTIVE");
  store.close();
});

test("maxConcurrentFromEnv: default 2; reads RESOLVER_MAX_CONCURRENT; rejects bad values", () => {
  assert.equal(DEFAULT_MAX_CONCURRENT, 2);
  assert.equal(maxConcurrentFromEnv({}), 2);
  assert.equal(maxConcurrentFromEnv({ RESOLVER_MAX_CONCURRENT: "" }), 2);
  assert.equal(maxConcurrentFromEnv({ RESOLVER_MAX_CONCURRENT: "5" }), 5);
  for (const bad of ["0", "-1", "1.5", "two"]) {
    assert.throws(() => maxConcurrentFromEnv({ RESOLVER_MAX_CONCURRENT: bad }), /positive whole number/);
  }
});

test("scheduler: with a limit of 2, the third owner's job waits and starts when a slot opens (oldest first)", async () => {
  const store = memStore();
  const held = heldRunner();
  const sched = createResolverScheduler(store, { provider: {}, maxConcurrent: 2, runJob: held.runJob });
  sched.start();

  const a = store.createJob(owner(1), { artistNames: names(2) }).job.jobId;
  const b = store.createJob(owner(2), { artistNames: names(2) }).job.jobId;
  const c = store.createJob(owner(3), { artistNames: names(2) }).job.jobId;
  sched.notify();
  await tick();

  assert.deepEqual(held.started, [a, b]);
  assert.equal(store.countRunningJobs(), 2);
  assert.equal(store.getJobById(c).status, "queued");

  // Extra notify() calls must not start more than the limit or start a job twice.
  sched.notify();
  sched.notify();
  await tick();
  assert.deepEqual(held.started, [a, b]);

  held.release(a);
  await tick();
  await tick();
  assert.equal(store.getJobById(a).status, "done");
  assert.deepEqual(held.started, [a, b, c]);
  assert.equal(store.countRunningJobs(), 2);

  held.release(b);
  held.release(c);
  await sched.stop();
  assert.equal(store.getJobById(b).status, "done");
  assert.equal(store.getJobById(c).status, "done");
  store.close();
});

test("scheduler: runs real jobs to the end with the fake provider", async () => {
  const store = memStore();
  const provider = createFakeResolverProvider();
  const sched = createResolverScheduler(store, {
    provider,
    maxConcurrent: 2,
    runOptions: { pacingMs: 0, sleep: async () => {} }
  });
  sched.start();
  const lib = names(90).map((a) => ({ id: a, artist: a, title: "Song", displayName: a + " - Song" }));
  const { job } = createResolverJob(store, owner(1), lib);
  sched.notify();
  while (sched.runningJobIds().length) await tick();
  const final = store.getJobById(job.jobId);
  assert.equal(final.status, "done");
  assert.equal(final.artistTotal, 90);
  await sched.stop();
  store.close();
});

test("scheduler: start() after a crash puts the interrupted job back and resumes from its cursor", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ccdj-sched-"));
  const path = join(dir, "jobs.db");
  try {
    // "Before the crash": run 1 batch, then leave the job marked running.
    let store = openJobStore({ path });
    const { job } = store.createJob(owner(1), { artistNames: names(100), batchSize: 40 });
    store.markRunning(job.jobId);
    const first = store.getNextBatch(job.jobId);
    store.checkpointBatch(job.jobId, { phase: "artist", start: first.start, failed: false, resolvedNames: [], entries: [] });
    store.close();

    // "After the restart".
    store = openJobStore({ path });
    assert.equal(store.getJobById(job.jobId).status, "running");
    const sent = [];
    const provider = createFakeResolverProvider({ fault: (call, batchNames) => { sent.push(batchNames); return null; } });
    const sched = createResolverScheduler(store, {
      provider,
      maxConcurrent: 2,
      runOptions: { pacingMs: 0, sleep: async () => {} }
    });
    const resumed = sched.start();
    assert.deepEqual(resumed, [job.jobId]);
    // Wait for the run to finish on its own (no stop() - that would pause it).
    while (sched.runningJobIds().length) await tick();
    const final = store.getJobById(job.jobId);
    assert.equal(final.status, "done");
    // Only the 60 names after the saved cursor were sent (40 + 20), never
    // the first 40 again. (No title candidates were given, so no title calls.)
    const all = names(100);
    assert.deepEqual(sent, [all.slice(40, 80), all.slice(80, 100)]);
    await sched.stop();
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scheduler: stop() pauses a running job before its next batch and puts it back in the queue (not cancelled)", async () => {
  const store = memStore();
  const provider = createFakeResolverProvider();
  const firstBatchDone = deferred();
  let batches = 0;
  const sched = createResolverScheduler(store, {
    provider,
    maxConcurrent: 1,
    runOptions: {
      pacingMs: 0,
      sleep: async () => {},
      onProgress: (job, info) => {
        if (info.event === "batchSaved") {
          batches += 1;
          if (batches === 1) firstBatchDone.resolve();
        }
      }
    }
  });
  sched.start();
  const { job } = store.createJob(owner(1), { artistNames: names(200), batchSize: 40 });
  sched.notify();
  await firstBatchDone.promise;
  await sched.stop();

  const paused = store.getJobById(job.jobId);
  assert.equal(paused.status, "queued");
  assert.equal(paused.cancelRequested, false);
  assert.ok(batches >= 1 && batches < 5, "stopped before the end, after " + batches + " batches");

  // No new jobs start while stopped.
  sched.notify();
  await tick();
  assert.equal(store.getJobById(job.jobId).status, "queued");

  // A fresh start resumes it and it finishes.
  sched.start();
  while (sched.runningJobIds().length) await tick();
  assert.equal(store.getJobById(job.jobId).status, "done");
  store.close();
});

test("scheduler: a job cancelled while queued is never started", async () => {
  const store = memStore();
  const held = heldRunner();
  const sched = createResolverScheduler(store, { provider: {}, maxConcurrent: 1, runJob: held.runJob });
  sched.start();
  const a = store.createJob(owner(1), { artistNames: names(2) }).job.jobId;
  const b = store.createJob(owner(2), { artistNames: names(2) }).job.jobId;
  sched.notify();
  await tick();
  assert.equal(store.requestCancel(owner(2), b).status, "cancelled");
  held.release(a);
  await tick();
  await tick();
  assert.deepEqual(held.started, [a]);
  await sched.stop();
  store.close();
});

test("scheduler: a run that throws is reported to onError and frees its slot", async () => {
  const store = memStore();
  const errors = [];
  let calls = 0;
  const sched = createResolverScheduler(store, {
    provider: {},
    maxConcurrent: 1,
    onError: (err, jobId) => errors.push([err.message, jobId]),
    runJob: async (s, jobId) => {
      calls += 1;
      s.markRunning(jobId);
      if (calls === 1) {
        s.finishJob(jobId, "failed", { lastError: "INTERNAL" });
        throw new Error("boom");
      }
      return s.finishJob(jobId, "done");
    }
  });
  sched.start();
  const a = store.createJob(owner(1), { artistNames: names(2) }).job.jobId;
  const b = store.createJob(owner(2), { artistNames: names(2) }).job.jobId;
  sched.notify();
  while (store.getJobById(b).status !== "done") await tick();
  assert.deepEqual(errors, [["boom", a]]);
  await sched.stop();
  store.close();
});

test("runResolverJob: shouldStop requeues instead of cancelling", async () => {
  const store = memStore();
  const { job } = store.createJob(owner(1), { artistNames: names(5) });
  const final = await runResolverJob(store, job.jobId, {
    provider: createFakeResolverProvider(),
    sleep: async () => {},
    shouldStop: () => true
  });
  assert.equal(final.status, "queued");
  assert.equal(store.getJobById(job.jobId).cursor, 0);
  store.close();
});
