// Error Report popup. Proves the whitelist is real (named fields only,
// never a spread of a caught error), the message field is capped and
// path-scrubbed, and the buffer caps at 50 like Mike's own
// consoleBufferRef (reference source line 1368).

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createErrorBuffer, buildEntry, scrubPaths } = require("../src/main/diagnostics/errorBuffer.ts");

test("scrubPaths: a Windows path (with a real OS username in it) is removed", () => {
  const raw = "ENOENT: no such file or directory, open 'C:\\Users\\kumar\\AppData\\Roaming\\ccdj-desktop\\ccdj.sqlite'";
  // Before: prove the danger is real - the raw string actually contains it.
  assert.match(raw, /kumar/);
  // After: scrubPaths removes it.
  const scrubbed = scrubPaths(raw);
  assert.doesNotMatch(scrubbed, /kumar/);
  assert.doesNotMatch(scrubbed, /C:\\Users/);
  assert.match(scrubbed, /\[path removed\]/);
});

test("scrubPaths: a macOS home path is removed", () => {
  const raw = "Error: EACCES, open '/Users/ranjish/Music/CCDJ-Serato-Test/library.db'";
  assert.match(raw, /ranjish/);
  const scrubbed = scrubPaths(raw);
  assert.doesNotMatch(scrubbed, /ranjish/);
});

test("scrubPaths: a message with no path is left alone", () => {
  assert.equal(scrubPaths("Cannot read properties of undefined (reading 'foo')"), "Cannot read properties of undefined (reading 'foo')");
});

test("buildEntry: only the whitelisted fields survive, even if extra fields are supplied", () => {
  const entry = buildEntry({
    source: "backend.call",
    message: "HTTP 500",
    route: "recommendTrackCheat",
    errorCode: "PROVIDER_ERROR",
    // @ts-expect-error - simulating a caller accidentally passing more than the type allows
    stack: "Error: HTTP 500\n    at recommendTrackCheat (C:\\Users\\kumar\\project\\backendClient.ts:210:5)",
    secretApiKey: "sk-should-never-appear"
  });

  assert.deepEqual(Object.keys(entry).sort(), ["errorCode", "message", "route", "source", "t"]);
  assert.equal(entry.message, "HTTP 500");
  assert.equal(entry.route, "recommendTrackCheat");
  assert.equal(entry.errorCode, "PROVIDER_ERROR");
  assert.equal("stack" in entry, false);
  assert.equal("secretApiKey" in entry, false);
});

test("buildEntry: message is capped and scrubbed together", () => {
  const longPathMessage = "C:\\Users\\kumar\\" + "x".repeat(300);
  const entry = buildEntry({ source: "database", message: longPathMessage });
  assert.ok(entry.message.length < longPathMessage.length);
  assert.doesNotMatch(entry.message, /kumar/);
});

test("buildEntry: route/errorCode are omitted (not set to undefined) when not supplied", () => {
  const entry = buildEntry({ source: "renderer.windowError", message: "TypeError: x is not a function" });
  assert.equal("route" in entry, false);
  assert.equal("errorCode" in entry, false);
});

test("createErrorBuffer: caps at 50 entries, oldest dropped first (matches Mike's own consoleBufferRef cap)", () => {
  const buffer = createErrorBuffer();
  for (let i = 0; i < 60; i++) {
    buffer.push({ source: "renderer.windowError", message: `error #${i}` });
  }
  const list = buffer.list();
  assert.equal(list.length, 50);
  assert.equal(list[0].message, "error #10");
  assert.equal(list[list.length - 1].message, "error #59");
});

test("createErrorBuffer: a custom cap is honored (for tests that want a small buffer)", () => {
  const buffer = createErrorBuffer(3);
  for (let i = 0; i < 5; i++) buffer.push({ source: "database", message: `#${i}` });
  assert.deepEqual(buffer.list().map((e) => e.message), ["#2", "#3", "#4"]);
});

test("createErrorBuffer: clear() empties it", () => {
  const buffer = createErrorBuffer();
  buffer.push({ source: "database", message: "x" });
  buffer.clear();
  assert.deepEqual(buffer.list(), []);
});

test("createErrorBuffer: list() returns a copy, not the live internal array", () => {
  const buffer = createErrorBuffer();
  buffer.push({ source: "database", message: "x" });
  const list = buffer.list();
  list.push({ t: 0, source: "database", message: "injected" });
  assert.equal(buffer.list().length, 1);
});
