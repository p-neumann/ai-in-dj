// Real bug found during the artist-match-order audit, 2026-12-11
// (Ranjish, apps/server/manual-test/auditArtistSplit.mjs): a leading
// bracketed BPM-transition tag like "(112-128)" - routinely present in
// this library's filenames, which is what getDisplayName actually
// returns for ~99.99% of real tracks - word-boundary-matches the
// literal ARTIST_GENRE_MAP key "112" (the R&B group). Measured against
// the real 38,486-track library: 42 tracks word-boundary-match "112";
// 21 of them are genuinely about the group, 21 are false positives
// purely from a BPM-pair prefix like "(112-128)" or "(070-112)" - e.g.
// "(112-118) Cedric Gervais" (an EDM DJ, no connection to the group)
// was getting tagged r&b from the bracketed numbers alone.
//
// Fix: strip a leading "(nnn-nnn)" prefix before any matching, exact
// or substring. One regex, applied once, before the rest of
// inferGenreLocal ever sees the string.

import { test } from "node:test";
import assert from "node:assert/strict";
import { inferGenreLocal } from "../src/engine/artistLookup.js";

test("BPM-prefix false positive eliminated: an EDM DJ's name is not mistaken for the group 112", () => {
  assert.equal(inferGenreLocal("(112-118) Cedric Gervais - some house track"), "", "Cedric Gervais isn't in ARTIST_GENRE_MAP at all; the bracketed BPM numbers must not accidentally match the key '112'");
});

test("BPM-prefix false positive eliminated: prefix on either side of the artist name", () => {
  assert.equal(inferGenreLocal("(128-112) Gregor Salto - some track"), "");
  assert.equal(inferGenreLocal("(112-128) Showtek - some track"), "");
});

test("genuine group 112 match still works, with or without a BPM prefix", () => {
  assert.equal(inferGenreLocal("112 - Peaches And Cream"), "r&b");
  assert.equal(inferGenreLocal("(089-095) 112 - Peaches And Cream (Transition)"), "r&b", "a real BPM prefix in front of the real group 112 must still resolve correctly");
});

test("BPM prefix stripped before the whole-string exact-match check too, not just the splitting step", () => {
  // Blackstreet's own name is an exact dictionary key - the prefix must
  // not block that exact hit and send it down the splitting path
  // instead (it has no delimiter, so it wouldn't actually break here,
  // but the exact-match branch should still be the one that fires).
  assert.equal(inferGenreLocal("(089-100) Blackstreet - No Diggity (The Goodfellas)(Twerk Transition)"), "r&b");
});

test("prefix regex only strips a real BPM-pair shape - does not eat real artist text that happens to start with digits or parens", () => {
  // Decimal BPM values are real in this library (e.g. "103.5") - the
  // regex allows an optional decimal on either number.
  assert.equal(inferGenreLocal("(084-103.5) Chris Brown & Lil Wayne vs Daft Punk - I Can Transform Ya"), "r&b", "Chris Brown is first-billed after stripping the decimal-BPM prefix");
});
