// Mike's genre-work approval, 2026-12-09 email, three changes built as
// one piece:
//   1. The two-layer ORIGINAL GENRE sentence (his exact wording, email
//      2026-12-08).
//   2. Scaled by vibe: full at any negative vibe, softened at vibe 0
//      (Ranjish's own wording, not Mike's - flagged in CLAUDE2.md,
//      pending his confirmation alongside the before/after results),
//      dropped entirely at any positive vibe.
//   3. One always-on line telling the model not to trust the library's
//      own genre column - absorbs and replaces the old vibe===-8-only
//      "no genre tag" line, which only covered missing tags, not wrong
//      ones, and only at the single strictest vibe notch.
//
// The gate ("only when it actually adds something," Mike's own
// condition): the line never appears at all if the seed's artist isn't
// in the local genre map, or if the file's own tag already says the
// mapped genre - the app must behave exactly as it does today in
// either case.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSys } from "../src/engine/promptBuilder.js";
import { recommendTrackCheat } from "../src/routes/trackCheat.js";
import { createMockProvider } from "../src/providers/mockProvider.js";

const FULL_SENTENCE =
  "ORIGINAL GENRE: this seed's underlying song is r&b, independent of the currently-tagged genre and BPM above. " +
  "Use that as a taste signal - favor candidates with that same musical identity over unrelated genres - but do NOT use it to slow the tempo or energy down; " +
  "the tag and BPM above describe what's actually playing right now and must still govern pacing.";

const CENTRE_SENTENCE =
  "ORIGINAL GENRE: this seed's underlying song is r&b, independent of the currently-tagged genre and BPM above. " +
  "Use that as a mild taste signal - give slight preference to candidates with that same musical identity - but do NOT use it to slow the tempo or energy down; " +
  "the tag and BPM above describe what's actually playing right now and must still govern pacing.";

const LIBRARY_TAGS_LINE = "Genre tags in this list are often wrong, inconsistent, or missing";

// Every existing buildSys param, unchanged, so each test below is only
// ever varying vibe/seedMappedGenre/seedTag - nothing else.
function callBuildSys(vibe, seedMappedGenre, seedTag) {
  return buildSys(
    "", "", "filler div line", vibe, "r&b", "", false, "", "",
    null, "", null, null, null, "", [], null, {},
    seedMappedGenre, seedTag
  );
}

test("negative vibe, mapped genre differs from tag: the full approved sentence appears, word for word", () => {
  const sys = callBuildSys(-3, "r&b", "House");
  assert.ok(sys.includes(FULL_SENTENCE), "expected the exact approved sentence, got:\n" + sys);
});

test("vibe 0, mapped genre differs from tag: the softened sentence appears, word for word - and it is NOT the full sentence", () => {
  const sys = callBuildSys(0, "r&b", "House");
  assert.ok(sys.includes(CENTRE_SENTENCE), "expected the exact softened sentence, got:\n" + sys);
  assert.ok(!sys.includes(FULL_SENTENCE), "the full (non-softened) sentence must not also appear at vibe 0");
});

test("positive vibe: no ORIGINAL GENRE sentence at all, even though the gate would otherwise be open", () => {
  const sys = callBuildSys(1, "r&b", "House");
  assert.ok(!sys.includes("ORIGINAL GENRE"), "no ORIGINAL GENRE text of any kind should appear at a positive vibe");
});

test("gate closed: artist not in the map (mapped genre empty) - nothing added at any vibe, app behaves exactly as today", () => {
  for (const vibe of [-8, -3, 0, 3]) {
    const sys = callBuildSys(vibe, "", "House");
    assert.ok(!sys.includes("ORIGINAL GENRE"), `vibe ${vibe}: expected nothing added when the artist isn't in the map`);
  }
});

test("gate closed: the file's own tag already says the mapped genre (case-insensitive) - nothing added", () => {
  const sys = callBuildSys(-5, "r&b", "R&B");
  assert.ok(!sys.includes("ORIGINAL GENRE"), "expected nothing added when the tag already matches the mapped genre");
});

test("gate OPEN on a missing tag: this is the real motivating case (25 of 59 No Diggitys have no tag at all) - must not be confused with 'tag already correct'", () => {
  const sys = callBuildSys(-3, "r&b", "");
  assert.ok(sys.includes(FULL_SENTENCE), "an empty tag must not be treated as 'already correct' - the sentence must still appear");
});

test("item 3: the library-tags line is always present, regardless of vibe or whether the ORIGINAL GENRE gate is open", () => {
  for (const vibe of [-8, -3, 0, 3, 7]) {
    const sys = callBuildSys(vibe, "", ""); // gate closed every time (no mapped genre)
    assert.ok(sys.includes(LIBRARY_TAGS_LINE), `vibe ${vibe}: expected the library-tags line even with the ORIGINAL GENRE gate closed`);
  }
});

test("the old vibe===-8-only 'no genre tag' line is gone - absorbed, not left standing next to the new one", () => {
  const sys = callBuildSys(-8, "", "");
  assert.ok(!sys.includes("For tracks with no genre tag, infer genre from your knowledge of the artist"), "the old narrow line must be removed, not left duplicated alongside item 3's line");
});

test("end to end: a real recommendTrackCheat call for a Blackstreet seed tagged House produces the real sentence in the real system prompt sent to the provider", async () => {
  const library = [
    { id: 1, displayName: "Blackstreet - No Diggity (Twerk Transition)", artist: "Blackstreet", title: "No Diggity (Twerk Transition)", bpm: "100", key: "3M", genre: "House", year: "1996", playcount: "1" },
    { id: 2, displayName: "Some Other Artist - Some Other Song", artist: "Some Other Artist", title: "Some Other Song", bpm: "100", key: "3M", genre: "House", year: "2000", playcount: "1" }
  ];
  let capturedSystem = null;
  const capturingProvider = {
    kind: "mock",
    async call(body) {
      // A 2-track library can never return 10 results, so a negative
      // vibe always walks the full R28 fallback chain (fetch #1, then
      // #2, then #3 at a loosened vibe) - capture only the FIRST call's
      // system prompt, the one actually built for the vibe this test
      // cares about, not whatever the last fallback attempt used.
      if (capturedSystem === null) capturedSystem = body.system;
      return { content: [{ text: "[]" }] };
    }
  };
  await recommendTrackCheat({ library, seedTrackId: 1, vibe: -3, energy: 0 }, capturingProvider);
  assert.ok(capturedSystem, "expected the provider to have been called");
  assert.ok(capturedSystem.includes(FULL_SENTENCE), "expected the real sentence in the real system prompt, got:\n" + capturedSystem);
  assert.ok(capturedSystem.includes(LIBRARY_TAGS_LINE), "expected the library-tags line too");
});

test("end to end: the same seed at vibe 0 gets the softened sentence through the real pipeline, not the full one", async () => {
  const library = [
    { id: 1, displayName: "Blackstreet - No Diggity (Twerk Transition)", artist: "Blackstreet", title: "No Diggity (Twerk Transition)", bpm: "100", key: "3M", genre: "House", year: "1996", playcount: "1" },
    { id: 2, displayName: "Some Other Artist - Some Other Song", artist: "Some Other Artist", title: "Some Other Song", bpm: "100", key: "3M", genre: "House", year: "2000", playcount: "1" }
  ];
  let capturedSystem = null;
  const capturingProvider = {
    kind: "mock",
    async call(body) {
      // A 2-track library can never return 10 results, so a negative
      // vibe always walks the full R28 fallback chain (fetch #1, then
      // #2, then #3 at a loosened vibe) - capture only the FIRST call's
      // system prompt, the one actually built for the vibe this test
      // cares about, not whatever the last fallback attempt used.
      if (capturedSystem === null) capturedSystem = body.system;
      return { content: [{ text: "[]" }] };
    }
  };
  await recommendTrackCheat({ library, seedTrackId: 1, vibe: 0, energy: 0 }, capturingProvider);
  assert.ok(capturedSystem.includes(CENTRE_SENTENCE));
  assert.ok(!capturedSystem.includes(FULL_SENTENCE));
});

test("real library's actual No Diggity row used in the before-capture already matches its mapped genre - sanity check that this isn't a seed where the sentence would fire", async () => {
  // The before-capture's own seed (id/genre pulled from genre-before.json
  // in spirit, not re-read here) is tagged "R&B" - case-insensitively
  // identical to Blackstreet's mapped genre. This confirms that specific
  // seed's prompt is UNCHANGED by this work, which matters when reading
  // the after-comparison diff later.
  const library = [
    { id: 1, displayName: "No Diggity (Smassh Epic Acap Intro) (Dirty)", artist: "Blackstreet Ft  Dr Dre And Queen Pen", title: "No Diggity (Smassh Epic Acap Intro) (Dirty)", bpm: "89", key: "7M", genre: "R&B", year: "0", playcount: "13" },
    { id: 2, displayName: "Some Other Artist - Some Other Song", artist: "Some Other Artist", title: "Some Other Song", bpm: "89", key: "7M", genre: "R&B", year: "2000", playcount: "1" }
  ];
  let capturedSystem = null;
  const capturingProvider = { kind: "mock", async call(body) { capturedSystem = body.system; return { content: [{ text: "[]" }] }; } };
  await recommendTrackCheat({ library, seedTrackId: 1, vibe: -3, energy: 0 }, capturingProvider);
  assert.ok(!capturedSystem.includes("ORIGINAL GENRE"), "this specific real seed's tag already matches its mapped genre - the sentence correctly does not fire for it");
});
