// Fixes the order-dependence defect found and sized 2026-12-11 (Ranjish,
// full 38,486-track library audit against the real production input -
// getDisplayName(track), since that's what inferGenreLocal is actually
// called with, not the CSV "artist" column - see
// apps/server/manual-test/auditArtistSplit.mjs and
// phase1-audit-output.json for the full numbers).
//
// THE BUG (before this commit): inferGenreLocal scanned the WHOLE,
// unsplit artist field against all ~417 ARTIST_GENRE_MAP keys and
// returned the first one found in the map's own object-insertion
// order. For "Bad Bunny Feat. Drake" that meant Drake's genre, not
// because Drake is the guest, but because "drake" happens to be typed
// earlier in the object literal than "bad bunny". Proven, not just
// theorized: shuffling the map's key order changed 1,367-1,505 real
// tracks' inferred genre on every one of 5 random seeds tested.
// 6,584 of 38,486 real tracks resolved outside the first-billed artist.
//
// THE FIX: try the whole (BPM-prefix-stripped) string as an exact
// dictionary hit first (so a single act whose own name has a
// delimiter, e.g. "earth wind & fire", resolves before any splitting
// touches it); only on a miss, split on a collaborator delimiter and
// commit to the FIRST-BILLED segment alone, never falling through to
// a later name. Multiple keys matching one segment are resolved by
// picking the LONGEST match (ties broken alphabetically), which is
// what makes the result independent of the map's key order.

import { test } from "node:test";
import assert from "node:assert/strict";
import { inferGenreLocal } from "../src/engine/artistLookup.js";

// --- "BEFORE THE FIX" cases, run once against the unmodified code to
// prove the bug, kept here as a record (asserting the NEW, correct
// values - the git history has the old, wrong ones if anyone wants to
// re-run them against a checkout of 1f3557c). ---

test("real seed, fixed: Mia (Bad Bunny Feat. Drake) now resolves to the headliner's genre, not the guest's", () => {
  const result = inferGenreLocal("(120-097) Bad Bunny & Drake - Mia (Club Killers Transition)");
  assert.equal(result, "reggaeton", "Bad Bunny is first-billed; the old code returned hip hop (Drake's genre) purely from map insertion order");
});

test("real seed, fixed: This Is What You Came For (Calvin Harris & Rihanna) now resolves to the headliner's genre", () => {
  const result = inferGenreLocal("(070-124) Calvin Harris & Rihanna - This Is What You Came For (Davey B Transition)");
  assert.equal(result, "edm", "Calvin Harris is first-billed; the old code returned r&b (Rihanna's genre)");
});

// --- The four real wins (Mike's genre-work comparison) must not regress ---

test("four wins preserved: both No Diggity seeds (single-artist Blackstreet) unaffected", () => {
  assert.equal(inferGenreLocal("(089-100) Blackstreet - No Diggity (The Goodfellas)(Twerk Transition)"), "r&b");
  assert.equal(inferGenreLocal("Blackstreet - No Diggity [Extended]"), "r&b");
});

test("four wins preserved: Billie Jean (Michael Jackson) unaffected", () => {
  assert.equal(inferGenreLocal("Michael Jackson - Billie Jean (Angelo Ferreri Remix) (Steve R) (Clean)"), "r&b");
});

test("four wins preserved: Party Up (DMX) unaffected", () => {
  assert.equal(inferGenreLocal("(126-102) DMX - Party Up (DJ Kor Transition)"), "hip hop");
});

test("as your friend: Chris Brown is actually billed first in the real filename (not Afrojack, as the CSV artist column implies) - already correct before and after, for different reasons", () => {
  const result = inferGenreLocal("(070-128) Chris Brown & Afrojack - As Your Friend (Crooklyn Trap Transition)");
  assert.equal(result, "r&b");
});

// --- A single act whose own name contains a delimiter must resolve to
// ITSELF, never get split ---

test("own-name-has-ampersand acts resolve as themselves, never split", () => {
  assert.equal(inferGenreLocal("Earth Wind & Fire - September"), "funk");
  assert.equal(inferGenreLocal("Big & Rich - Save A Horse"), "country");
  assert.equal(inferGenreLocal("Heavy D & The Boyz - Now That We Found Love"), "hip hop");
});

// --- Edge cases named explicitly during design review ---

test("R Kelly x Jay-Z: first-billed (R Kelly) wins, same answer as before but now for a principled reason, not insertion-order luck", () => {
  assert.equal(inferGenreLocal("(067-093) R. Kelly vs Jay-Z - Ignition Fiesta"), "r&b");
});

test("Blackstreet Ft Dr Dre And Queen Pen: three-artist credit still resolves to the first-billed name", () => {
  assert.equal(inferGenreLocal("Blackstreet Ft  Dr Dre And Queen Pen - No Diggity (Smassh Epic Acap Intro)"), "r&b");
});

// --- Never falls through to a later-billed artist when the first
// segment has no map entry at all - this is the deliberate behavior
// change (R12-style: an honest "no genre" instead of a confident wrong
// one from whichever guest happens to be in the map) ---

test("no fallback to a later segment: when the first-billed artist isn't in the map, the result is empty, not the guest's genre", () => {
  // Old code: scans the whole string, "future" (hip hop) is in the map
  // and gets returned even though Ace Hood (first-billed, not in the
  // map) is the real headliner.
  const result = inferGenreLocal("(065-128) Ace Hood & Future & Rick Ross - Bugatti (KConn Transition)");
  assert.equal(result, "", "the old code wrongly returned hip hop from the guest Future; the fix refuses to guess from a later-billed name");
});

// --- Reverse-direction matching: unrestricted when nothing was split
// (preserves artistLookupWordBoundary.test.js's existing cases exactly),
// but disabled entirely on a split segment ---

test("reverse match still works, unrestricted, for a plain single-artist field (nothing was split)", () => {
  assert.equal(inferGenreLocal("Chainsmoker - Closer"), "edm", "no delimiter present - this is the untouched, pre-existing single-artist reverse-match path");
});

test("reverse match is disabled on a split segment, even though it would have found a real act", () => {
  // "Chainsmokers" (missing "The") is a real reverse match against
  // "the chainsmokers" - but only reachable here by first splitting
  // "Chainsmokers & Daya" down to "Chainsmokers". Tested against the
  // real library (manual-test/phase1-audit-output.json), unrestricted
  // reverse-on-split also let real wrong answers through for OTHER
  // artists (e.g. "Cham & Damian Marley" -> hip hop via "chamillionaire",
  // when Cham is actually dancehall) - there is no clean per-case way
  // to keep the good ones and drop the bad ones, so this deliberately
  // trades away this recovery (and others like it) for zero new wrong
  // guesses. It was already returning no genre before this fix existed.
  const result = inferGenreLocal("Chainsmokers & Daya - Dont Let Me Down (Scooter Remix)");
  assert.equal(result, "", "deliberate: no reverse matching once a segment has been split out of a multi-artist credit");
});

test("reverse match is disabled on a split segment: the length-ratio floor proposed during design review does not work, data-proven", () => {
  // "kalin" is a genuine substring of "alkaline" at ratio 0.625 -
  // HIGHER than "weeknd"/"the weeknd" at 0.600, the motivating example
  // for the ratio floor. No single ratio threshold can keep one and
  // drop the other, so reverse-on-split is disabled outright instead.
  const result = inferGenreLocal("Kalin & Myles - Trampoline (Pianopella Party Starter)");
  assert.equal(result, "", "Kalin & Myles is a pop/R&B duo; 'kalin' must not resolve via the dancehall artist Alkaline");
});

// --- BPM-prefix bug, folded in as its own fix (see
// artistLookupBpmPrefix.test.js for the dedicated test) - spot-checked
// here too since it's part of the same function ---

test("BPM-transition prefix no longer collides with the group 112", () => {
  assert.equal(inferGenreLocal("(112-118) Cedric Gervais - some house track"), "", "Cedric Gervais isn't in the map; the BPM numbers must not accidentally match the group 112's key");
});

test("BPM-transition prefix stripped, genuine single-artist reverse match still reachable underneath it", () => {
  assert.equal(inferGenreLocal("(082-125) Weeknd - Often (Deep House Transition)"), "r&b", "stripping the prefix is what exposes the clean 'weeknd' segment to the existing single-artist reverse match");
});
