// Resolver job store (decision 0023, CLAUDE.md 6.6) - the ONLY file that
// contains SQL for resolver jobs. The runner and routes call these
// functions and never touch the database directly, so Phase 6 can swap
// SQLite for Postgres behind the same functions.
//
// What it stores:
//   resolver_jobs                  one row per job: owner, status, phase,
//                                  cursor, and the four separate counts
//   resolver_job_names             the names a job must get through, in
//                                  order, each with its outcome
//   resolver_job_title_candidates  raw titles per artist, saved at job
//                                  creation for the title phase (the
//                                  in-memory library is gone after a
//                                  restart - decision 0023 point 2)
//   resolver_results               the answers: artist/title key -> year,
//                                  per owner
//
// What it does NOT do: call the AI, decide batches' contents beyond
// "next N names from the cursor", sleep, retry, or apply any musical
// rule. Those belong to the runner.
//
// Safety properties the runner relies on:
//   - checkpointBatch() saves a batch's outcomes, its results, the counts
//     and the cursor in ONE transaction: all or nothing.
//   - checkpointBatch() only accepts the batch that starts exactly at the
//     saved cursor, so a replayed/duplicate checkpoint can't double-count.
//   - every owner-facing read/cancel is scoped by ownerId.

import Database from "better-sqlite3";
import { createHash, randomUUID } from "node:crypto";

const SCHEMA_VERSION = 1;
const DEFAULT_BATCH_SIZE = 40; // prototype's BATCH_SIZE / TITLE_BATCH_SIZE

const ACTIVE_STATUSES = ["queued", "running"];
const FINAL_STATUSES = ["done", "cancelled", "failed"];

export class JobStoreError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// "Per user" = per dev token until Phase 6 (decision 0023 point 7). Only a
// SHA-256 hash is ever stored, never the token itself.
export function ownerIdFromDevToken(token) {
  if (typeof token !== "string" || !token) throw new JobStoreError("VALIDATION", "token required");
  return "dev_" + createHash("sha256").update(token, "utf8").digest("hex");
}

function normKey(s) {
  return String(s).toLowerCase().trim();
}

function assertNameList(list, label) {
  if (!Array.isArray(list)) throw new JobStoreError("VALIDATION", label + " must be an array");
  list.forEach((n) => {
    if (typeof n !== "string" || !n.trim()) throw new JobStoreError("VALIDATION", label + " must contain non-empty strings");
  });
}

function migrate(db) {
  const current = db.pragma("user_version", { simple: true });
  if (current > SCHEMA_VERSION) {
    // CLAUDE.md 6.2: never write to a database newer than this build understands.
    throw new JobStoreError(
      "SCHEMA_TOO_NEW",
      "resolver job database schema " + current + " is newer than this build supports (" + SCHEMA_VERSION + ")"
    );
  }
  if (current === SCHEMA_VERSION) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS resolver_jobs (
      job_id           TEXT PRIMARY KEY,
      owner_id         TEXT NOT NULL,
      idempotency_key  TEXT,
      status           TEXT NOT NULL,
      phase            TEXT NOT NULL,
      cursor           INTEGER NOT NULL DEFAULT 0,
      batch_size       INTEGER NOT NULL,
      artist_total     INTEGER NOT NULL,
      title_total      INTEGER NOT NULL DEFAULT 0,
      processed        INTEGER NOT NULL DEFAULT 0,
      resolved         INTEGER NOT NULL DEFAULT 0,
      unrecognized     INTEGER NOT NULL DEFAULT 0,
      failed_batches   INTEGER NOT NULL DEFAULT 0,
      empty_batches    INTEGER NOT NULL DEFAULT 0,
      last_error       TEXT,
      cancel_requested INTEGER NOT NULL DEFAULT 0,
      created_at       INTEGER NOT NULL,
      updated_at       INTEGER NOT NULL,
      UNIQUE (owner_id, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS resolver_jobs_owner_status ON resolver_jobs (owner_id, status);

    CREATE TABLE IF NOT EXISTS resolver_job_names (
      job_id   TEXT NOT NULL REFERENCES resolver_jobs (job_id) ON DELETE CASCADE,
      phase    TEXT NOT NULL,
      position INTEGER NOT NULL,
      name     TEXT NOT NULL,
      outcome  TEXT,
      PRIMARY KEY (job_id, phase, position)
    );

    CREATE TABLE IF NOT EXISTS resolver_job_title_candidates (
      job_id     TEXT NOT NULL REFERENCES resolver_jobs (job_id) ON DELETE CASCADE,
      artist_key TEXT NOT NULL,
      title      TEXT NOT NULL,
      PRIMARY KEY (job_id, artist_key, title)
    );

    CREATE TABLE IF NOT EXISTS resolver_results (
      owner_id   TEXT NOT NULL,
      kind       TEXT NOT NULL,
      key        TEXT NOT NULL,
      year       INTEGER NOT NULL,
      job_id     TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (owner_id, kind, key)
    );
  `);
  db.pragma("user_version = " + SCHEMA_VERSION);
}

function rowToJob(row) {
  if (!row) return null;
  return {
    jobId: row.job_id,
    ownerId: row.owner_id,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    phase: row.phase,
    cursor: row.cursor,
    batchSize: row.batch_size,
    artistTotal: row.artist_total,
    titleTotal: row.title_total,
    total: row.artist_total + row.title_total,
    processed: row.processed,
    resolved: row.resolved,
    unrecognized: row.unrecognized,
    failedBatches: row.failed_batches,
    emptyBatches: row.empty_batches,
    lastError: row.last_error,
    cancelRequested: row.cancel_requested === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

// path: a file path, or ":memory:" for tests. Defaults to RESOLVER_DB_PATH.
// now: injectable clock for tests.
export function openJobStore({ path = process.env.RESOLVER_DB_PATH, now = Date.now } = {}) {
  if (!path) throw new JobStoreError("VALIDATION", "job store path required (set RESOLVER_DB_PATH)");
  const db = new Database(path);
  if (path !== ":memory:") db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  try {
    migrate(db);
  } catch (err) {
    db.close();
    throw err;
  }

  const q = {
    insertJob: db.prepare(`INSERT INTO resolver_jobs
      (job_id, owner_id, idempotency_key, status, phase, cursor, batch_size, artist_total, created_at, updated_at)
      VALUES (?, ?, ?, 'queued', 'artist', 0, ?, ?, ?, ?)`),
    insertName: db.prepare(`INSERT INTO resolver_job_names (job_id, phase, position, name) VALUES (?, ?, ?, ?)`),
    insertTitleCandidate: db.prepare(`INSERT OR IGNORE INTO resolver_job_title_candidates (job_id, artist_key, title) VALUES (?, ?, ?)`),
    jobById: db.prepare(`SELECT * FROM resolver_jobs WHERE job_id = ?`),
    jobByOwner: db.prepare(`SELECT * FROM resolver_jobs WHERE job_id = ? AND owner_id = ?`),
    jobByIdemKey: db.prepare(`SELECT * FROM resolver_jobs WHERE owner_id = ? AND idempotency_key = ?`),
    activeJobForOwner: db.prepare(`SELECT * FROM resolver_jobs WHERE owner_id = ? AND status IN ('queued','running')
      ORDER BY created_at LIMIT 1`),
    jobsByStatus: db.prepare(`SELECT * FROM resolver_jobs WHERE status = ? ORDER BY created_at`),
    countRunning: db.prepare(`SELECT COUNT(*) AS n FROM resolver_jobs WHERE status = 'running'`),
    namesFrom: db.prepare(`SELECT position, name FROM resolver_job_names
      WHERE job_id = ? AND phase = ? AND position >= ? ORDER BY position LIMIT ?`),
    setOutcome: db.prepare(`UPDATE resolver_job_names SET outcome = ? WHERE job_id = ? AND phase = ? AND position = ?`),
    upsertResult: db.prepare(`INSERT INTO resolver_results (owner_id, kind, key, year, job_id, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_id, kind, key) DO UPDATE SET year = excluded.year, job_id = excluded.job_id, updated_at = excluded.updated_at`),
    resultsForOwner: db.prepare(`SELECT key, year FROM resolver_results WHERE owner_id = ? AND kind = ?`),
    titleCandidates: db.prepare(`SELECT artist_key AS artistKey, title FROM resolver_job_title_candidates
      WHERE job_id = ? ORDER BY rowid`),
    namesWithOutcome: db.prepare(`SELECT name, outcome FROM resolver_job_names WHERE job_id = ? AND phase = ? ORDER BY position`)
  };

  function requireJob(jobId) {
    const row = q.jobById.get(jobId);
    if (!row) throw new JobStoreError("NOT_FOUND", "no such job");
    return row;
  }

  // artistNames: ordered list for the artist phase (the runner/route sorts
  //   them; the store keeps the order exactly as given).
  // titleCandidates: [{ artist, title }] - raw titles per artist, kept for
  //   the title phase.
  // idempotencyKey: same owner + same key returns the existing job.
  // One active job per owner (CLAUDE.md 6.6, Phase 7 step 4): if the owner
  // already has a queued or running job, throw JOB_ALREADY_ACTIVE with that
  // job's ID in err.activeJobId. Checked inside the transaction so two
  // requests at the same moment can't both create one. The idempotency
  // check comes first, so a retried request gets its own job back.
  const createJobTx = db.transaction((ownerId, artistNames, titleCandidates, idempotencyKey, batchSize) => {
    if (idempotencyKey) {
      const existing = q.jobByIdemKey.get(ownerId, idempotencyKey);
      if (existing) return { job: rowToJob(existing), created: false };
    }
    const active = q.activeJobForOwner.get(ownerId);
    if (active) {
      const err = new JobStoreError("JOB_ALREADY_ACTIVE", "owner already has an active resolver job");
      err.activeJobId = active.job_id;
      throw err;
    }
    const jobId = "j_" + randomUUID();
    const t = now();
    q.insertJob.run(jobId, ownerId, idempotencyKey || null, batchSize, artistNames.length, t, t);
    artistNames.forEach((name, i) => q.insertName.run(jobId, "artist", i, name));
    titleCandidates.forEach((c) => q.insertTitleCandidate.run(jobId, normKey(c.artist), c.title));
    return { job: rowToJob(q.jobById.get(jobId)), created: true };
  });

  function createJob(ownerId, { artistNames, titleCandidates = [], idempotencyKey = null, batchSize = DEFAULT_BATCH_SIZE } = {}) {
    if (typeof ownerId !== "string" || !ownerId) throw new JobStoreError("VALIDATION", "ownerId required");
    assertNameList(artistNames, "artistNames");
    if (!Array.isArray(titleCandidates)) throw new JobStoreError("VALIDATION", "titleCandidates must be an array");
    titleCandidates.forEach((c) => {
      if (!c || typeof c.artist !== "string" || !c.artist.trim() || typeof c.title !== "string" || !c.title.trim()) {
        throw new JobStoreError("VALIDATION", "titleCandidates entries need non-empty artist and title");
      }
    });
    if (!Number.isInteger(batchSize) || batchSize < 1) throw new JobStoreError("VALIDATION", "batchSize must be a positive integer");
    return createJobTx(ownerId, artistNames, titleCandidates, idempotencyKey, batchSize);
  }

  function getJob(ownerId, jobId) {
    return rowToJob(q.jobByOwner.get(jobId, ownerId));
  }

  // Runner-side read (not owner-scoped): the runner works on job IDs it
  // got from this store.
  function getJobById(jobId) {
    return rowToJob(q.jobById.get(jobId));
  }

  // Same owner + same Idempotency-Key -> that job, else null. The route
  // checks this before anything else so a retried request gets its job
  // back even if the library was re-synced in between.
  function getJobByIdempotencyKey(ownerId, idempotencyKey) {
    if (!idempotencyKey) return null;
    return rowToJob(q.jobByIdemKey.get(ownerId, idempotencyKey));
  }

  function getActiveJobForOwner(ownerId) {
    return rowToJob(q.activeJobForOwner.get(ownerId));
  }

  function listJobsByStatus(status) {
    return q.jobsByStatus.all(status).map(rowToJob);
  }

  function countRunningJobs() {
    return q.countRunning.get().n;
  }

  // The next batch from the saved cursor in the current phase.
  // Returns { phase, start, names } or null when the phase is used up.
  function getNextBatch(jobId) {
    const row = requireJob(jobId);
    const rows = q.namesFrom.all(jobId, row.phase, row.cursor, row.batch_size);
    if (!rows.length) return null;
    return { phase: row.phase, start: row.cursor, names: rows.map((r) => r.name) };
  }

  function setStatus(jobId, status, extra = {}) {
    const sets = ["status = ?", "updated_at = ?"];
    const vals = [status, now()];
    if (Object.prototype.hasOwnProperty.call(extra, "lastError")) {
      sets.push("last_error = ?");
      vals.push(extra.lastError);
    }
    db.prepare(`UPDATE resolver_jobs SET ${sets.join(", ")} WHERE job_id = ?`).run(...vals, jobId);
  }

  // queued -> running. Returns the job, or throws if it isn't queued.
  const markRunningTx = db.transaction((jobId) => {
    const row = requireJob(jobId);
    if (row.status !== "queued") throw new JobStoreError("BAD_STATE", "job is " + row.status + ", not queued");
    setStatus(jobId, "running");
    return rowToJob(q.jobById.get(jobId));
  });

  // Saves ONE batch atomically: each name's outcome, the results, the
  // counts and the cursor. Only the batch starting exactly at the saved
  // cursor is accepted.
  //
  // batch: { phase, start, failed, lastError, resolvedNames, entries }
  //   failed        true when the wrapper gave up on the call (decision 0023)
  //   lastError     error code for a failed batch
  //   resolvedNames input names (any case) that got a valid answer
  //   entries       [{ kind: "artist"|"title", key, year }] to save; alias
  //                 keys are just more artist entries
  const checkpointTx = db.transaction((jobId, batch) => {
    const row = requireJob(jobId);
    if (row.status !== "running") throw new JobStoreError("BAD_STATE", "job is " + row.status + ", not running");
    if (batch.phase !== row.phase || batch.start !== row.cursor) {
      throw new JobStoreError(
        "CHECKPOINT_OUT_OF_ORDER",
        "expected " + row.phase + "@" + row.cursor + ", got " + batch.phase + "@" + batch.start
      );
    }
    const rows = q.namesFrom.all(jobId, row.phase, row.cursor, row.batch_size);
    if (!rows.length) throw new JobStoreError("BAD_STATE", "no names left in phase " + row.phase);

    const failed = batch.failed === true;
    const resolvedSet = new Set((batch.resolvedNames || []).map(normKey));
    const entries = failed ? [] : batch.entries || [];
    let resolved = 0;
    let unrecognized = 0;
    rows.forEach((r) => {
      let outcome;
      if (failed) outcome = "failed";
      else if (resolvedSet.has(normKey(r.name))) { outcome = "resolved"; resolved++; }
      else { outcome = "unrecognized"; unrecognized++; }
      q.setOutcome.run(outcome, jobId, row.phase, r.position);
    });

    const t = now();
    entries.forEach((e) => {
      if (!e || (e.kind !== "artist" && e.kind !== "title")) throw new JobStoreError("VALIDATION", "entry kind must be artist or title");
      if (typeof e.key !== "string" || !e.key.trim()) throw new JobStoreError("VALIDATION", "entry key must be a non-empty string");
      if (!Number.isInteger(e.year) || e.year === 0) throw new JobStoreError("VALIDATION", "entry year must be a non-zero integer");
      q.upsertResult.run(row.owner_id, e.kind, normKey(e.key), e.year, jobId, t);
    });

    const emptyBatch = !failed && entries.length === 0 ? 1 : 0;
    db.prepare(`UPDATE resolver_jobs SET
        cursor = cursor + ?, processed = processed + ?,
        resolved = resolved + ?, unrecognized = unrecognized + ?,
        failed_batches = failed_batches + ?, empty_batches = empty_batches + ?,
        last_error = CASE WHEN ? THEN ? ELSE last_error END,
        updated_at = ?
      WHERE job_id = ?`).run(
      rows.length, rows.length, resolved, unrecognized,
      failed ? 1 : 0, emptyBatch,
      failed ? 1 : 0, failed ? batch.lastError || null : null,
      t, jobId
    );
    return rowToJob(q.jobById.get(jobId));
  });

  function checkpointBatch(jobId, batch) {
    if (!batch || typeof batch !== "object") throw new JobStoreError("VALIDATION", "batch required");
    return checkpointTx(jobId, batch);
  }

  // Artist phase finished -> start the title phase with the given titles
  // (the runner picks them). An empty list is allowed: the runner then
  // finishes the job.
  const startTitlePhaseTx = db.transaction((jobId, titles) => {
    const row = requireJob(jobId);
    if (row.status !== "running") throw new JobStoreError("BAD_STATE", "job is " + row.status + ", not running");
    if (row.phase !== "artist" || row.cursor !== row.artist_total) {
      throw new JobStoreError("BAD_STATE", "artist phase not finished");
    }
    titles.forEach((title, i) => q.insertName.run(jobId, "title", i, title));
    db.prepare(`UPDATE resolver_jobs SET phase = 'title', cursor = 0, title_total = ?, updated_at = ? WHERE job_id = ?`)
      .run(titles.length, now(), jobId);
    return rowToJob(q.jobById.get(jobId));
  });

  function startTitlePhase(jobId, titles) {
    assertNameList(titles, "titles");
    return startTitlePhaseTx(jobId, titles);
  }

  function getTitleCandidates(jobId) {
    return q.titleCandidates.all(jobId);
  }

  // [{ name, outcome }] for one phase, in order (outcome null = not done yet).
  function getNameOutcomes(jobId, phase) {
    return q.namesWithOutcome.all(jobId, phase);
  }

  // Everything this owner has resolved so far: { key -> year }.
  function getKnownResults(ownerId, kind) {
    const out = {};
    q.resultsForOwner.all(ownerId, kind).forEach((r) => { out[r.key] = r.year; });
    return out;
  }

  // Ends a job. status: "done" | "cancelled" | "failed".
  function finishJob(jobId, status, { lastError } = {}) {
    if (!FINAL_STATUSES.includes(status)) throw new JobStoreError("VALIDATION", "bad final status " + status);
    requireJob(jobId);
    setStatus(jobId, status, lastError === undefined ? {} : { lastError });
    return getJobById(jobId);
  }

  // Owner asks to cancel. A queued job is cancelled at once; a running one
  // gets a flag the runner checks before the next batch (the prototype's
  // on/off switch). Returns the job, or null if it isn't this owner's.
  const requestCancelTx = db.transaction((ownerId, jobId) => {
    const row = q.jobByOwner.get(jobId, ownerId);
    if (!row) return null;
    if (row.status === "queued") setStatus(jobId, "cancelled");
    else if (row.status === "running") {
      db.prepare(`UPDATE resolver_jobs SET cancel_requested = 1, updated_at = ? WHERE job_id = ?`).run(now(), jobId);
    }
    return rowToJob(q.jobById.get(jobId));
  });

  function requestCancel(ownerId, jobId) {
    return requestCancelTx(ownerId, jobId);
  }

  // Server start: any job left "running" was interrupted (crash/kill).
  // Put it back to "queued" so the runner resumes it from its cursor.
  const resetInterruptedTx = db.transaction(() => {
    const rows = q.jobsByStatus.all("running");
    rows.forEach((r) => setStatus(r.job_id, "queued"));
    return rows.map((r) => r.job_id);
  });

  function resetInterruptedJobs() {
    return resetInterruptedTx();
  }

  // Server shutting down on purpose: running -> queued, so the next start
  // resumes it from its cursor (same outcome as a crash, but tidy).
  const requeueTx = db.transaction((jobId) => {
    const row = requireJob(jobId);
    if (row.status !== "running") throw new JobStoreError("BAD_STATE", "job is " + row.status + ", not running");
    setStatus(jobId, "queued");
    return rowToJob(q.jobById.get(jobId));
  });

  function requeueJob(jobId) {
    return requeueTx(jobId);
  }

  return {
    createJob,
    getJob,
    getJobById,
    getJobByIdempotencyKey,
    getActiveJobForOwner,
    listJobsByStatus,
    countRunningJobs,
    getNextBatch,
    markRunning: (jobId) => markRunningTx(jobId),
    checkpointBatch,
    startTitlePhase,
    getTitleCandidates,
    getNameOutcomes,
    getKnownResults,
    finishJob,
    requestCancel,
    resetInterruptedJobs,
    requeueJob,
    close: () => db.close()
  };
}

export { ACTIVE_STATUSES, FINAL_STATUSES, SCHEMA_VERSION, DEFAULT_BATCH_SIZE };
