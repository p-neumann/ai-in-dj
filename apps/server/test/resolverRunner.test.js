// Tests for the resolver job runner (Phase 7 step 3). Fake provider, an
// in-memory or temp-file job store, made-up library tracks. No network,
// no real data, no waiting (sleep is recorded, not slept).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openJobStore, ownerIdFromDevToken } from "../src/jobs/jobStore.js";
import { buildJobInput, createResolverJob, runResolverJob, RESOLVER_PACING_MS } from "../src/jobs/resolverRunner.js";
import { createFakeResolverProvider } from "../src/providers/fakeResolverProvider.js";

const OWNER = ownerIdFromDevToken("dev-token-runner");
const OTHER = ownerIdFromDevToken("dev-token-other");

function track(artist, title, extra = {}) {
  return { id: artist + "|" + title, artist, title, displayName: (artist ? artist + " - " : "") + title, ...extra };
}

function syntheticLibrary(nArtists, tracksPerArtist = 1) {
  const lib = [];
  for (let i = 0; i < nArtists; i++) {
    const a = "Synthetic Artist " + String(i).padStart(5, "0");
    for (let j = 0; j < tracksPerArtist; j++) lib.push(track(a, "Song " + j));
  }
  return lib;
}

function noWait() {
  const waits = [];
  return { waits, sleep: async (ms) => { waits.push(ms); } };
}

test("buildJobInput: artist field first, else parsed from the display name; known artists skipped; most-used first", () => {
  const lib = [
    track("Few Tracks Artist", "A"),
    track("Many Tracks Artist", "A"),
    track("Many Tracks Artist", "B"),
    track("Many Tracks Artist", "C"),
    { id: "x", artist: "", title: "Ignored", displayName: "Parsed Artist - Some Song" },
    { id: "y", artist: "", title: "No Artist Here", displayName: "No Artist Here" },
    track("Rihanna", "So Hard"), // in the built-in ARTIST_ERA_MAP
    track("Already Resolved", "X")
  ];
  const input = buildJobInput(lib, { knownArtist: { "already resolved": 2010 } });
  assert.deepEqual(input.artistNames, ["Many Tracks Artist", "Few Tracks Artist", "Parsed Artist"]);
  assert.equal(input.distinctArtists, 5); // "No Artist Here" has no artist
});

test("buildJobInput: title candidates are the raw titles of the artists still needing an answer", () => {
  const lib = [
    track("SERAFIN", "Crazy In Love (SERAFIN Remix)", { displayName: "SERAFIN - Beyonce - Crazy In Love (SERAFIN Remix) - Dirty" }),
    track("Rihanna", "So Hard")
  ];
  const input = buildJobInput(lib);
  assert.deepEqual(input.titleCandidates, [{ artist: "serafin", title: "crazy in love" }]);
});

test("runResolverJob: resolves every batch, saves results and aliases, counts stay separate", async () => {
  const store = openJobStore({ path: ":memory:" });
  const lib = syntheticLibrary(100);
  const fake = createFakeResolverProvider({
    knows: (n) => !n.endsWith("7"), // every name ending in 7 is "unknown"
    yearFor: () => 1999,
    aliasesFor: (n) => (n === "Synthetic Artist 00000" ? ["SA Zero"] : [])
  });
  const { job } = createResolverJob(store, OWNER, lib);
  const { waits, sleep } = noWait();
  const done = await runResolverJob(store, job.jobId, { provider: fake, sleep });

  assert.equal(done.status, "done");
  assert.equal(done.artistTotal, 100);
  assert.equal(done.resolved, 91); // 90 artists + the 1 distinct title ("song 0") of the 10 unknown artists
  assert.equal(done.unrecognized, 10);
  assert.equal(done.failedBatches, 0);
  const known = store.getKnownResults(OWNER, "artist");
  assert.equal(known["synthetic artist 00000"], 1999);
  assert.equal(known["sa zero"], 1999);
  assert.equal(known["synthetic artist 00007"], undefined);
  // 3 artist batches (40+40+20) + 1 title batch for the 10 unknown artists' titles.
  assert.equal(done.titleTotal, 1); // all 10 share the raw title "song 0" -> one distinct title
  assert.equal(fake.calls, 4);
  assert.ok(waits.every((ms) => ms === RESOLVER_PACING_MS));
  assert.equal(waits.length, 4); // 1500 ms after every batch, as in the prototype
  // Results are this owner's only.
  assert.deepEqual(store.getKnownResults(OTHER, "artist"), {});
  store.close();
});

test("runResolverJob: title phase saves to the title cache only, never the artist cache", async () => {
  const store = openJobStore({ path: ":memory:" });
  const lib = [
    track("Producer Tag One", "Real Song A", { displayName: "Producer Tag One - Real Song A (Remix)" }),
    track("Producer Tag Two", "Real Song B", { displayName: "Producer Tag Two - Real Song B" })
  ];
  const fake = createFakeResolverProvider({ knows: (n) => n.startsWith("real song"), yearFor: () => 2005 });
  const { job } = createResolverJob(store, OWNER, lib);
  const done = await runResolverJob(store, job.jobId, { provider: fake, sleep: noWait().sleep });
  assert.equal(done.status, "done");
  assert.equal(done.unrecognized, 2); // both artist names unknown
  assert.equal(done.resolved, 2); // both titles found
  assert.deepEqual(store.getKnownResults(OWNER, "artist"), {});
  assert.deepEqual(store.getKnownResults(OWNER, "title"), { "real song a": 2005, "real song b": 2005 });
  store.close();
});

test("runResolverJob: a batch that fails after retries is counted failed, and the job continues", async () => {
  const store = openJobStore({ path: ":memory:" });
  const lib = syntheticLibrary(120);
  // Calls 1-3 are the 3 attempts at batch 1 -> batch 1 fails. Then all OK.
  const fake = createFakeResolverProvider({ knows: () => true, fault: (n) => (n <= 3 ? { code: "RATE_LIMITED" } : null) });
  const { job } = createResolverJob(store, OWNER, lib);
  const { waits, sleep } = noWait();
  const done = await runResolverJob(store, job.jobId, { provider: fake, sleep, providerOptions: { random: () => 0 } });
  assert.equal(done.status, "done");
  assert.equal(done.failedBatches, 1);
  assert.equal(done.resolved, 81); // 80 artists + 1 title: the failed batch's artists are "not resolved", so their titles get the title pass (as in the prototype)
  assert.equal(done.unrecognized, 0); // failed names are NOT unrecognized
  assert.equal(done.lastError, "RATE_LIMITED");
  // Retry waits (2s, 4s) happened before the pacing wait of batch 1.
  assert.deepEqual(waits.slice(0, 3), [2000, 4000, RESOLVER_PACING_MS]);
  const outcomes = store.getNameOutcomes(job.jobId, "artist").map((r) => r.outcome);
  assert.deepEqual(outcomes.slice(0, 40), Array(40).fill("failed"));
  store.close();
});

test("runResolverJob: rate-limited batches recover with retries instead of being thrown away (the prototype's stall)", async () => {
  const store = openJobStore({ path: ":memory:" });
  const lib = syntheticLibrary(200);
  // Every batch's first attempt is rate limited (odd call numbers), the retry succeeds.
  const fake = createFakeResolverProvider({ knows: () => true, fault: (n) => (n % 2 === 1 ? { code: "RATE_LIMITED" } : null) });
  const { job } = createResolverJob(store, OWNER, lib);
  const done = await runResolverJob(store, job.jobId, { provider: fake, sleep: noWait().sleep });
  assert.equal(done.resolved, 200);
  assert.equal(done.failedBatches, 0);
  assert.equal(fake.calls, 10); // 5 batches x 2 attempts
  store.close();
});

test("runResolverJob: an empty reply is an empty batch, not a failed one", async () => {
  const store = openJobStore({ path: ":memory:" });
  const fake = createFakeResolverProvider({ knows: () => false });
  const { job } = createResolverJob(store, OWNER, syntheticLibrary(10));
  const done = await runResolverJob(store, job.jobId, { provider: fake, sleep: noWait().sleep });
  assert.equal(done.failedBatches, 0);
  assert.equal(done.emptyBatches, 2); // the artist batch and the title batch
  assert.equal(done.unrecognized, 11); // 10 artists + 1 distinct title
  store.close();
});

test("runResolverJob: cancel stops before the next batch and keeps what was saved", async () => {
  const store = openJobStore({ path: ":memory:" });
  const fake = createFakeResolverProvider({ knows: () => true });
  const { job } = createResolverJob(store, OWNER, syntheticLibrary(200));
  let batches = 0;
  const done = await runResolverJob(store, job.jobId, {
    provider: fake,
    sleep: noWait().sleep,
    onProgress: (j, info) => {
      if (info.event === "batchSaved" && ++batches === 2) store.requestCancel(OWNER, job.jobId);
    }
  });
  assert.equal(done.status, "cancelled");
  assert.equal(done.processed, 80);
  assert.equal(done.resolved, 80);
  assert.equal(fake.calls, 2);
  store.close();
});

test("runResolverJob: a job left 'running' by a crash is requeued and finishes without re-sending saved batches", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ccdj-runner-"));
  const path = join(dir, "resolver-test.db");
  try {
    let store = openJobStore({ path });
    const { job } = createResolverJob(store, OWNER, syntheticLibrary(200));
    // Simulate a process that saved 2 batches and then died (no clean exit).
    store.markRunning(job.jobId);
    const firstNames = [];
    for (let i = 0; i < 2; i++) {
      const b = store.getNextBatch(job.jobId);
      firstNames.push(...b.names);
      store.checkpointBatch(job.jobId, {
        phase: "artist", start: b.start, resolvedNames: b.names,
        entries: b.names.map((n) => ({ kind: "artist", key: n, year: 1990 }))
      });
    }
    store.close();

    store = openJobStore({ path });
    assert.deepEqual(store.resetInterruptedJobs(), [job.jobId]);
    const sent = [];
    const fake = createFakeResolverProvider({ knows: (n) => { sent.push(n); return true; } });
    const done = await runResolverJob(store, job.jobId, { provider: fake, sleep: noWait().sleep });
    assert.equal(done.status, "done");
    assert.equal(done.resolved, 200);
    assert.equal(done.processed, 200);
    assert.equal(fake.calls, 3); // only the 3 unsaved batches
    assert.ok(firstNames.every((n) => !sent.includes(n)), "saved names were not sent again");
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a later job re-sends only names that are still unresolved (decision 0023 point 6)", async () => {
  const store = openJobStore({ path: ":memory:" });
  const lib = syntheticLibrary(50);
  const first = createFakeResolverProvider({ knows: (n) => !n.endsWith("3") }); // 5 unknown
  const j1 = createResolverJob(store, OWNER, lib).job;
  await runResolverJob(store, j1.jobId, { provider: first, sleep: noWait().sleep });

  const j2 = createResolverJob(store, OWNER, lib).job;
  assert.equal(j2.artistTotal, 5);
  // Another owner starts from scratch.
  assert.equal(createResolverJob(store, OTHER, lib).job.artistTotal, 50);
  store.close();
});

test("nothing to resolve: the job finishes done with no AI calls", async () => {
  const store = openJobStore({ path: ":memory:" });
  const fake = createFakeResolverProvider();
  const { job } = createResolverJob(store, OWNER, [track("Rihanna", "So Hard"), track("Drake", "Hotline Bling")]);
  assert.equal(job.artistTotal, 0);
  const done = await runResolverJob(store, job.jobId, { provider: fake, sleep: noWait().sleep });
  assert.equal(done.status, "done");
  assert.equal(fake.calls, 0);
  store.close();
});

test("synthetic 5,000 artists: completes with correct counts under injected 429s and 529s", async () => {
  const store = openJobStore({ path: ":memory:" });
  const lib = syntheticLibrary(5000);
  // Call pattern: every 5th call 429, every 7th call 529; batch 10's
  // three attempts all fail so exactly one batch is lost.
  let batchAttempts = 0;
  const fake = createFakeResolverProvider({
    knows: (n) => !n.endsWith("9"), // 500 unknown
    fault: (n, names) => {
      if (names[0] === "Synthetic Artist 00360") { batchAttempts++; return { code: "PROVIDER_OVERLOADED" }; }
      if (n % 7 === 0) return { code: "PROVIDER_OVERLOADED" };
      if (n % 5 === 0) return { code: "RATE_LIMITED" };
      return null;
    }
  });
  const { job } = createResolverJob(store, OWNER, lib);
  const done = await runResolverJob(store, job.jobId, { provider: fake, sleep: noWait().sleep, providerOptions: { random: () => 0 } });
  assert.equal(done.status, "done");
  assert.equal(done.artistTotal, 5000);
  assert.equal(batchAttempts, 3);
  assert.equal(done.failedBatches, 1);
  // The failed batch (names 360-399) holds 4 names ending in 9 and 36 others.
  // artists: 4,500 known minus the 36 known ones lost in the failed batch,
  // plus 1 title ("song 0", shared by every unanswered artist) found in the title pass.
  assert.equal(done.resolved, 4500 - 36 + 1);
  assert.equal(done.unrecognized, 500 - 4); // the failed batch's 4 unknown names are failed, not unrecognized
  assert.equal(done.titleTotal, 1);
  assert.equal(done.processed, 5000 + 1);
  store.close();
});

test("runResolverJob: an unexpected store error marks the job failed instead of leaving it 'running'", async () => {
  const store = openJobStore({ path: ":memory:" });
  const { job } = createResolverJob(store, OWNER, syntheticLibrary(10));
  const broken = {
    ...store,
    checkpointBatch() {
      const e = new Error("disk full");
      e.code = "SQLITE_FULL";
      throw e;
    }
  };
  const done = await runResolverJob(broken, job.jobId, { provider: createFakeResolverProvider(), sleep: noWait().sleep });
  assert.equal(done.status, "failed");
  assert.equal(done.lastError, "SQLITE_FULL");
  store.close();
});
