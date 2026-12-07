# Phase 7 — Reliable resolver jobs

**Status:** Server side done; the Phase 7 gate tests pass with a simulated AI. The desktop progress screen (step 7) is **not started**: it waits for Hannah's go-ahead. Not checked against the real AI.
**Branch:** `hannah/phase7-resolver` (from `hannah/combine-db` at `283b1af`). Steps 1–5 pushed 2026-12-07; step 6 (`043a605`) committed, not yet pushed.
**Date of this report:** 2026-12-07 (work done 2026-11-12 to 2026-12-07).
**AI calls used while doing this work:** none. Every test, the demo and the smoke tests use `fakeResolverProvider` (no network, made-up names and years). `LIVE_AI_CALLS` was never set.

## What Phase 7 is

The Artist Era Resolver works out which years an artist (or a title) belongs to, so era wording in requests can match the library. In the prototype it ran inside the browser window. It stalled on big libraries (R14), lost its place when the window closed, and mixed up "nobody knew this artist" with "the call failed". CLAUDE.md 6.6 asks for a real server job: checkpoints after every batch, resume after a restart, retries with backoff, cancel, one job per user, and the counts kept apart.

## Steps and commits

| Step | What | Commit |
|---|---|---|
| 1 | Decision record `docs/decisions/0023` (status **Proposed**) | `acd517f` |
| 2 | Job store on SQLite (`src/jobs/jobStore.js`), `better-sqlite3` added to `apps/server` | `acd517f` |
| 3 | Runner (`src/jobs/resolverRunner.js`), provider wrapper with timeout/retries (`src/jobs/resolverProvider.js`), fake AI (`src/providers/fakeResolverProvider.js`) | `0267a43` |
| — | Terminal demo: `npm run demo:resolver` / `npm run demo:resolver:reset` (throwaway DB in git-ignored `apps/server/.demo/`) | `7d165c7` |
| 4 | Scheduler: one active job per user, global limit (`src/jobs/resolverScheduler.js`) | `37cd86d` |
| 5 | HTTP routes (`src/routes/resolverJobs.js`), wired into `app.js` and `index.js` | `db84bb6` |
| 6 | Gate tests: one new real crash/restart test; the rest were already covered | `043a605` |
| 7 | Desktop progress screen | **Not started** (waits for Hannah's OK) |
| 8 | This report | uncommitted |

`src/engine/eraResolverBatch.js` (the prompts and parsing ported in Phase 4) is **unchanged**. Checked with `git diff 283b1af HEAD` on that file: no differences. No musical behavior, prompt, thumbs-down or session code was touched. Nothing in `apps/desktop` changed.

## How it works

1. **Start:** `POST /v1/library/resolver-jobs` with `{ libraryRevision }` and a required `Idempotency-Key` header. The server takes the artists from the synced library, skips those already resolved for this user, sorts the rest by how many tracks use them, and **saves its own copy of the names**. The in-memory library is lost on restart; the job's names are not.
2. **Run:** batches of 40, 1.5 s apart (the prototype's numbers). After every batch, one database transaction saves the results and moves the cursor forward. A batch is saved completely or not at all.
3. **Artist phase, then title phase:** titles of tracks whose artist got no answer are resolved next, into a separate title cache (as in the prototype).
4. **Progress:** `GET /v1/library/resolver-jobs/:id` returns status, phase, `processed`/`total`, and the counts. It never returns names, the owner or the token.
5. **Cancel:** `POST /v1/library/resolver-jobs/:id/cancel`. A queued job is cancelled at once; a running job stops after its current batch and keeps what it saved.
6. **Restart:** on start-up the server puts any job left "running" back in the queue and continues from its cursor. Ctrl+C (clean stop) also pauses jobs at their next batch and requeues them.

**Retries (the wrapper around the AI call):** 429 and 529 are retried, up to 3 attempts per batch, waiting 2 s, then 4 s, plus random jitter. A longer `retry-after` from the provider wins. Each attempt times out after 45 s, and a timeout is retried too. Other errors are not retried. A reply cut off at `max_tokens` counts as a failed batch and is not retried. After the last attempt the batch is marked failed and the job **continues**.

**Counts, kept apart:** `resolved` (answered), `unrecognized` (the call worked but there was no answer for that name), `failedBatches` (the call failed after retries, or the reply was cut off: those names are *not* counted as unrecognized), `emptyBatches` (diagnostic: the call worked but returned nothing).

**Limits:** one queued-or-running job per user (a second one gets `409 JOB_ALREADY_ACTIVE` with the active job's ID). At most `RESOLVER_MAX_CONCURRENT` jobs run at once across all users (default 2, a placeholder). Others wait in order. "User" means dev token until Phase 6 accounts exist.

## Gate (CLAUDE.md Phase 7) — evidence

| Gate test | Proven by | Result |
|---|---|---|
| Kill server mid-job → resumes from checkpoint | `test/resolverCrashRestart.test.js` runs the real `src/index.js` as a separate process, starts a 200-artist job over HTTP, **hard-kills** the process after at least 2 saved batches, checks the database still says "running" with a clean checkpoint, starts a new server on the same file, and checks it logs "Resuming 1 interrupted resolver job", continues from the checkpoint (not zero) and finishes `done`. Also `resolverRunner.test.js` and `resolverScheduler.test.js` (in-process crash: saved batches are **not sent again**) | Pass |
| Mocked 429/529 → backoff | `resolverProvider.test.js` (429, 529, wait times, `retry-after`, timeout, cut-off reply, give up after 3); `resolverRunner.test.js` | Pass |
| Unrecognized vs failed counts distinct | `jobStore.test.js`, `resolverRunner.test.js`, the 5,000 test | Pass |
| Cancel works | `jobStore.test.js`, `resolverRunner.test.js`, `resolverJobsRoutes.test.js` (running and queued), `resolverScheduler.test.js` | Pass |
| Synthetic 5,000-artist job, correct counts under mocked rate limits | `resolverRunner.test.js` "synthetic 5,000 artists": every 5th call 429, every 7th 529, one batch lost on purpose; exact counts checked | Pass |

**Test run, 2026-12-07, Windows 11, Node 22.16.0:**

```
cd apps/server
npm test        # tests 199 / pass 199 / fail 0   (~14 s)
```

The crash/restart test on its own takes ~8.5 s (it uses real timers). It passed 4 times out of 4. A copy made to fail on purpose while the server was running confirmed the clean-up still happens: no server process or `ccdj-crash-*` temp folder was left behind. The test is written for Windows: it starts `node` directly (not via npm, which can leave an orphan on Windows), and it deletes the temp folder only after the server has exited (Windows locks open SQLite files).

## New error codes (not in CLAUDE.md 6.3's list)

- `JOB_ALREADY_ACTIVE` (409, with `activeJobId`): the user already has a queued or running job.
- `NOT_FOUND` (404): no such job, **or another user's job**. Both get the same answer, so the server never reveals that someone else's job exists.

Existing codes reused: `UNAUTHENTICATED`, `VALIDATION` (missing/too long `Idempotency-Key`, bad `libraryRevision`), `LIBRARY_OUT_OF_SYNC` (revision unknown, e.g. after a server restart).

## Configuration (`apps/server/.env.example`)

- `RESOLVER_DB_PATH`: job database file. Default `apps/server/.data/resolver-jobs.db` (git-ignored).
- `RESOLVER_MAX_CONCURRENT`: jobs running at once across all users. Default 2 (placeholder).
- With `LIVE_AI_CALLS` unset or not `true`, the resolver uses the fake AI, like every other route.

## Not done, not verified, or known limits

- **Not run against the real AI.** Every result above uses the simulated provider. R14 (the real-library stall) is **not** shown to be fixed. What's proven is that a hung call times out, a rate limit retries, and a failed batch no longer stops the job. Whether real 429/529 rates on Mike's library behave like the mocks is unmeasured.
- **No spend or request cap on the server.** CLAUDE.md 6.3 asks for a hard daily request/spend cap during development. A search of `apps/server/src` found none, for any route. This gap predates Phase 7, but a resolver job is the biggest single spender: ~125 calls for 5,000 artists, plus retries. **Recommendation: add the cap before anyone runs a resolver job with `LIVE_AI_CALLS=true`.**
- **SQLite is for development only.** Phase 6 (Ranjish) replaces it with Postgres behind the same `jobStore.js` functions (decision 0023).
- **Resolver results are not used yet.** They are saved per user, but Track Cheat and Crate Cheat still use only their own built-in era lookup. Wiring them in changes recommendations, so it is musical behavior (see Questions).
- **No route to download the resolved eras** (out of scope; Hannah's call, 2026-11-23).
- **A reply that isn't cut off but is still broken JSON** counts as an empty batch, not a failed one. `eraResolverBatch.js` hides that difference and stays unchanged (0023 "Known limit").
- **Desktop progress screen not built** (step 7). The resolver toggle in the app is not connected to these routes.
- **Not tested on macOS.** The server code is platform-independent, and the crash test was written to work on both, but it has only been run on Windows.
- **Decision 0023 is still "Proposed".**
- The tests were not mutation-checked (not seen failing against deliberately broken code), except the deliberate-failure clean-up check above.

## Possible future direction (not in scope)

In his Nov 30 email, Mike suggested two ideas that tie into the resolver: a tempo check that compares a track's BPM with its original version to spot up-tempo remixes, and layered tags (original genre, remix style, and specific style) that CCDJ looks up once and remembers, the way the resolver handles era. The resolver's job system (look things up in batches, save after each batch, resume after a crash, keep each user's results separate) could likely be reused for that kind of one-time tagging later. This is a note for the future only: nothing here is built or planned for Phase 7. Any change to how tags affect recommendations is Mike's decision.

## Questions

For Mike (musical behavior, CLAUDE.md 1.7):
1. Should Track Cheat and Crate Cheat use the eras the resolver finds for **your** library, on top of the built-in lookup? This changes which tracks count as "same era".
2. Should one user's resolved eras be shared with other users (D6)?

For the team:
3. Is 2 jobs at once a sensible global limit for beta, given cost and the provider's rate limits? (Placeholder now.)
4. Who adds the development spend/request cap, and before or after Phase 6?
5. Accept decision 0023, or keep it Proposed until Phase 6 replaces SQLite?
