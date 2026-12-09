// R13 (CLAUDE2.md): the cached-fallback mechanism itself already
// existed (sessionStore.js's session.cache, trackCheat.js's catch
// block) - this file covers item 3, the part that was still missing:
// re-running sortByKeyCompatibility and the deep play-count filter on
// the cached branch, per CLAUDE.md 4.7 ("the same preference filters
// the live path applies at that moment").
//
// Deterministic: no network, no API key. The cache is seeded directly
// via getSession rather than through a real successful first call,
// deliberately - a real first call would also add its own tracks to
// session.shownTrackIds (R12), which would then exclude those same
// tracks from any LATER call for the identical seed/vibe/energy before
// the cache fallback's own filter ever got a chance to run (a real,
// separate interaction between R12 and R13 worth knowing about, not
// something this test should get entangled in - see the note at the
// bottom of this file). Seeding the cache directly isolates exactly
// the thing under test: does the post-cache-fallback code honor the
// DJ's CURRENT preferences, not whatever was true when the cache was
// written.

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.js";
import { getSession, _resetAllSessionsForTests } from "../src/session/sessionStore.js";
import { createSession, sendEventOk, recommendOk, DEV_TOKEN } from "./helpers.js";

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
    // Shares a raw title with itself at playcount 50 - isFamiliarSongFamily
    // (FAMILIAR_PLAYCOUNT_THRESHOLD=3) must call this familiar.
    { id: "familiar", artist: "Pop Star", title: "Big Hit", bpm: "121", key: "8A", genre: "house", year: "2019", playcount: "50" },
    { id: "fresh", artist: "Deep Cut Artist", title: "Rare Gem", bpm: "119", key: "8A", genre: "house", year: "2021", playcount: "0" }
  ];
}

test("cached fallback: a familiar track from an earlier cache entry must NOT survive a 'deep'-mode request that falls back to it", async () => {
  const app = buildApp({ devTokens: [DEV_TOKEN], provider: alwaysFailsProvider });
  const session = await createSession(app);
  const lib = library();

  await sendEventOk(app, session.sessionId, { type: "seedDropped", trackId: "seed", origin: "external", clientSeq: 1 });

  // Seed the cache directly, matching the exact shape trackCheat.js's
  // own `results.map(...)` produces and the exact key format
  // (seedTrackId + "|v" + currentVibe + "|e" + energy).
  const liveSession = getSession(session.sessionId);
  liveSession.cache.set("seed|v0|e0", [
    { trackId: "familiar", name: "Pop Star - Big Hit", bpm: 121, key: "8A", camp: null, lane: null, crossoverGenre: null },
    { trackId: "fresh", name: "Deep Cut Artist - Rare Gem", bpm: 119, key: "8A", camp: null, lane: null, crossoverGenre: null }
  ]);

  // The provider always throws, so this can only succeed via the cache
  // fallback - requested with playCountMode "deep", a preference the
  // cached batch above was never filtered against.
  const result = await recommendOk(app, {
    library: lib, seedTrackId: "seed", vibe: 0, energy: 0, playCountMode: "deep",
    sessionId: session.sessionId, clientSeq: 2
  });

  assert.equal(result.cached, true, "sanity: this call must actually be served from the cache fallback");
  assert.ok(
    !result.results.some((r) => r.trackId === "familiar"),
    "a familiar track must not survive a deep-mode request just because it came from the cache"
  );
  assert.ok(result.results.some((r) => r.trackId === "fresh"), "the non-familiar cached track should still come through");
});

test("cached fallback: still returns the cached batch untouched when playCountMode is not deep (no regression for the common case)", async () => {
  const app = buildApp({ devTokens: [DEV_TOKEN], provider: alwaysFailsProvider });
  const session = await createSession(app);
  const lib = library();

  await sendEventOk(app, session.sessionId, { type: "seedDropped", trackId: "seed", origin: "external", clientSeq: 1 });

  const liveSession = getSession(session.sessionId);
  liveSession.cache.set("seed|v0|e0", [
    { trackId: "familiar", name: "Pop Star - Big Hit", bpm: 121, key: "8A", camp: null, lane: null, crossoverGenre: null },
    { trackId: "fresh", name: "Deep Cut Artist - Rare Gem", bpm: 119, key: "8A", camp: null, lane: null, crossoverGenre: null }
  ]);

  const result = await recommendOk(app, {
    library: lib, seedTrackId: "seed", vibe: 0, energy: 0, playCountMode: "mix",
    sessionId: session.sessionId, clientSeq: 2
  });

  assert.equal(result.cached, true);
  assert.equal(result.results.length, 2, "mix mode has no filter to apply - both cached tracks should still come through");
});

// R13, option 2 (CLAUDE2.md, 2026-12-10, Ranjish's call, told to Mike
// not asked): found while building the test above - a real first-call-
// succeeds-then-fails-later sequence for the IDENTICAL seedTrackId/
// vibe/energy returned an EMPTY cached fallback every time in practice.
// Not a bug in isolation - R12 adds every returned track to
// session.shownTrackIds the instant a call succeeds, and the cache-
// fallback's own exclusion re-check (added for this port, CLAUDE.md
// 4.7, not present in Mike's source) then excluded all of them on the
// very next identical-key call. The ONLY way the success path could
// ever fire was an accident of the unrelated 20-cap on shownNamesCapped
// (~11-20 OTHER tracks shown in between, aging the original batch out
// of the window) - unreachable for the one scenario this mechanism
// exists for: an immediate retry right after a failure. Confirmed live
// (Wi-Fi test, Ranjish, 2026-12-10): exhausted banner fired correctly,
// but Mike's main "showing cached results" banner never did.
//
// R12 exists to stop the app being repetitive while it's WORKING - it
// was never meant to stop the cache replaying the exact batch a
// successful fetch just produced. Mike's own banner is what makes that
// acceptable (the DJ is told plainly it isn't fresh), and he's already
// made this exact trade himself in pickWithSessionVariety: "rather
// than come up short." So the cache-fallback path now checks ONLY
// downvoted names (uncapped, explicit "never again") and library
// membership - NOT shownNamesCapped, NOT the client-supplied `exclude`
// param (the same "shown tracks" category, confirmed unused by the
// real desktop client anyway). Nothing on the live/success path
// changes - allEx still gates every real recommend call exactly as
// before.
test("cached fallback: a track merely SHOWN this session (not downvoted) still survives the fallback - R12's repeat-protection is for live recommending, not cache replay", async () => {
  const app = buildApp({ devTokens: [DEV_TOKEN], provider: alwaysFailsProvider });
  const session = await createSession(app);
  const lib = library();

  await sendEventOk(app, session.sessionId, { type: "seedDropped", trackId: "seed", origin: "external", clientSeq: 1 });

  const liveSession = getSession(session.sessionId);
  liveSession.cache.set("seed|v0|e0", [
    { trackId: "familiar", name: "Pop Star - Big Hit", bpm: 121, key: "8A", camp: null, lane: null, crossoverGenre: null },
    { trackId: "fresh", name: "Deep Cut Artist - Rare Gem", bpm: 119, key: "8A", camp: null, lane: null, crossoverGenre: null }
  ]);
  // Exactly what a real successful fetch does the instant it commits
  // (trackCheat.js: `results.forEach((r) => session.shownTrackIds.add(r.trackId))`) -
  // simulated directly here, same as the cache itself, to isolate the
  // fallback's own filtering from needing a real prior HTTP round trip.
  liveSession.shownTrackIds.add("familiar");
  liveSession.shownTrackIds.add("fresh");

  const result = await recommendOk(app, {
    library: lib, seedTrackId: "seed", vibe: 0, energy: 0, playCountMode: "mix",
    sessionId: session.sessionId, clientSeq: 2
  });

  assert.equal(result.cached, true, "a batch that's only been SHOWN, never downvoted, must still produce a usable cache fallback");
  assert.equal(result.results.length, 2);
});

test("cached fallback: a downvoted track is still excluded, even with the shown-tracks check dropped", async () => {
  const app = buildApp({ devTokens: [DEV_TOKEN], provider: alwaysFailsProvider });
  const session = await createSession(app);
  const lib = library();

  await sendEventOk(app, session.sessionId, { type: "seedDropped", trackId: "seed", origin: "external", clientSeq: 1 });

  const liveSession = getSession(session.sessionId);
  liveSession.cache.set("seed|v0|e0", [
    { trackId: "familiar", name: "Pop Star - Big Hit", bpm: 121, key: "8A", camp: null, lane: null, crossoverGenre: null },
    { trackId: "fresh", name: "Deep Cut Artist - Rare Gem", bpm: 119, key: "8A", camp: null, lane: null, crossoverGenre: null }
  ]);

  // A real downvote event, through the real session-event API - must
  // still exclude "familiar" from the fallback.
  await sendEventOk(app, session.sessionId, { type: "vote", trackId: "familiar", value: "down", clientSeq: 2 });

  const result = await recommendOk(app, {
    library: lib, seedTrackId: "seed", vibe: 0, energy: 0, playCountMode: "mix",
    sessionId: session.sessionId, clientSeq: 3
  });

  assert.equal(result.cached, true);
  assert.ok(!result.results.some((r) => r.trackId === "familiar"), "a downvoted track must never reappear via the cache fallback");
  assert.ok(result.results.some((r) => r.trackId === "fresh"));
});
