// Proves Requirement 1 from design review (2026-12-11): reordering
// ARTIST_GENRE_MAP must not change a single result. This is not
// asserted, it's run - the real inferGenreLocal is called against a
// MONKEY-PATCHED copy of ARTIST_GENRE_MAP with its keys re-inserted in
// shuffled order, across every real artist field in the full
// 38,486-track library, and the result is compared byte-for-byte
// against the unshuffled baseline.
//
// Reproduces, against the real fixed code, the same proof done by hand
// during design review (apps/server/manual-test/auditArtistSplit.mjs):
// the OLD code changed 1,367-1,505 of 38,347 real tracks' inferred
// genre on every one of 5 random shuffles. This test asserts 0, every
// time, against the actual shipped function - and also demonstrates
// the OLD behavior really was order-dependent, by running the
// unfixed algorithm (reproduced inline, not reimported, since the fix
// already replaced it) through the same shuffles.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseCSV } from "../src/engine/parsing.js";
import { getDisplayName, getArtistTitle } from "../src/engine/trackNames.js";
import { inferGenreLocal, ARTIST_GENRE_MAP } from "../src/engine/artistLookup.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CRATES_CSV_PATH = join(__dirname, "..", "..", "..", "Crates.csv");

function seededShuffle(arr, seed) {
  const a = arr.slice();
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildRealArtistFields() {
  const rows = parseCSV(readFileSync(CRATES_CSV_PATH, "utf8"));
  const fields = [];
  for (const row of rows) {
    const name = getDisplayName(row);
    const artist = getArtistTitle(name).artist;
    if (artist) fields.push(`${artist} - placeholder title`);
  }
  return fields;
}

// Reproduces the OLD (pre-fix) algorithm exactly, for the "proves the
// old one really was broken" half of this test. Not reimported from
// anywhere - artistLookup.js no longer contains this logic.
function oldBuggyMatch(rawArtist, mapInThisOrder) {
  const artist = (rawArtist || "").toLowerCase().trim();
  if (!artist) return null;
  if (mapInThisOrder[artist] !== undefined) return mapInThisOrder[artist];
  function isLetterOrDigit(ch) { return ch !== undefined && /[a-z0-9]/.test(ch); }
  function hasWordBoundaryMatch(haystack, needle) {
    const idx = haystack.indexOf(needle);
    if (idx === -1) return false;
    const before = idx > 0 ? haystack[idx - 1] : undefined;
    const after = idx + needle.length < haystack.length ? haystack[idx + needle.length] : undefined;
    return !isLetterOrDigit(before) && !isLetterOrDigit(after);
  }
  for (const key of Object.keys(mapInThisOrder)) {
    if (hasWordBoundaryMatch(artist, key)) return mapInThisOrder[key];
    if (key.indexOf(artist) !== -1) return mapInThisOrder[key];
  }
  return null;
}

test("the OLD algorithm (reproduced here, no longer shipped) really was order-dependent - sanity check on the test itself", () => {
  const fields = buildRealArtistFields();
  const originalOrder = Object.keys(ARTIST_GENRE_MAP);
  const baseline = fields.map((f) => oldBuggyMatch(getArtistTitle(f).artist, ARTIST_GENRE_MAP));

  let anyShuffleChangedSomething = false;
  for (let seed = 1; seed <= 3; seed++) {
    const shuffledKeys = seededShuffle(originalOrder, seed * 7919);
    const shuffledMap = {};
    for (const k of shuffledKeys) shuffledMap[k] = ARTIST_GENRE_MAP[k];
    const result = fields.map((f) => oldBuggyMatch(getArtistTitle(f).artist, shuffledMap));
    const diffs = result.filter((r, i) => r !== baseline[i]).length;
    if (diffs > 0) anyShuffleChangedSomething = true;
  }
  assert.ok(anyShuffleChangedSomething, "expected the old algorithm to be order-dependent against the real library - if this fails, the test fixture itself is wrong, not the fix");
});

test("the FIXED inferGenreLocal is order-independent: shuffling ARTIST_GENRE_MAP's key order changes 0 results across the real 38,486-track library", () => {
  const fields = buildRealArtistFields();
  const baseline = fields.map((f) => inferGenreLocal(f));

  const originalEntries = Object.entries(ARTIST_GENRE_MAP);
  const originalKeys = Object.keys(ARTIST_GENRE_MAP);

  for (let seed = 1; seed <= 5; seed++) {
    const shuffledKeys = seededShuffle(originalKeys, seed * 7919);

    // Rebuild the exported object in-place with keys re-inserted in
    // shuffled order - inferGenreLocal reads the live export via
    // `for (var key in ARTIST_GENRE_MAP)`, so this actually changes
    // the iteration order the real function sees.
    for (const k of originalKeys) delete ARTIST_GENRE_MAP[k];
    for (const k of shuffledKeys) ARTIST_GENRE_MAP[k] = Object.fromEntries(originalEntries)[k];

    const shuffledResult = fields.map((f) => inferGenreLocal(f));
    const diffs = shuffledResult.reduce((count, r, i) => (r !== baseline[i] ? count + 1 : count), 0);
    assert.equal(diffs, 0, `shuffle seed ${seed}: expected 0 result changes, got ${diffs}`);
  }

  // Restore original order so other tests in this process aren't
  // affected by the live mutation above.
  for (const k of Object.keys(ARTIST_GENRE_MAP)) delete ARTIST_GENRE_MAP[k];
  for (const [k, v] of originalEntries) ARTIST_GENRE_MAP[k] = v;
});
