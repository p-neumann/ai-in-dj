// Investigation only (Ranjish's real-world finding, 2026-12-09): 4
// searches with the backend stopped produced 4 recentDiagnostics
// entries, all route "sendSessionEvent", none "recommendTrackCheat".
// This file proves three things without changing any production code:
//
//   1. recommendTrackCheat's own failure path DOES reach recordIfFailed
//      correctly when it actually runs (tests 1-3 below).
//   2. It never ran in Ranjish's scenario for a structural reason, not
//      a wiring bug: TrackCheatScreen.tsx awaits sendSessionEvent FIRST
//      and returns early on failure, before recommendTrackCheat is ever
//      called (test 4).
//
// No fix is applied here - see the chat response for what a fix would
// take and the leak-risk analysis.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createErrorBuffer } = require("../src/main/diagnostics/errorBuffer.ts");

async function withStubbedFetch(responses, run) {
  const originalFetch = global.fetch;
  global.fetch = async () => {
    const next = responses.shift();
    if (next.throws) throw next.throws;
    return { ok: next.ok, status: next.status ?? (next.ok ? 200 : 500), json: async () => next.json };
  };
  try {
    return await run();
  } finally {
    global.fetch = originalFetch;
  }
}

// The exact one-line call ipc.ts's real "backend:recommendTrackCheat"
// handler makes (quoted here, not paraphrased, and checked against the
// real file in test 3 below so this can't silently drift from it):
//   recordIfFailed(errorBuffer, "recommendTrackCheat", result);
// recordIfFailed itself is `if (result.ok) return; errorBuffer.push({
// source:"backend.call", route, message: result.error ?? "unknown
// error", errorCode: result.errorCode })`.
function recordIfFailed(buffer, route, result) {
  if (result.ok) return;
  buffer.push({ source: "backend.call", route, message: result.error ?? "unknown error", errorCode: result.errorCode });
}

test("Q2: a server-side AI failure (HTTP 500, PROVIDER_ERROR) during recommend reaches recentDiagnostics with route 'recommendTrackCheat' and the real message", async () => {
  const { recommendTrackCheat } = require("../src/main/backendClient.ts");
  const buffer = createErrorBuffer();

  const result = await withStubbedFetch(
    [{ ok: false, status: 500, json: { ok: false, error: { code: "PROVIDER_ERROR", message: "The AI provider returned an error" } } }],
    () => recommendTrackCheat({ libraryRevision: 1, seedTrackId: 1, vibe: 0, energy: 0, playCountMode: "mix" })
  );

  assert.equal(result.ok, false);
  assert.equal(result.errorCode, "PROVIDER_ERROR");
  assert.equal(result.error, "The AI provider returned an error");

  recordIfFailed(buffer, "recommendTrackCheat", result);

  const entries = buffer.list();
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0], {
    t: entries[0].t,
    source: "backend.call",
    message: "The AI provider returned an error",
    route: "recommendTrackCheat",
    errorCode: "PROVIDER_ERROR"
  });
});

test("Q2: a timeout-shaped network failure during recommend also reaches recentDiagnostics with route 'recommendTrackCheat'", async () => {
  const { recommendTrackCheat } = require("../src/main/backendClient.ts");
  const buffer = createErrorBuffer();

  const result = await withStubbedFetch(
    [{ throws: new Error("The operation was aborted due to timeout") }],
    () => recommendTrackCheat({ libraryRevision: 1, seedTrackId: 1, vibe: 0, energy: 0, playCountMode: "mix" })
  );

  assert.equal(result.ok, false);
  assert.match(result.error, /timeout/);

  recordIfFailed(buffer, "recommendTrackCheat", result);

  const entry = buffer.list()[0];
  assert.equal(entry.route, "recommendTrackCheat");
  assert.match(entry.message, /timeout/);
});

test("Q2 continued: confirms the REAL ipc.ts handler calls recordIfFailed with route 'recommendTrackCheat' - not a hand reimplementation drifting from the real file", () => {
  const ipcSource = readFileSync(join(__dirname, "..", "src", "main", "ipc.ts"), "utf8");
  assert.match(ipcSource, /recordIfFailed\(errorBuffer,\s*"recommendTrackCheat",\s*result\)/);
});

test("Q1/Q3 root cause: TrackCheatScreen awaits sendSessionEvent FIRST and returns early on failure - recommendTrackCheat is structurally never reached in that case", () => {
  const screenSource = readFileSync(join(__dirname, "..", "src", "renderer", "src", "trackCheat", "TrackCheatScreen.tsx"), "utf8");
  const sendIndex = screenSource.indexOf("await sendSessionEvent(");
  const recommendIndex = screenSource.indexOf("await recommendTrackCheat(");
  assert.ok(sendIndex > -1, "expected to find the sendSessionEvent call");
  assert.ok(recommendIndex > -1, "expected to find the recommendTrackCheat call");
  assert.ok(sendIndex < recommendIndex, "sendSessionEvent must be called before recommendTrackCheat");

  const betweenTheTwoCalls = screenSource.slice(sendIndex, recommendIndex);
  const guardIndex = betweenTheTwoCalls.indexOf("if (!eventRes.ok)");
  assert.ok(guardIndex > -1, "expected an if(!eventRes.ok) guard between the two calls");
  const returnIndex = betweenTheTwoCalls.indexOf("return;", guardIndex);
  assert.ok(returnIndex > -1, "expected a return; inside that guard, before recommendTrackCheat is ever reached");
});
