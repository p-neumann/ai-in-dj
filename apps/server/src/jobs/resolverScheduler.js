// Resolver job scheduler (Phase 7 step 4, CLAUDE.md 6.6).
//
// Decides WHEN queued resolver jobs run. It does not decide what a job
// does - that is resolverRunner.js, unchanged.
//
// Rules:
//   - one active job per owner: enforced by jobStore.createJob
//     (JOB_ALREADY_ACTIVE), so the queue never holds two for one owner
//   - global limit: at most maxConcurrent jobs run at once in this server
//     process. Default 2, or RESOLVER_MAX_CONCURRENT. This is a cost/safety
//     limit only (CLAUDE.md 1.7 security category): it changes when a job
//     runs, never what it resolves. The number 2 is a placeholder, not a
//     decision by Mike.
//   - oldest queued job first
//   - start(): jobs a crash left "running" go back to "queued" and resume
//     from their saved cursor
//   - stop(): no new jobs start; running jobs pause before their next
//     batch and go back to "queued" (not cancelled)
//
// Not here: HTTP routes (step 5) call createResolverJob, then notify().

import { runResolverJob } from "./resolverRunner.js";

export const DEFAULT_MAX_CONCURRENT = 2;

export function maxConcurrentFromEnv(env = process.env) {
  const raw = env.RESOLVER_MAX_CONCURRENT;
  if (raw === undefined || raw === "") return DEFAULT_MAX_CONCURRENT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error("RESOLVER_MAX_CONCURRENT must be a positive whole number");
  }
  return n;
}

// store         an open jobStore
// options:
//   provider      AI provider passed to every job (fake in tests/demo)
//   maxConcurrent global limit (default: env, else 2)
//   runOptions    extra options for runResolverJob (pacingMs, sleep,
//                 providerOptions, onProgress)
//   runJob        injectable runner, for tests (default runResolverJob)
//   onError       (err, jobId) => void when a job's run throws (default:
//                 log the error code only - no names, no library data)
export function createResolverScheduler(store, {
  provider,
  maxConcurrent = maxConcurrentFromEnv(),
  runOptions = {},
  runJob = runResolverJob,
  onError = (err, jobId) => console.error("resolver job " + jobId + " stopped: " + (err && err.code ? err.code : "INTERNAL"))
} = {}) {
  if (!provider) throw new Error("createResolverScheduler needs a provider");
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new Error("maxConcurrent must be a positive whole number");
  }

  const running = new Map(); // jobId -> promise of the run
  let stopping = false;

  function launch(jobId) {
    const run = Promise.resolve()
      .then(() => runJob(store, jobId, { ...runOptions, provider, shouldStop: () => stopping }))
      .catch((err) => { onError(err, jobId); })
      .finally(() => {
        running.delete(jobId);
        pump();
      });
    running.set(jobId, run);
  }

  // Starts the oldest queued jobs until the limit is reached.
  function pump() {
    if (stopping) return;
    if (running.size >= maxConcurrent) return;
    const queued = store.listJobsByStatus("queued");
    for (const job of queued) {
      if (running.size >= maxConcurrent) break;
      if (running.has(job.jobId)) continue;
      launch(job.jobId);
    }
  }

  return {
    // Call once when the server starts. Returns the IDs of jobs that were
    // interrupted and put back in the queue.
    start() {
      stopping = false;
      const resumed = store.resetInterruptedJobs();
      pump();
      return resumed;
    },
    // Call after creating a job (or whenever a slot may have opened).
    notify() {
      pump();
    },
    // Stops starting jobs; running jobs pause at their next batch and go
    // back to "queued". Resolves when they have all paused or finished.
    async stop() {
      stopping = true;
      await Promise.all([...running.values()]);
    },
    runningJobIds() {
      return [...running.keys()];
    },
    get maxConcurrent() {
      return maxConcurrent;
    }
  };
}
