// Resolver job routes (Phase 7 step 5, CLAUDE.md 6.4 / 6.6).
//
//   POST /v1/library/resolver-jobs            start a job (Idempotency-Key required)
//   GET  /v1/library/resolver-jobs/:id        progress
//   POST /v1/library/resolver-jobs/:id/cancel stop after the current batch
//
// Every route is scoped to the caller (request.ownerId, set by the auth
// hook in app.js from the dev token's SHA-256 hash). Another owner's job
// answers 404 NOT_FOUND, exactly like a job that doesn't exist, so the
// server never reveals someone else's job.
//
// The client sends only { libraryRevision }. Names come from the library
// the server already has at that revision; the job saves its own copy, so
// later syncs or a restart don't change it.
//
// Responses never include ownerId, names, or the token.
//
// Error codes not in CLAUDE.md 6.3's list (recorded in the phase report):
//   JOB_ALREADY_ACTIVE (409, with activeJobId)   NOT_FOUND (404)

import { createResolverJob } from "../jobs/resolverRunner.js";
import { JobStoreError } from "../jobs/jobStore.js";
import { getLibraryForRevision } from "../library/libraryStore.js";

const IDEMPOTENCY_KEY_MAX = 200;

function publicJob(job) {
  return {
    jobId: job.jobId,
    status: job.status,
    phase: job.phase,
    processed: job.processed,
    total: job.total,
    artistTotal: job.artistTotal,
    titleTotal: job.titleTotal,
    resolved: job.resolved,
    unrecognized: job.unrecognized,
    failedBatches: job.failedBatches,
    emptyBatches: job.emptyBatches,
    lastError: job.lastError,
    cancelRequested: job.cancelRequested,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  };
}

function fail(reply, status, code, message, extra = {}) {
  reply.code(status);
  return { ok: false, error: { code, message, ...extra } };
}

function notFound(reply) {
  return fail(reply, 404, "NOT_FOUND", "No such resolver job");
}

// store      an open jobStore
// scheduler  a started resolverScheduler (notify() after each new job)
export function registerResolverJobRoutes(app, { store, scheduler }) {
  app.post("/v1/library/resolver-jobs", async (request, reply) => {
    const ownerId = request.ownerId;
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || !key.trim() || key.length > IDEMPOTENCY_KEY_MAX) {
      return fail(reply, 400, "VALIDATION", "Idempotency-Key header is required (1-" + IDEMPOTENCY_KEY_MAX + " characters)");
    }

    // A retry of a request we already handled: same job back, nothing new.
    const existing = store.getJobByIdempotencyKey(ownerId, key);
    if (existing) return { ok: true, data: { ...publicJob(existing), created: false } };

    const { libraryRevision } = request.body || {};
    if (!Number.isInteger(libraryRevision) || libraryRevision < 1) {
      return fail(reply, 400, "VALIDATION", "libraryRevision must be a positive whole number");
    }
    const library = getLibraryForRevision(libraryRevision);
    if (!library) {
      return fail(reply, 409, "LIBRARY_OUT_OF_SYNC", "libraryRevision is not the server's current library; sync again");
    }

    let result;
    try {
      result = createResolverJob(store, ownerId, library, { idempotencyKey: key });
    } catch (err) {
      if (err instanceof JobStoreError && err.code === "JOB_ALREADY_ACTIVE") {
        return fail(reply, 409, "JOB_ALREADY_ACTIVE", "You already have a resolver job queued or running", { activeJobId: err.activeJobId });
      }
      if (err instanceof JobStoreError && err.code === "VALIDATION") {
        return fail(reply, 400, "VALIDATION", err.message);
      }
      throw err;
    }
    scheduler.notify();
    return { ok: true, data: { ...publicJob(result.job), created: result.created } };
  });

  app.get("/v1/library/resolver-jobs/:id", async (request, reply) => {
    const job = store.getJob(request.ownerId, request.params.id);
    if (!job) return notFound(reply);
    return { ok: true, data: publicJob(job) };
  });

  app.post("/v1/library/resolver-jobs/:id/cancel", async (request, reply) => {
    const job = store.requestCancel(request.ownerId, request.params.id);
    if (!job) return notFound(reply);
    return { ok: true, data: publicJob(job) };
  });
}
