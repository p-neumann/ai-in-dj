// Step 2b (CLAUDE2.md) - the exclusion half of source's
// pickWithSessionVariety, as pure, directly-testable functions
// (no shuffle/randomness in here - that's step 2a, already in
// matchPlaylist.ts).

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { pickWithSessionVariety, srcKeyFor, CRATE_STALE_CAP } = require("../src/renderer/src/playlistCheat/pickWithSessionVariety.ts");

function track(id, displayName) {
  return { id, displayName };
}

test("srcKeyFor: matches source's own key format (keyPrefix + artist|name, truncated to 120 chars)", () => {
  assert.equal(srcKeyFor("Beyonce", "Crazy In Love"), "pl:Beyonce|Crazy In Love");
  assert.equal(srcKeyFor("", "No Artist Given"), "pl:|No Artist Given");
});

test("pickWithSessionVariety: with an empty shown set, nothing is excluded", () => {
  const cands = [track(1, "Song (Mix A)"), track(2, "Song (Mix B)")];
  const { picks } = pickWithSessionVariety(cands, 1, {});
  assert.equal(picks.length, 1);
  assert.ok([1, 2].includes(picks[0].id));
});

test("pickWithSessionVariety: a candidate already in the shown set is excluded when enough fresh ones remain", () => {
  const cands = [track(1, "Song (Mix A)"), track(2, "Song (Mix B)")];
  const shownSet = { "Song (Mix A)": true };
  const { picks } = pickWithSessionVariety(cands, 1, shownSet);
  assert.equal(picks.length, 1);
  assert.equal(picks[0].id, 2, "the only fresh candidate left must be the one picked");
});

test("pickWithSessionVariety: shortfall - when fresh options run out, falls back to the FULL pool (repeats allowed), never returns fewer than requested", () => {
  const cands = [track(1, "Song (Mix A)"), track(2, "Song (Mix B)")];
  const shownSet = { "Song (Mix A)": true, "Song (Mix B)": true }; // both already shown
  const { picks } = pickWithSessionVariety(cands, 1, shownSet);
  assert.equal(picks.length, 1, "must still return 1 pick, not 0 - repeats over shortfall, matching source's own comment");
  assert.ok([1, 2].includes(picks[0].id));
});

test("pickWithSessionVariety: records every pick into the returned shown set", () => {
  const cands = [track(1, "Song (Mix A)"), track(2, "Song (Mix B)"), track(3, "Song (Mix C)")];
  const { updatedShownSet } = pickWithSessionVariety(cands, 2, {});
  assert.equal(Object.keys(updatedShownSet).length, 2);
});

test("pickWithSessionVariety: shown entries accumulate across repeated calls using the returned shown set as the next input", () => {
  const cands = [track(1, "Song (Mix A)"), track(2, "Song (Mix B)"), track(3, "Song (Mix C)")];
  let shownSet = {};
  const seenIds = new Set();
  for (let i = 0; i < 3; i++) {
    const { picks, updatedShownSet } = pickWithSessionVariety(cands, 1, shownSet);
    seenIds.add(picks[0].id);
    shownSet = updatedShownSet;
  }
  // 3 candidates, 1 pick at a time, exclusion active each round - all
  // 3 distinct candidates must have been shown across 3 rounds (round
  // 3 has exactly 1 fresh option left, so it's forced, not lucky).
  assert.equal(seenIds.size, 3);
});

test(`pickWithSessionVariety: resets a song's shown set once it hits CRATE_STALE_CAP (${CRATE_STALE_CAP}) entries, scoped to that song only`, () => {
  const bigShownSet = {};
  for (let i = 0; i < CRATE_STALE_CAP; i++) bigShownSet["Old Track " + i] = true;
  const cands = [track(1, "Song (Mix A)")];
  const { updatedShownSet } = pickWithSessionVariety(cands, 1, bigShownSet);
  assert.deepEqual(updatedShownSet, { "Song (Mix A)": true }, "the 100 old entries must be wiped, not accumulated to 101");
});

test("pickWithSessionVariety: the stale-cap reset for one song never touches another song's shown set", () => {
  const cands1 = [track(1, "Song One (Mix A)")];
  const cands2 = [track(2, "Song Two (Mix A)")];
  const shownForSong1 = {};
  for (let i = 0; i < CRATE_STALE_CAP; i++) shownForSong1["Old " + i] = true;
  const result1 = pickWithSessionVariety(cands1, 1, shownForSong1);
  const shownForSong2 = { "Some Other Track": true };
  const result2 = pickWithSessionVariety(cands2, 1, shownForSong2);
  assert.deepEqual(result1.updatedShownSet, { "Song One (Mix A)": true });
  assert.deepEqual(result2.updatedShownSet, { "Some Other Track": true, "Song Two (Mix A)": true });
});
