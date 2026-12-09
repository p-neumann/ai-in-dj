// R13, items A+C (CLAUDE2.md, 2026-12-10). The cache-fallback branch
// checked `cachedFallback.length` (the PRE-filter count) before
// filtering by current library membership/exclusions - so a cache
// entry that existed but had everything filtered out still set
// `cached: true` with `results: []`, a misleading "success" with
// nothing in it. Mike's source has no equivalent risk because it never
// filters the cache fallback at all (confirmed directly, lines
// 3623-3630) - this gap is entirely in checks our own port added for
// CLAUDE.md 4.7, not inherited from him.
//
// Fix (Ranjish's call, 2026-12-10, option A+C, not B): check emptiness
// AFTER filtering. If nothing survives, fall through to a real,
// specific error instead of a hollow "success" - never drop the
// exclusion re-check just to have something to show (that was option
// B, explicitly rejected: "a no-repeat promise that quietly breaks on
// failure is worse than no promise").
//
// Updated 2026-12-10 (R13 option 2): the cache-fallback filter no
// longer checks shownNamesCapped/the client-supplied `exclude` param
// (see trackCheatCachedFallback.test.js for why) - only downvoted
// names and library membership still gate it. This test now forces
// exhaustion via a real downvote on BOTH cached tracks, not `exclude`,
// since `exclude` no longer has any effect on this path at all.

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.js";
import { getSession, _resetAllSessionsForTests } from "../src/session/sessionStore.js";
import { createSession, sendEventOk, recommend, DEV_TOKEN } from "./helpers.js";

beforeEach(() => {
  _resetAllSessionsForTests();
});

const alwaysFailsProvider = {
  kind: "mock",
  async call() {
    throw new Error("Simulated live AI failure - cache fallback should trigger");
  }
};

function library() {
  return [
    { id: "seed", artist: "Seed Artist", title: "Seed Song", bpm: "120", key: "8A", genre: "house", year: "2020", playcount: "5" },
    { id: "familiar", artist: "Pop Star", title: "Big Hit", bpm: "121", key: "8A", genre: "house", year: "2019", playcount: "50" },
    { id: "fresh", artist: "Deep Cut Artist", title: "Rare Gem", bpm: "119", key: "8A", genre: "house", year: "2021", playcount: "0" }
  ];
}

test("cached fallback: a cache entry that exists but is fully excluded must NOT report cached:true with an empty batch", async () => {
  const app = buildApp({ devTokens: [DEV_TOKEN], provider: alwaysFailsProvider });
  const session = await createSession(app);
  const lib = library();

  await sendEventOk(app, session.sessionId, { type: "seedDropped", trackId: "seed", origin: "external", clientSeq: 1 });

  const liveSession = getSession(session.sessionId);
  liveSession.cache.set("seed|v0|e0", [
    { trackId: "familiar", name: "Pop Star - Big Hit", bpm: 121, key: "8A", camp: null, lane: null, crossoverGenre: null },
    { trackId: "fresh", name: "Deep Cut Artist - Rare Gem", bpm: 119, key: "8A", camp: null, lane: null, crossoverGenre: null }
  ]);

  // Both cached tracks downvoted for real - the cache entry exists and
  // is non-empty, but nothing in it survives the current exclusion set.
  await sendEventOk(app, session.sessionId, { type: "vote", trackId: "familiar", value: "down", clientSeq: 2 });
  await sendEventOk(app, session.sessionId, { type: "vote", trackId: "fresh", value: "down", clientSeq: 3 });

  const res = await recommend(app, {
    library: lib, seedTrackId: "seed", vibe: 0, energy: 0, playCountMode: "mix",
    sessionId: session.sessionId, clientSeq: 4
  });

  assert.notEqual(res.statusCode, 200, "must not report success - the cache had nothing usable after filtering");
  const body = res.json();
  assert.equal(body.ok, false);
  assert.equal(body.error.code, "CACHED_FALLBACK_EXHAUSTED");
  assert.equal(
    body.error.message,
    "⚠ Live fetch failed, and everything cached for this seed has already shown up tonight - try a different seed or vibe."
  );
});
