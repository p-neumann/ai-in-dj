// Phase 5, step 5 piece 2 - the Library screen's client-side search. Pure
// function, no React/DOM needed to test it.

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { filterTracks } = require("../src/renderer/src/library/filterTracks.ts");

function track(overrides) {
  return { id: 1, displayName: "", artist: "", title: "", bpm: 0, key: "", genre: "", year: 0, playcount: null, ...overrides };
}

test("filterTracks: an empty search returns everything, unfiltered", () => {
  const tracks = [track({ id: 1, displayName: "A" }), track({ id: 2, displayName: "B" })];
  assert.deepEqual(filterTracks(tracks, ""), tracks);
  assert.deepEqual(filterTracks(tracks, "   "), tracks);
});

test("filterTracks: matches a substring in displayName, case-insensitively", () => {
  const tracks = [track({ id: 1, displayName: "Daft Punk - One More Time" }), track({ id: 2, displayName: "Unrelated" })];
  const result = filterTracks(tracks, "DAFT");
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 1);
});

test("filterTracks: also matches artist and title, not just displayName", () => {
  const byArtist = track({ id: 1, displayName: "something.mp3", artist: "Daft Punk", title: "Song" });
  const byTitle = track({ id: 2, displayName: "something-else.mp3", artist: "Other", title: "Punk Rock Anthem" });
  const noMatch = track({ id: 3, displayName: "x", artist: "y", title: "z" });

  assert.deepEqual(filterTracks([byArtist, byTitle, noMatch], "punk").map((t) => t.id), [1, 2]);
});

test("filterTracks: no match returns an empty list, not an error or the full list", () => {
  const tracks = [track({ id: 1, displayName: "Song" })];
  assert.deepEqual(filterTracks(tracks, "zzz-not-present"), []);
});

// Phase 5, Library fuzzy/typo search (CLAUDE2.md). Source lines 1933-1955:
// exact substring first; a fuzzy word-fallback only when exact finds
// NOTHING. Mike's own dated example (v1.0.22014, 9/11/26): "booty wurk"
// never matches a track titled "Booty Work" with plain substring search.

test("filterTracks: a real misspelling that fails exact substring search still finds the track, via the fuzzy fallback", () => {
  const tracks = [track({ id: 1, displayName: "Booty Work (Clean)" }), track({ id: 2, displayName: "Unrelated Song" })];
  // "wurk" never appears literally in "Work" - exact substring search
  // (the only thing filterTracks does today) returns nothing.
  const result = filterTracks(tracks, "booty wurk");
  assert.deepEqual(result.map((t) => t.id), [1]);
});

test("filterTracks: exact substring matches win outright - fuzzy never runs, never adds extra rows, when exact already found something", () => {
  const tracks = [
    track({ id: 1, displayName: "Booty Work (Clean)" }),
    track({ id: 2, displayName: "Booty Wurk (Explicit)" }) // a second REAL track, exact substring match on "wurk"
  ];
  // "wurk" exact-matches track 2 directly - track 1 ("Work") must NOT
  // also appear via the fuzzy fallback once exact already found something.
  const result = filterTracks(tracks, "wurk");
  assert.deepEqual(result.map((t) => t.id), [2]);
});

test("filterTracks: fuzzy fallback requires EVERY query word to match something - a query with one real word and one nonsense word finds nothing", () => {
  const tracks = [track({ id: 1, displayName: "Booty Work (Clean)" })];
  const result = filterTracks(tracks, "booty zzxxqqww");
  assert.deepEqual(result, []);
});

test("filterTracks: fuzzy fallback also checks artist and title, not just displayName", () => {
  const byArtist = track({ id: 1, displayName: "something.mp3", artist: "Daft Punk", title: "Song" });
  const byTitle = track({ id: 2, displayName: "something-else.mp3", artist: "Other", title: "Booty Work" });
  // "Daft Pumk" and "Booty Wurk" are single-letter-substitution typos of
  // real words that only appear in artist/title, never in displayName -
  // exact substring search (which checks all three fields already)
  // still finds nothing.
  assert.deepEqual(filterTracks([byArtist, byTitle], "daft pumk").map((t) => t.id), [1]);
  assert.deepEqual(filterTracks([byArtist, byTitle], "booty wurk").map((t) => t.id), [2]);
});

test("filterTracks: a query with no real words (too short/nonsense) returns empty, not the whole library", () => {
  const tracks = [track({ id: 1, displayName: "Booty Work" })];
  assert.deepEqual(filterTracks(tracks, "z q"), []);
});
