// Phase 5, step 5 piece 6 - the full plain-text Playlist Cheat flow.

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { matchPlaylistFromPlainText } = require("../src/renderer/src/playlistCheat/matchPlaylist.ts");

function track(overrides) {
  return { id: 1, displayName: "", artist: "", title: "", bpm: 0, key: "", genre: "", year: 0, playcount: null, ...overrides };
}

test("matchPlaylistFromPlainText: end to end, one song, one match", () => {
  const lib = [track({ id: 1, displayName: "Beyonce - Crazy In Love", artist: "Beyonce" })];
  const results = matchPlaylistFromPlainText("Beyonce - Crazy In Love", lib, 1);
  assert.equal(results.length, 1);
  assert.equal(results[0].sourceArtist, "Beyonce");
  assert.equal(results[0].sourceName, "Crazy In Love");
  assert.equal(results[0].matches.length, 1);
  assert.equal(results[0].matches[0].id, 1);
});

test("matchPlaylistFromPlainText: a song with no library match returns zero matches, not an error", () => {
  const results = matchPlaylistFromPlainText("Nobody - Nothing Like This", [], 3);
  assert.equal(results.length, 1);
  assert.equal(results[0].matches.length, 0);
});

test("matchPlaylistFromPlainText: requesting more versions than exist returns all of them, no padding", () => {
  const lib = [track({ id: 1, displayName: "Beyonce - Crazy In Love (Clean)", artist: "Beyonce" })];
  const results = matchPlaylistFromPlainText("Beyonce - Crazy In Love", lib, 5);
  assert.equal(results[0].matches.length, 1);
});

test("matchPlaylistFromPlainText: multiple playlist lines each get their own result", () => {
  const lib = [
    track({ id: 1, displayName: "Beyonce - Crazy In Love", artist: "Beyonce" }),
    track({ id: 2, displayName: "Blackstreet - No Diggity", artist: "Blackstreet" })
  ];
  const results = matchPlaylistFromPlainText("Beyonce - Crazy In Love\nBlackstreet - No Diggity", lib, 1);
  assert.equal(results.length, 2);
  assert.equal(results[0].matches[0].id, 1);
  assert.equal(results[1].matches[0].id, 2);
});

// Step 2a (CLAUDE2.md): source's pickWithSessionVariety (line 4758)
// shuffles the candidate pool before picking - "shuffle the candidate
// pool first (so ties broken by the stable sort differ every run)"
// (source line 4751-4753 comment). Our port never had this wired in;
// without it, building the identical playlist twice always returned
// the identical pick, every time (localDiversePick is fully
// deterministic on its own - same comment, lines 4746-4748).
test("matchPlaylistFromPlainText: building the same playlist twice can give different default picks (the missing shuffle, source line 1929/4758)", () => {
  const lib = [
    track({ id: 1, displayName: "Artist - Song (Mix A)", artist: "Artist" }),
    track({ id: 2, displayName: "Artist - Song (Mix B)", artist: "Artist" }),
    track({ id: 3, displayName: "Artist - Song (Mix C)", artist: "Artist" }),
    track({ id: 4, displayName: "Artist - Song (Mix D)", artist: "Artist" })
  ];
  // All four are real, distinct candidates for the same source line
  // (same title core, same artist) with EQUAL remix priority (none of
  // them contain a REMIX_KEYWORDS_ORDERED keyword) - a pure tie, so the
  // only thing that can determine which one gets picked first is
  // whether the pool was shuffled beforehand.
  const picks = new Set();
  for (let i = 0; i < 30; i++) {
    const results = matchPlaylistFromPlainText("Artist - Song", lib, 1);
    picks.add(results[0].matches[0].id);
  }
  assert.ok(picks.size > 1, `expected more than one distinct default pick across 30 runs (real variety), got ${picks.size} - ${JSON.stringify([...picks])}`);
});

// Step 2b (CLAUDE2.md): source's pickWithSessionVariety (line 4759)
// excludes anything already shown for this exact source track this
// session, before picking. Our port never threaded shownTracks through
// matchPlaylistFromPlainText at all until this step - passing one in
// had zero effect, so a candidate already "shown" could still be
// picked again on the very next build.
test("matchPlaylistFromPlainText: a candidate already recorded as shown is excluded from the next build, when a fresh option exists (step 2b, the actual no-repeat rule)", () => {
  const lib = [
    track({ id: 1, displayName: "Artist - Song (Mix A)", artist: "Artist" }),
    track({ id: 2, displayName: "Artist - Song (Mix B)", artist: "Artist" })
  ];
  // Mix A is pre-marked shown via the real srcKey format ("pl:" +
  // artist|name) - exactly what the screen would have recorded after
  // an earlier build picked it.
  const shownTracks = { "pl:Artist|Song": { "Artist - Song (Mix A)": true } };
  // 30 runs: with the real fix, every single run must land on Mix B
  // (the one fresh option) - with shuffle active but only one fresh
  // candidate, there is nothing left to randomize between.
  for (let i = 0; i < 30; i++) {
    const results = matchPlaylistFromPlainText("Artist - Song", lib, 1, "", shownTracks);
    assert.equal(results[0].matches[0].id, 2, "Mix A was already shown - every run must pick Mix B, never Mix A again");
  }
});

// Step 2b: the shortfall case, source line 4760 - "if we've exhausted
// fresh options, fall back to full (shuffled) pool rather than come up
// short." Decided (Ranjish, 2026-12-09): port his actual choice.
test("matchPlaylistFromPlainText: when every candidate has already been shown, still returns a full pick (repeats allowed), never fewer than requested", () => {
  const lib = [
    track({ id: 1, displayName: "Artist - Song (Mix A)", artist: "Artist" }),
    track({ id: 2, displayName: "Artist - Song (Mix B)", artist: "Artist" })
  ];
  const shownTracks = {
    "pl:Artist|Song": { "Artist - Song (Mix A)": true, "Artist - Song (Mix B)": true }
  };
  for (let i = 0; i < 10; i++) {
    const results = matchPlaylistFromPlainText("Artist - Song", lib, 1, "", shownTracks);
    assert.equal(results[0].matches.length, 1, "both candidates already shown - must still return 1 pick, not 0");
    assert.ok([1, 2].includes(results[0].matches[0].id));
  }
});
