// Fixes a real bug found while auditing ARTIST_GENRE_MAP for the
// genre-work before/after comparison (Ranjish, 2026-12-10):
// inferGenreLocal's forward match (artist.indexOf(key)) has no word-
// boundary check, so a short key can match as a fragment of an
// unrelated word - "eve" inside "steve r vid edit", "chic" inside
// "chicago", "joe" inside "billy joel". Audited against the real
// library (417 keys x 17,924 real artist strings): 38 keys, 649
// forward false-positive pairs, "eve" alone responsible for 274.
//
// Reverse direction (key.indexOf(artist)) is NOT touched here. The
// proposed 80%-length-ratio rule was checked against all 116 real
// reverse pairs first (manual-test/auditArtistMap.mjs) and does not
// hold cleanly: it correctly removes 107 junk pairs, but it ALSO
// removes a real, legitimate match - "chainsmoker" (11 chars) against
// the key "the chainsmokers" (16 chars) is only a 0.688 ratio, below
// the 0.8 bar, so a real artist would silently lose its genre. Per
// instruction, fixing forward only this commit; reverse stays exactly
// as it is, a separate decision.

import { test } from "node:test";
import assert from "node:assert/strict";
import { inferGenreLocal } from "../src/engine/artistLookup.js";

// The three "BEFORE THE FIX" cases (eve/steve, chic/Chicago, joe/Billy
// Joel) that used to live here, asserting the OLD buggy return values,
// were run once against the unmodified code to prove the bug (7 pass /
// 3 fail - the fail being these three, as expected before a fix
// exists) and are not kept as permanent tests, since they'd fail
// forever once the fix landed. That before-run is recorded in the
// commit history. What remains below is the permanent regression
// guard: the fixed behavior, plus every legitimate match that must
// keep working.

// --- After the fix, these three must come back empty (no false match) ---

test("AFTER THE FIX: the same edit credit no longer matches 'eve'", () => {
  const result = inferGenreLocal("Drew Pierce | Steve R Vid Edit - Some Song");
  assert.equal(result, "", "the DJ edit credit text must not match 'eve' as a mid-word fragment");
});

test("AFTER THE FIX: Chicago no longer matches 'chic'", () => {
  assert.equal(inferGenreLocal("Chicago - Some Song"), "");
});

test("AFTER THE FIX: Billy Joel no longer matches 'joe'", () => {
  assert.equal(inferGenreLocal("Billy Joel - Some Song"), "");
});

// --- Legitimate forward matches must still work - collaborator
// credits are real, common, and necessary ---

test("legitimate forward match still works: a real collab credit still finds Blackstreet", () => {
  const result = inferGenreLocal("Blackstreet Ft Dr Dre And Queen Pen - No Diggity");
  assert.equal(result, "r&b", "a key legitimately embedded in a longer, real collaborator credit must still match");
});

test("legitimate forward match still works: exact artist name, no collaborators", () => {
  assert.equal(inferGenreLocal("Eve - Let Me Blow Ya Mind"), "hip hop", "the real artist Eve, standing alone, must still match correctly");
});

test("legitimate forward match still works: a real artist name at the start of a longer credit string", () => {
  assert.equal(inferGenreLocal("Madonna vs Jimmy Fallon - Like A Prayer"), "pop");
});

// --- Reverse direction: unchanged, on purpose - all 6 real spelling
// variants found in the audit must keep working exactly as before ---

test("reverse direction unchanged: all 6 real spelling/pluralization variants still match", () => {
  const cases = [
    ["Britney Spear - Oops", "pop"],
    ["The Rolling Stone - Paint It Black", "rock"],
    ["Imagine Dragon - Radioactive", "rock"],
    ["Red Hot Chili Pepper - Californication", "rock"],
    ["Missy Elliot - Work It", "hip hop"],
    // Real audited case: the CSV's own artist field is "chainsmoker",
    // no "the" - using that exact string, not an easier variant.
    ["Chainsmoker - Closer", "edm"]
  ];
  for (const [name, expectedGenre] of cases) {
    assert.equal(inferGenreLocal(name), expectedGenre, `expected "${name}" to still resolve via the unchanged reverse direction`);
  }
});
