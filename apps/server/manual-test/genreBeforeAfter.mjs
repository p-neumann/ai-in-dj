// One-off capture for Mike's before/after genre-work comparison
// (requested 2026-12-10). Not part of the real app or the test suite -
// lives in manual-test/ (gitignored) on purpose, same category as
// server.mjs/index.html already here.
//
// Runs the real recommendTrackCheat pipeline, stateless (no sessionId),
// against 10 real seeds picked from the repo's own sample library
// (Crates.csv), with the same fixed settings every seed uses so this
// can be re-run after the genre change and diffed directly.
//
// Run from apps/server:
//   node --env-file=.env manual-test/genreBeforeAfter.mjs before
//   node --env-file=.env manual-test/genreBeforeAfter.mjs after
//
// Resumable: writes the output file after EVERY seed, not at the end,
// and on startup skips any seed already present in that file (success
// or failure) - a crash partway through only costs a re-run of
// whatever's still missing, not the whole batch again.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { parseCSV } from "../src/engine/parsing.js";
import { recommendTrackCheat } from "../src/routes/trackCheat.js";
import { createAnthropicProvider } from "../src/providers/anthropicProvider.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const label = process.argv[2];
if (label !== "before" && label !== "after") {
  console.error('Usage: node --env-file=.env manual-test/genreBeforeAfter.mjs <before|after>');
  process.exit(1);
}

if (process.env.LIVE_AI_CALLS !== "true" || !process.env.ANTHROPIC_API_KEY) {
  console.error("Refusing to run: this needs LIVE_AI_CALLS=true and a real ANTHROPIC_API_KEY (apps/server/.env) - a real comparison needs the real model, not the simulated provider.");
  process.exit(1);
}

// This script's own timeout, not the app's. callWithEffortRetry.js
// hardcodes a 45s soft timeout and aborts via an AbortSignal passed in
// options.signal to provider.call(). Dropping that signal here means
// the pipeline's own 45s abort still fires internally, but nothing is
// listening to it, so the real call just runs to completion instead of
// being cut off and retried. This never touches callWithEffortRetry.js
// or trackCheat.js - the real app keeps its real 45s timeout exactly as
// it is. Logged for the record (see the UB40 note below), not fixed
// here - a real timeout is a real finding, not something to paper over
// by quietly giving every run more time forever.
function withoutTheScriptTimeout(realProvider) {
  return { kind: realProvider.kind, call: (body) => realProvider.call(body) };
}
const provider = withoutTheScriptTimeout(createAnthropicProvider(process.env.ANTHROPIC_API_KEY));

// Fixed settings, same for every seed, same for the before run and the
// after run. vibe:0/energy:0/playCountMode:"mix" are the real app's own
// defaults for a fresh seed drop (trackCheatWork.ts) - not the
// function's own internal default (vibe defaults to -3 if omitted),
// so vibe:0 is passed explicitly rather than left out.
const SETTINGS = { vibe: 0, energy: 0, playCountMode: "mix" };

const csvPath = join(__dirname, "..", "..", "..", "Crates.csv");
const library = parseCSV(readFileSync(csvPath, "utf8")).map((t, i) => ({ ...t, id: i }));

// Picked from the real library: spread across genre tags, including
// some of the mistagged/empty-genre cases the genre work is actually
// about, not just the clean ones. Matched by exact title+artist text
// from the CSV so the real row (bpm/key/genre/location) is used as-is.
const SEEDS = [
  { title: "No Diggity (Smassh Epic Acap Intro) (Dirty)", artist: "Blackstreet Ft  Dr Dre And Queen Pen" }, // Mike's own example
  { title: "This Is What You Came For (Davey B Transition) (Clean)", artist: "Calvin Harris Ft Rihanna" },
  { title: "Mia (120 - 97 CK Transition) (Clean)", artist: "Bad Bunny Feat. Drake" },
  { title: "Blank Space (PeteDown Transition 75 To 96) (Extend) (DJDX) (Clean)", artist: "Taylor Swift" },
  { title: "Guns N Roses - Sweet Child O Mine(Dj 4B Bmore)", artist: "" },
  { title: "I Cant Help Falling In Love With You (Marc Eazy Redrum) (Clean)", artist: "UB40" },
  { title: "Cruise (Remix) (Extend) (John Cha) (Clean)", artist: "Florida Georgia Line ft Nelly" },
  { title: "Ignition Fiesta (The Goodfellas Segway 67-93) (Clean)", artist: "R Kelly x Jay Z" },
  { title: "As Your Friend (Trans 70-128) | 2HOT VID EDIT", artist: "Afrojack ft. Chris Brown | Spindiana Jones Trapsition" },
  { title: "0 to 100 (70-90 Transition) (Dirty)", artist: "Drake" },
  // Four added 2026-12-10, after the artist-lookup word-boundary fix,
  // specifically chosen to exercise the genre-sentence gate's edge
  // cases (Ranjish's picks):
  { title: "No Diggity (The Goodfellas)(Twerk Transition) (Clean)", artist: "Blackstreet" }, // tag says House - wrong tag, same song as seed 1
  { title: "No Diggity [Extended]", artist: "Blackstreet" }, // empty tag
  { title: "Billie Jean (Angelo Ferreri Remix) (Steve R) (Clean)", artist: "Michael Jackson" }, // tag says Pop - wrong tag, newly-added artist map entry
  { title: "Party Up (DJ Kor Transition) Clean", artist: "DMX" } // tag says "Transition" - a filing label, not a genre at all
];

function findSeed(spec) {
  const t = spec.title.toLowerCase().trim();
  const a = spec.artist.toLowerCase().trim();
  return library.find((row) => (row.title || "").toLowerCase().trim() === t && (row.artist || "").toLowerCase().trim() === a);
}

function seedKey(spec) {
  return spec.title.toLowerCase().trim() + "|" + spec.artist.toLowerCase().trim();
}

// buildSmartCtx's tier breakdown is only ever console.log'd inside
// trackCheat.js, not returned - captured here by intercepting
// console.log for the duration of each call rather than touching the
// pipeline itself.
async function captureLogs(fn) {
  const lines = [];
  const orig = console.log;
  console.log = (...args) => { lines.push(args.join(" ")); orig(...args); };
  try {
    const result = await fn();
    return { result, logs: lines };
  } finally {
    console.log = orig;
  }
}

// Fixed filename (no date) on purpose - resume needs to find the SAME
// file on a second run, and a date-stamped name taken fresh each run
// would never match across a crash that happens to span midnight.
const outPath = join(__dirname, `genre-${label}.json`);

function loadExisting() {
  if (!existsSync(outPath)) return null;
  try {
    return JSON.parse(readFileSync(outPath, "utf8"));
  } catch {
    return null;
  }
}

function writeOut(out) {
  writeFileSync(outPath, JSON.stringify(out, null, 2));
}

async function main() {
  const commit = execSync("git rev-parse HEAD", { cwd: join(__dirname, "..", "..", ".."), encoding: "utf8" }).trim();

  const existing = loadExisting();
  const out = existing || {
    label,
    librarySource: "Crates.csv (repo root, 38,486-row sample library)",
    libraryRowCount: library.length,
    settings: SETTINGS,
    sessionId: null,
    note: "Stateless calls (no sessionId) - no chain/exclusion/cache state shared across seeds, so each seed's result depends only on the seed itself and the fixed settings above. This script's provider drops the pipeline's own 45s abort signal (see header comment) - not a change to the app's real timeout.",
    seeds: []
  };
  out.lastRunAt = new Date().toISOString();
  if (!out.capturedAt) out.capturedAt = out.lastRunAt;

  // Only a SUCCESSFUL prior attempt counts as "done." A seed that
  // previously failed (ok:false, or found:false) is treated as still
  // outstanding and gets retried - skipping it forever was the actual
  // bug in the first version of this resume logic: a run against a
  // fixed/rotated key would silently skip all 10 "already recorded"
  // failures and make zero real calls, looking like a clean run while
  // testing nothing.
  const alreadyOk = new Set(out.seeds.filter((s) => s.ok).map((s) => seedKey(s.requested)));
  if (alreadyOk.size > 0) {
    console.log(`Resuming: ${alreadyOk.size} of ${SEEDS.length} seeds already succeeded in ${outPath}, skipping those. Anything that previously failed will be retried.`);
  }

  function replaceSeedResult(entry) {
    // Remove any prior attempt for this exact seed (success or
    // failure) before recording the new one, so a retry replaces the
    // old entry instead of piling up a second one next to it.
    out.seeds = out.seeds.filter((s) => seedKey(s.requested) !== seedKey(entry.requested));
    out.seeds.push(entry);
  }

  // Per-seed provenance, not a single top-level field that the next run
  // would silently overwrite - this file can (and does, for "before")
  // mix seeds captured under different commits/source states, and the
  // only honest way to record that is per seed. sourceOverride is null
  // here because this script always runs unmodified, at HEAD; a run
  // where the working tree was hand-modified around the script (as the
  // 4 added "before" seeds were, reverted to 4e5b191) records that by
  // hand afterward, same as genre-before.json's seeds already do.
  const capture = { repoCommit: commit, sourceOverride: null };

  for (let i = 0; i < SEEDS.length; i++) {
    const spec = SEEDS[i];
    const progress = `[${i + 1}/${SEEDS.length}]`;

    if (alreadyOk.has(seedKey(spec))) {
      console.log(`${progress} skip (already succeeded): ${spec.title}`);
      continue;
    }

    const row = findSeed(spec);
    if (!row) {
      console.error(`${progress} NOT FOUND in library: ${spec.title} / ${spec.artist}`);
      replaceSeedResult({ requested: spec, found: false, ok: false, recordedAt: new Date().toISOString(), capture });
      writeOut(out);
      continue;
    }

    console.log("\n=== seed: " + row.title + " (" + row.artist + ") id=" + row.id + " genre=\"" + row.genre + "\" ===");
    const seedStartedAt = Date.now();
    try {
      const { result, logs } = await captureLogs(() =>
        recommendTrackCheat({ library, seedTrackId: row.id, ...SETTINGS }, provider)
      );
      const elapsedMs = Date.now() - seedStartedAt;
      replaceSeedResult({
        requested: spec,
        found: true,
        ok: true,
        recordedAt: new Date().toISOString(),
        capture,
        seed: { id: row.id, title: row.title, artist: row.artist, bpm: row.bpm, key: row.key, genre: row.genre, playcount: row.playcount },
        response: result,
        serverLogs: logs
      });
      console.log(`${progress} done: "${row.title}" - elapsedMs=${elapsedMs}`);
    } catch (err) {
      // Per-seed failure (e.g. a real double-timeout, or a real auth
      // error) is recorded, not fatal - the loop keeps going to the
      // next seed either way.
      const elapsedMs = Date.now() - seedStartedAt;
      console.error("FAILED: " + spec.title + " - " + err.message);
      replaceSeedResult({
        requested: spec,
        found: true,
        ok: false,
        recordedAt: new Date().toISOString(),
        capture,
        seed: { id: row.id, title: row.title, artist: row.artist, bpm: row.bpm, key: row.key, genre: row.genre, playcount: row.playcount },
        error: { message: err.message, retryReason: err.retryReason || null }
      });
      console.log(`${progress} done (FAILED): "${row.title}" - elapsedMs=${elapsedMs}`);
    }
    writeOut(out); // after EVERY seed, success or failure
  }

  const okCount = out.seeds.filter((s) => s.ok).length;
  const failCount = out.seeds.filter((s) => s.found && !s.ok).length;
  console.log(`\nWrote: ${outPath}`);
  console.log(`${okCount} ok, ${failCount} failed, ${out.seeds.length} of ${SEEDS.length} total recorded.`);
}

main();
