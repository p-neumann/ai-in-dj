# 0023 - Resolver job: SQLite job store on the server, provider wrapper for retries and failure counts

**Date:** 2026-11-12
**Owner/source:** Hannah, this session (Phase 7 start)
**Status:** Proposed

## Decision

1. **Storage.** The Phase 7 resolver job (CLAUDE.md 6.6) saves its state in an SQLite file on the server, for resolver jobs only. All SQL lives in one module, `apps/server/src/jobs/jobStore.js`. The runner and routes never contain SQL. The SQL is plain and standard, so moving to Postgres is mostly a change of placeholders. Sessions and the library store stay in memory, unchanged.
2. **The job keeps its own input.** When a job is created it saves the full list of names it has to resolve. The in-memory library is gone after a restart, so a job resuming from its checkpoint can't rely on it.
3. **Provider wrapper.** `engine/eraResolverBatch.js` stays byte-for-byte unchanged (same prompts, same parsing, same filtering, same `max_tokens`). The runner passes those functions a wrapper around the provider. When the wrapper gives up on a batch, it records why before the batch function swallows the error and returns `[]`. That record is how the runner tells a failed batch from an empty one. The wrapper does four things:
   - **Timeout.** Each attempt is cancelled after about 45 s through the provider's existing `options.signal`, the same soft timeout as decision 0017. A hung call can't stall the job (R14).
   - **Retries.** It retries 429 (`RATE_LIMITED`), 529 (`PROVIDER_OVERLOADED`) and a timeout (`TIMEOUT`), up to 3 attempts in total per batch (the prototype's own number). The wait between attempts grows exponentially with random jitter, starting from the prototype's 2 s. A `retry-after` from the provider is honored when it asks for longer. Any other provider error (`PROVIDER_ERROR`, e.g. network down or HTTP 500) is not retried: §6.6 names only 429 and 529, and a timeout is added because of R14.
   - **Cut-off replies.** Before the batch function parses anything, the wrapper checks `stop_reason`. `"max_tokens"` means the reply was cut off. The wrapper records it as a failed batch with `lastError: MODEL_OUTPUT_INVALID` and throws, so the batch function returns `[]`. It is **not** retried: the request would be identical, with the same `max_tokens`, so it would most likely be cut off again, and changing `max_tokens` is ruled out. It counts as failed rather than in a count of its own because, as with a failed call, its names were never actually answered, so they must not look `unrecognized`. They are re-sent by a later job like any other failed name.
   - **Error codes.** `lastError` always uses the existing codes from `providers/providerErrors.js`: `RATE_LIMITED`, `PROVIDER_OVERLOADED`, `TIMEOUT`, `PROVIDER_ERROR`, plus `MODEL_OUTPUT_INVALID` for a cut-off reply.
4. **Four separate counts**, never folded together:
   - `resolved`: names the model answered with a valid entry.
   - `unrecognized`: names in a batch that succeeded but got no entry for that name (the expected long tail).
   - `failedBatches`: batches the wrapper gave up on: the provider call failed after all retries, or the reply was cut off.
   - `emptyBatches`: diagnostic only. Batches where the call succeeded and was not cut off, but zero entries came back. Their names are also counted as `unrecognized`.
5. **Orchestration is ported, not redesigned.** The runner follows the prototype's resolver (`buildArtistEraCache`, `runTitleFallbackPhase`, `saveEraCacheWithRetry` in `reference/CheatCodeDJ_v_1_0_22016.sanitized.jsx`), as listed below.
6. **What gets sent again.** Inside one job, resuming continues from the saved cursor: a finished batch, including a failed one, is never sent again by that same job. A **later** job keeps the prototype's behavior: it re-sends every name that isn't resolved yet, which includes names from failed batches and names that came back unrecognized.
7. **"Per user" means per dev token** until Phase 6 accounts exist.

## Why

- CLAUDE.md 6.6 needs progress to survive a server restart. The server has no database yet; Postgres is Ranjish's Phase 6. An SQLite file gives a real "kill the server, it resumes" test now, without waiting for Phase 6 or setting up Postgres in a way that might clash with his.
- The prompt and parsing in `eraResolverBatch.js` were ported in Phase 4 with parity tests. Phase 7 is about reliability, not changing what is asked or how answers are read.
- CLAUDE.md 6.6 says to keep resolved, unrecognized and failed apart, because the prototype historically mixed them up (R14).

## Alternatives considered

- **Postgres now.** Rejected: it's Phase 6 (Ranjish), and building a second Postgres setup would mean two ways of connecting and migrating.
- **Memory only.** Rejected: a restart loses all progress, so the Phase 7 gate ("kill the server mid-job, it resumes from the checkpoint") can't be tested for real.
- **Changing `eraResolverBatch.js` to throw instead of returning `[]`.** Rejected: it would change Phase 4 code that has parity tests. The wrapper gets the same information without touching it.

## What is ported from the prototype as-is

- Distinct artists come from each track's artist field, or the artist parsed from the display name when that's empty.
- Artists already known are skipped (the prototype skipped anything `inferArtistEra` already answers).
- Names are sorted by how many library tracks use them, most first.
- Batches of 40.
- Wait 1500 ms between batches (v1.0.22016, Mike 9/12/26).
- Aliases are stored with the same year as the main name.
- After the artist phase, a title phase: distinct raw titles of tracks whose artist got no answer, skipping titles already known, in batches of 40, with results kept in a separate title cache (never the artist cache).
- A year is kept only if it parses as a non-zero integer.
- An "on/off" switch stops the run before the next batch (maps to cancel).

## What CLAUDE.md 6.6 asks for that the prototype did not do

- **Exponential backoff with jitter, honoring `retry-after`.** The prototype retried 429 only, with a flat 2 s delay, up to 3 attempts in total (v1.0.17006).
- **Retrying 529.** The prototype counted 529 but never retried it ("if it shows up as a similarly real pattern later, it can get the same treatment then").
- **A per-call timeout.** The prototype's resolver calls had none, so one hung call could stall the whole run (R14).
- **Checking for a cut-off reply.** The prototype parsed whatever came back. A cut-off reply failed to parse and looked the same as "nobody recognized".
- **A checkpoint after every batch with a resume cursor.** The prototype saved the merged cache after every batch (`saveEraCacheWithRetry`: 2 retries, 1500 ms apart) but had no cursor. A rerun skipped already-resolved names, so it re-sent every name that was unrecognized or in a failed batch.
- **Marking a batch failed and continuing.** The prototype also continued, but folded failures into "not resolved" with only a side counter (`rateLimited` / `overloaded` / `otherError`).
- **One job per user and a small global concurrency cap.** The prototype was one run per browser window.
- **Cancel and resume as server operations.**

## Known limit

A cut-off reply is caught by the wrapper (above). What remains is a reply that finished normally (`stop_reason` is not `"max_tokens"`) but still isn't valid JSON, or doesn't have the expected shape. `eraResolverBatch.js` returns `[]` for it without throwing, so the wrapper can't see it. That batch is counted in `emptyBatches` (and its names as `unrecognized`), not in `failedBatches`. `emptyBatches` exists so this case is at least visible. Telling "broken JSON" apart from "the model honestly knew nobody" would mean changing `eraResolverBatch.js`, which this decision rules out.

## Consequences

- **Development and local use only, not for beta.** Phase 6 replaces the SQLite store with Postgres behind the same `jobStore.js` functions. The tests go through those functions, so they should run unchanged against Postgres.
- Adding `better-sqlite3` to `apps/server` is a new dependency, installed only with Hannah's approval.
- Wiring resolver results into the engine (`inferArtistEra`'s caches, per user) is a separate later step, not part of this decision.
- Nothing calls the resolver automatically. A job runs only when created through its route.
