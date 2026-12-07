// Tests for the resolver job routes (Phase 7 step 5). Fastify .inject()
// (no port), in-memory job store, fake resolver provider, made-up names.
// No network, no real data, no real waiting.

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.js";
import { openJobStore } from "../src/jobs/jobStore.js";
import { createResolverScheduler } from "../src/jobs/resolverScheduler.js";
import { createFakeResolverProvider } from "../src/providers/fakeResolverProvider.js";
import { _resetLibraryStoreForTests } from "../src/library/libraryStore.js";
import { DEV_TOKEN } from "./helpers.js";

const OTHER_TOKEN = "test-token-other-user-do-not-use";
const JOBS = "/v1/library/resolver-jobs";

beforeEach(() => _resetLibraryStoreForTests());

const tick = () => new Promise((r) => setImmediate(r));

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function makeTracks(n) {
  return Array.from({ length: n }, (_, i) => {
    const artist = "Route Artist " + String(i).padStart(4, "0");
    return { id: "t_" + i, artist, title: "Song " + i, displayName: artist + " - Song " + i };
  });
}

// schedulerOptions go to createResolverScheduler (runJob, runOptions, ...).
function setup(schedulerOptions = {}) {
  let t = 1000;
  const store = openJobStore({ path: ":memory:", now: () => t++ });
  const scheduler = createResolverScheduler(store, {
    provider: createFakeResolverProvider(),
    maxConcurrent: 2,
    runOptions: { pacingMs: 0, sleep: async () => {} },
    ...schedulerOptions
  });
  scheduler.start();
  const app = buildApp({ devTokens: [DEV_TOKEN, OTHER_TOKEN], resolverJobs: { store, scheduler } });
  return {
    app,
    store,
    scheduler,
    async close() {
      await scheduler.stop();
      await app.close();
      store.close();
    }
  };
}

function auth(token = DEV_TOKEN) {
  return { authorization: "Bearer " + token };
}

async function sync(app, tracks) {
  const res = await app.inject({ method: "POST", url: "/v1/library/sync", headers: auth(), payload: { tracks } });
  assert.equal(res.statusCode, 200);
  return res.json().data.libraryRevision;
}

function startJob(app, { revision, key = "key-1", token = DEV_TOKEN, payload } = {}) {
  const headers = auth(token);
  if (key !== null) headers["idempotency-key"] = key;
  return app.inject({ method: "POST", url: JOBS, headers, payload: payload || { libraryRevision: revision } });
}

function getJob(app, jobId, token = DEV_TOKEN) {
  return app.inject({ method: "GET", url: JOBS + "/" + jobId, headers: auth(token) });
}

function cancelJob(app, jobId, token = DEV_TOKEN) {
  return app.inject({ method: "POST", url: JOBS + "/" + jobId + "/cancel", headers: auth(token) });
}

async function waitForStatus(app, jobId, statuses) {
  for (let i = 0; i < 10000; i++) {
    const job = (await getJob(app, jobId)).json().data;
    if (statuses.includes(job.status)) return job;
    await tick();
  }
  throw new Error("job never reached " + statuses.join("/"));
}

// Holds every run "in flight" until released, so a job stays active.
function heldRunner() {
  const gates = new Map();
  return {
    async runJob(store, jobId) {
      store.markRunning(jobId);
      const g = deferred();
      gates.set(jobId, g);
      await g.promise;
      return store.finishJob(jobId, "done");
    },
    releaseAll: () => gates.forEach((g) => g.resolve())
  };
}

test("resolver routes: no token or a wrong token -> 401 on all three", async () => {
  const s = setup();
  try {
    for (const req of [
      { method: "POST", url: JOBS, payload: { libraryRevision: 1 } },
      { method: "GET", url: JOBS + "/j_x" },
      { method: "POST", url: JOBS + "/j_x/cancel" }
    ]) {
      assert.equal((await s.app.inject(req)).statusCode, 401);
      assert.equal((await s.app.inject({ ...req, headers: auth("wrong-token") })).statusCode, 401);
    }
  } finally {
    await s.close();
  }
});

test("resolver routes: start a job, poll it to done; responses carry counts but no names or owner", async () => {
  const s = setup();
  try {
    const revision = await sync(s.app, makeTracks(90));
    const res = await startJob(s.app, { revision });
    assert.equal(res.statusCode, 200);
    const started = res.json().data;
    assert.equal(started.created, true);
    assert.equal(started.status, "queued");
    assert.equal(started.artistTotal, 90);

    const done = await waitForStatus(s.app, started.jobId, ["done", "failed", "cancelled"]);
    assert.equal(done.status, "done");
    assert.equal(done.failedBatches, 0);
    assert.equal(done.processed, done.total);
    assert.ok(done.resolved > 0);

    const body = (await getJob(s.app, started.jobId)).body;
    assert.ok(!body.includes("Route Artist"), "no names in the response");
    assert.ok(!body.includes("ownerId") && !body.includes(DEV_TOKEN), "no owner or token in the response");
  } finally {
    await s.close();
  }
});

test("resolver routes: Idempotency-Key is required and bounded", async () => {
  const s = setup();
  try {
    const revision = await sync(s.app, makeTracks(3));
    const missing = await startJob(s.app, { revision, key: null });
    assert.equal(missing.statusCode, 400);
    assert.equal(missing.json().error.code, "VALIDATION");
    assert.equal((await startJob(s.app, { revision, key: "   " })).statusCode, 400);
    assert.equal((await startJob(s.app, { revision, key: "k".repeat(201) })).statusCode, 400);
  } finally {
    await s.close();
  }
});

test("resolver routes: same Idempotency-Key returns the same job, even after a re-sync", async () => {
  const held = heldRunner();
  const s = setup({ runJob: held.runJob });
  try {
    const revision = await sync(s.app, makeTracks(5));
    const first = (await startJob(s.app, { revision, key: "retry-me" })).json().data;
    const again = await startJob(s.app, { revision, key: "retry-me" });
    assert.equal(again.statusCode, 200);
    assert.equal(again.json().data.jobId, first.jobId);
    assert.equal(again.json().data.created, false);

    const newRevision = await sync(s.app, makeTracks(7));
    const afterSync = await startJob(s.app, { revision: newRevision, key: "retry-me" });
    assert.equal(afterSync.json().data.jobId, first.jobId);
    assert.equal(afterSync.json().data.artistTotal, 5);
  } finally {
    held.releaseAll();
    await s.close();
  }
});

test("resolver routes: a second job while one is active -> 409 JOB_ALREADY_ACTIVE with its ID; other users unaffected", async () => {
  const held = heldRunner();
  const s = setup({ runJob: held.runJob });
  try {
    const revision = await sync(s.app, makeTracks(5));
    const first = (await startJob(s.app, { revision, key: "a" })).json().data;
    const second = await startJob(s.app, { revision, key: "b" });
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().error.code, "JOB_ALREADY_ACTIVE");
    assert.equal(second.json().error.activeJobId, first.jobId);

    const other = await startJob(s.app, { revision, key: "a", token: OTHER_TOKEN });
    assert.equal(other.statusCode, 200);
    assert.notEqual(other.json().data.jobId, first.jobId);
  } finally {
    held.releaseAll();
    await s.close();
  }
});

test("resolver routes: bad or stale libraryRevision", async () => {
  const s = setup();
  try {
    // Never synced.
    const never = await startJob(s.app, { revision: 1, key: "n" });
    assert.equal(never.statusCode, 409);
    assert.equal(never.json().error.code, "LIBRARY_OUT_OF_SYNC");

    const old = await sync(s.app, makeTracks(3));
    await sync(s.app, makeTracks(4));
    const stale = await startJob(s.app, { revision: old, key: "s" });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().error.code, "LIBRARY_OUT_OF_SYNC");

    for (const payload of [{}, { libraryRevision: "2" }, { libraryRevision: 0 }, { libraryRevision: 1.5 }]) {
      const res = await startJob(s.app, { key: "v" + JSON.stringify(payload), payload });
      assert.equal(res.statusCode, 400, JSON.stringify(payload));
      assert.equal(res.json().error.code, "VALIDATION");
    }
  } finally {
    await s.close();
  }
});

test("resolver routes: another user's job (or an unknown ID) is 404 for GET and cancel, and is left alone", async () => {
  const held = heldRunner();
  const s = setup({ runJob: held.runJob });
  try {
    const revision = await sync(s.app, makeTracks(5));
    const mine = (await startJob(s.app, { revision })).json().data;

    for (const res of [
      await getJob(s.app, mine.jobId, OTHER_TOKEN),
      await cancelJob(s.app, mine.jobId, OTHER_TOKEN),
      await getJob(s.app, "j_does-not-exist"),
      await cancelJob(s.app, "j_does-not-exist")
    ]) {
      assert.equal(res.statusCode, 404);
      assert.equal(res.json().error.code, "NOT_FOUND");
    }
    assert.equal(s.store.getJobById(mine.jobId).cancelRequested, false);
  } finally {
    held.releaseAll();
    await s.close();
  }
});

test("resolver routes: cancel a running job -> it stops after the current batch", async () => {
  const firstPause = deferred();
  const release = deferred();
  let pauses = 0;
  const s = setup({
    runOptions: {
      pacingMs: 0,
      // The wait between batches: hold the job here after its first batch.
      sleep: async () => {
        pauses += 1;
        if (pauses === 1) {
          firstPause.resolve();
          await release.promise;
        }
      }
    }
  });
  try {
    const revision = await sync(s.app, makeTracks(200));
    const job = (await startJob(s.app, { revision })).json().data;
    await firstPause.promise;

    const res = await cancelJob(s.app, job.jobId);
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().data.status, "running");
    assert.equal(res.json().data.cancelRequested, true);

    release.resolve();
    const final = await waitForStatus(s.app, job.jobId, ["done", "failed", "cancelled"]);
    assert.equal(final.status, "cancelled");
    assert.equal(final.processed, 40); // one batch of 40, then stopped
  } finally {
    release.resolve();
    await s.close();
  }
});

test("resolver routes: cancel a queued job -> cancelled at once; cancelling again changes nothing", async () => {
  const s = setup();
  try {
    await s.scheduler.stop(); // nothing starts, so the job stays queued
    const revision = await sync(s.app, makeTracks(5));
    const job = (await startJob(s.app, { revision })).json().data;
    assert.equal(job.status, "queued");

    const first = await cancelJob(s.app, job.jobId);
    assert.equal(first.json().data.status, "cancelled");
    const again = await cancelJob(s.app, job.jobId);
    assert.equal(again.statusCode, 200);
    assert.equal(again.json().data.status, "cancelled");
    assert.equal(again.json().data.cancelRequested, false);
  } finally {
    await s.close();
  }
});
