// Resolver job runner (Phase 7 step 3, CLAUDE.md 6.6, decision 0023).
//
// Ported from the prototype's buildArtistEraCache / runTitleFallbackPhase
// (reference/CheatCodeDJ_v_1_0_22016.sanitized.jsx). What is the SAME as
// the prototype (decision 0023 "ported as-is"):
//   - distinct artists from each track's artist field, or the artist
//     parsed from the display name when that's empty
//   - artists already known are skipped
//   - names sorted by how many library tracks use them, most first
//   - batches of 40, 1500 ms between batches (v1.0.22016, Mike 9/12/26)
//   - aliases saved with the same year as the main name
//   - a year is kept only if parseInt gives a non-zero number
//   - after the artist phase, a title phase over the distinct raw titles
//     of tracks whose artist got no answer, skipping titles already
//     known; title answers go in the title cache, never the artist cache
//   - the on/off switch stops before the next batch (here: cancel)
// What is NEW (CLAUDE.md 6.6): every batch is checkpointed through
// jobStore with a cursor, so a restart continues where it stopped;
// failed batches are counted apart from unrecognized names; retries and
// timeouts come from resolverProvider.js.
//
// The prompts, parsing and filtering are engine/eraResolverBatch.js,
// called unchanged.
//
// Picking which queued job runs next (one per user, global cap) is
// resolverScheduler.js. Not here yet: the HTTP routes - Phase 7 step 5.

import { resolveArtistEraBatch, resolveTitleEraBatch } from "../engine/eraResolverBatch.js";
import { inferArtistEra } from "../engine/artistLookup.js";
import { getArtistTitle, getDisplayName, getRawTitleFromName } from "../engine/trackNames.js";
import { wrapProviderForResolver, defaultSleep } from "./resolverProvider.js";

export const RESOLVER_PACING_MS = 1500; // v1.0.22016 (per Mike, 9/12/26)

function normKey(s) {
  return String(s).toLowerCase().trim();
}

// Source: buildArtistEraCache's per-track artist rule.
function trackArtist(t) {
  let a = (t.artist || "").trim();
  if (!a) a = getArtistTitle(getDisplayName(t)).artist;
  return (a || "").trim();
}

// Source: the prototype's `!inferArtistEra(a)` skip check. The prototype's
// DYNAMIC_ARTIST_ERA_CACHE / DYNAMIC_TITLE_ERA_CACHE were this user's
// saved results; on the server those are the owner's results in jobStore,
// passed in here. Same lookups as inferArtistEra, same keys:
//   dynamic artist cache -> built-in map (incl. dot-stripped fuzzy) ->
//   dynamic title cache.
function isArtistKnown(a, knownArtist, knownTitle) {
  const at = getArtistTitle(a);
  const artistKey = (at.artist || a).toLowerCase().trim();
  if (knownArtist[artistKey]) return true;
  if (inferArtistEra(a)) return true; // built-in ARTIST_ERA_MAP (+ fuzzy); its own dynamic caches are empty on the server
  const titleKey = getRawTitleFromName(a);
  return !!(titleKey && knownTitle[titleKey]);
}

// Builds what a new job needs from the library, as the prototype did at
// the start of a run. Returns { artistNames, titleCandidates, distinctArtists }.
//   artistNames      artists still needing an answer, most-used first
//   titleCandidates  [{ artist, title }] for those artists' tracks, in
//                    library order, title = getRawTitleFromName(display
//                    name) exactly as the title phase used it
export function buildJobInput(library, { knownArtist = {}, knownTitle = {} } = {}) {
  const artistCounts = {};
  (library || []).forEach((t) => {
    const a = trackArtist(t);
    if (!a) return;
    artistCounts[a] = (artistCounts[a] || 0) + 1;
  });
  const distinctArtists = Object.keys(artistCounts);
  const artistNames = distinctArtists.filter((a) => !isArtistKnown(a, knownArtist, knownTitle));
  artistNames.sort((x, y) => artistCounts[y] - artistCounts[x]);

  const needs = new Set(artistNames.map(normKey));
  const titleCandidates = [];
  (library || []).forEach((t) => {
    const a = normKey(trackArtist(t));
    if (!a || !needs.has(a)) return;
    const title = getRawTitleFromName(getDisplayName(t));
    if (!title) return;
    titleCandidates.push({ artist: a, title });
  });
  return { artistNames, titleCandidates, distinctArtists: distinctArtists.length };
}

// Creates a job for this owner from a library. Known results come from
// the owner's earlier jobs, so a later job re-sends every name not yet
// resolved (decision 0023 point 6).
export function createResolverJob(store, ownerId, library, { idempotencyKey = null, batchSize } = {}) {
  const knownArtist = store.getKnownResults(ownerId, "artist");
  const knownTitle = store.getKnownResults(ownerId, "title");
  const input = buildJobInput(library, { knownArtist, knownTitle });
  const opts = { artistNames: input.artistNames, titleCandidates: input.titleCandidates, idempotencyKey };
  if (batchSize !== undefined) opts.batchSize = batchSize;
  const result = store.createJob(ownerId, opts);
  return { ...result, distinctArtists: input.distinctArtists };
}

// Source: runTitleFallbackPhase's titlesToCheck. "Declined" = artist
// names of this job that are still not in the owner's artist results
// (the prototype checked its merged cache, which includes aliases).
function titlesForTitlePhase(store, job) {
  const knownArtist = store.getKnownResults(job.ownerId, "artist");
  const knownTitle = store.getKnownResults(job.ownerId, "title");
  const declined = new Set(
    store.getNameOutcomes(job.jobId, "artist")
      .map((r) => normKey(r.name))
      .filter((k) => !knownArtist[k])
  );
  if (!declined.size) return [];
  const seen = new Set();
  const titles = [];
  store.getTitleCandidates(job.jobId).forEach((c) => {
    if (!declined.has(c.artistKey)) return;
    const titleKey = normKey(c.title);
    if (seen.has(titleKey) || knownTitle[titleKey]) return;
    seen.add(titleKey);
    titles.push(c.title);
  });
  return titles;
}

// Turns one batch's answers into what jobStore saves. Source: the
// prototype's per-result merge (parseInt year, skip 0/NaN, aliases).
function toCheckpoint(batch, results, wrapper) {
  if (wrapper.failure) {
    return { phase: batch.phase, start: batch.start, failed: true, lastError: wrapper.failure.code };
  }
  const entries = [];
  const resolvedNames = [];
  results.forEach((r) => {
    const y = parseInt(r.year);
    if (!y) return;
    if (batch.phase === "artist") {
      entries.push({ kind: "artist", key: r.name, year: y });
      resolvedNames.push(r.name);
      (r.aliases || []).forEach((alias) => {
        if (typeof alias === "string" && alias.trim()) entries.push({ kind: "artist", key: alias, year: y });
      });
    } else {
      entries.push({ kind: "title", key: r.title, year: y });
      resolvedNames.push(r.title);
    }
  });
  return { phase: batch.phase, start: batch.start, failed: false, resolvedNames, entries };
}

// Runs one job from its saved cursor to the end (or until cancelled).
// The job must be "queued" (new, or put back by resetInterruptedJobs).
//
// options:
//   provider    the AI provider (mock in tests/demo; never real unless a
//               caller explicitly passes one)
//   pacingMs    wait between batches (default 1500, the prototype's)
//   sleep       injectable wait, for tests
//   onProgress  (job, info) => void after every saved batch
//   providerOptions  passed to wrapProviderForResolver (timeout, retries)
//   shouldStop  () => boolean, checked before each batch; true = the
//               server is shutting down: the job goes back to "queued"
//               (not cancelled) and resumes from its cursor next start
//
// Returns the final job. Never throws for provider trouble - that is a
// failed batch. An unexpected store error marks the job failed.
export async function runResolverJob(store, jobId, { provider, pacingMs = RESOLVER_PACING_MS, sleep = defaultSleep, onProgress = null, providerOptions = {}, shouldStop = null } = {}) {
  if (!provider) throw new Error("runResolverJob needs a provider");
  store.markRunning(jobId);
  try {
    for (;;) {
      let job = store.getJobById(jobId);
      if (job.cancelRequested) return store.finishJob(jobId, "cancelled");
      if (shouldStop && shouldStop()) return store.requeueJob(jobId);

      const batch = store.getNextBatch(jobId);
      if (!batch) {
        if (job.phase === "artist") {
          job = store.startTitlePhase(jobId, titlesForTitlePhase(store, job));
          if (onProgress) onProgress(job, { event: "titlePhaseStarted" });
          continue;
        }
        return store.finishJob(jobId, "done");
      }

      const wrapper = wrapProviderForResolver(provider, { sleep, ...providerOptions });
      const results = batch.phase === "artist"
        ? await resolveArtistEraBatch(batch.names, wrapper)
        : await resolveTitleEraBatch(batch.names, wrapper);
      job = store.checkpointBatch(jobId, toCheckpoint(batch, results, wrapper));
      if (onProgress) {
        onProgress(job, {
          event: "batchSaved",
          phase: batch.phase,
          size: batch.names.length,
          failed: !!wrapper.failure,
          failureCode: wrapper.failure ? wrapper.failure.code : null,
          retries: wrapper.retries.length
        });
      }
      await sleep(pacingMs);
    }
  } catch (err) {
    const current = store.getJobById(jobId);
    if (current && current.status === "running") {
      return store.finishJob(jobId, "failed", { lastError: err.code || "INTERNAL" });
    }
    throw err;
  }
}
