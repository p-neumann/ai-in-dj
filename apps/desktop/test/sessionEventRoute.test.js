// Error Report popup follow-up (Ranjish's real-window finding,
// 2026-12-09): a failed sendSessionEvent call used to record one flat
// "sendSessionEvent" label no matter which DJ action triggered it. This
// runs the OLD label logic for real and shows it fails to distinguish
// anything, then the FIX, and shows it does - plus the two things
// Ranjish asked to see explicitly, not assumed: that only event.type is
// ever read, and what an unexpected type produces.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createErrorBuffer } = require("../src/main/diagnostics/errorBuffer.ts");
const { oldSessionEventRoute, sessionEventRoute } = require("../src/main/diagnostics/sessionEventRoute.ts");

test("OLD LOGIC (pre-fix): every session-event failure gets the same flat label, no matter the action - FAILS to distinguish", () => {
  const seedDrop = { type: "seedDropped", trackId: 42, origin: "search", clientSeq: 3 };
  const vote = { type: "vote", trackId: 42, value: "down", clientSeq: 4 };
  const tryAgain = { type: "tryAgain", clientSeq: 5 };

  const labels = [oldSessionEventRoute(seedDrop), oldSessionEventRoute(vote), oldSessionEventRoute(tryAgain)];

  // The actual bug: three completely different DJ actions produce the
  // exact same label - a report reader can't tell them apart.
  assert.deepEqual(labels, ["sendSessionEvent", "sendSessionEvent", "sendSessionEvent"]);
  assert.equal(new Set(labels).size, 1);
});

test("NEW LOGIC (the fix): each action gets its own distinct, real label - PASSES", () => {
  const seedDrop = { type: "seedDropped", trackId: 42, origin: "search", clientSeq: 3 };
  const vote = { type: "vote", trackId: 42, value: "down", clientSeq: 4 };
  const tryAgain = { type: "tryAgain", clientSeq: 5 };

  const labels = [sessionEventRoute(seedDrop), sessionEventRoute(vote), sessionEventRoute(tryAgain)];

  assert.deepEqual(labels, ["sendSessionEvent:seedDropped", "sendSessionEvent:vote", "sendSessionEvent:tryAgain"]);
  assert.equal(new Set(labels).size, 3);
});

test("end-to-end: a failed seedDropped event lands in the buffer labeled distinctly from a failed vote", () => {
  const buffer = createErrorBuffer();
  const failedResult = { ok: false, error: "fetch failed" };

  buffer.push({ source: "backend.call", route: sessionEventRoute({ type: "seedDropped", trackId: 1, clientSeq: 1 }), message: failedResult.error });
  buffer.push({ source: "backend.call", route: sessionEventRoute({ type: "vote", trackId: 1, value: "down", clientSeq: 2 }), message: failedResult.error });

  const routes = buffer.list().map((e) => e.route);
  assert.deepEqual(routes, ["sendSessionEvent:seedDropped", "sendSessionEvent:vote"]);
});

// Ranjish's explicit ask #1: prove ONLY event.type is read - nothing
// else on the event object, even when it's genuinely free text a DJ
// typed into Style Profile.
test("ASSERTED EXPLICITLY: only event.type is read - a sessionPrefs event's real Do Not Play text never reaches the label", () => {
  const sessionPrefsEvent = {
    type: "sessionPrefs",
    doPlay: [{ type: "artist", value: "Real Artist Name", persistent: true }],
    doNotPlay: [{ type: "artist", value: "Another Real Artist, Explicit Content", persistent: true }],
    clientSeq: 9
  };

  const route = sessionEventRoute(sessionPrefsEvent);
  assert.equal(route, "sendSessionEvent:sessionPrefs");

  // Not just "the route looks right" - prove none of the free text
  // anywhere made it into the label string at all.
  assert.doesNotMatch(route, /Real Artist Name/);
  assert.doesNotMatch(route, /Explicit/);
  assert.doesNotMatch(route, /doPlay|doNotPlay|persistent/);

  // And prove it end-to-end through the real buffer entry too, not just
  // the bare return value of sessionEventRoute in isolation.
  const buffer = createErrorBuffer();
  buffer.push({ source: "backend.call", route, message: "fetch failed" });
  const entry = buffer.list()[0];
  assert.deepEqual(Object.keys(entry).sort(), ["message", "route", "source", "t"]);
  assert.doesNotMatch(JSON.stringify(entry), /Real Artist Name|Explicit/);
});

// Ranjish's explicit ask #2: show what an unexpected event.type actually
// produces - not assumed safe, not assumed to throw.
test("ASSERTED EXPLICITLY: an event.type outside the known set becomes 'unknown', never written raw", () => {
  const futureType = sessionEventRoute({ type: "someFutureEventTypeNobodyToldThisFileAbout", clientSeq: 1 });
  assert.equal(futureType, "sendSessionEvent:unknown");

  // A deliberately hostile-shaped value - proves this isn't just
  // "assumed to be a short safe word," it's actually never forwarded.
  const hostileType = sessionEventRoute({ type: "C:\\Users\\kumar\\secret\\path.txt", clientSeq: 2 });
  assert.equal(hostileType, "sendSessionEvent:unknown");
  assert.doesNotMatch(hostileType, /kumar/);

  // Non-string type (malformed caller) - must not throw, must not
  // coerce into something unexpected either.
  assert.equal(sessionEventRoute({ type: 12345, clientSeq: 3 }), "sendSessionEvent:unknown");
  assert.equal(sessionEventRoute({ type: null, clientSeq: 4 }), "sendSessionEvent:unknown");
  assert.equal(sessionEventRoute({ clientSeq: 5 }), "sendSessionEvent:unknown");
  assert.doesNotThrow(() => sessionEventRoute({}));
});

test("confirms the REAL ipc.ts handler uses sessionEventRoute(event), not the old flat string", () => {
  const ipcSource = readFileSync(join(__dirname, "..", "src", "main", "ipc.ts"), "utf8");
  assert.match(ipcSource, /recordIfFailed\(errorBuffer,\s*sessionEventRoute\(event\),\s*result\)/);
  assert.doesNotMatch(ipcSource, /recordIfFailed\(errorBuffer,\s*"sendSessionEvent",\s*result\)/);
});
