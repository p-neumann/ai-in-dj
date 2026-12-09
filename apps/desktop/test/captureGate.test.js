// Error Report popup - the dedup-burst fix, ported from reference source
// lines 1373-1382. This test runs BOTH reducers against the identical
// burst: the naive (pre-fix) one first, proving it fails exactly the way
// Mike's own dated comment describes, then the real one, proving it
// passes - "run the old logic, don't just tell me," not just assert the
// new behavior in isolation.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { naiveCaptureReducer, captureIfNone, resetCapture } = require("../src/renderer/src/diagnostics/captureGate.ts");

// A burst of 4 rejections landing close together - his own example
// scenario (the Artist Era Resolver hitting a platform rate limit).
const burst = [
  { message: "rejection 1 of 4", t: 1000 },
  { message: "rejection 2 of 4", t: 1004 },
  { message: "rejection 3 of 4", t: 1009 },
  { message: "rejection 4 of 4", t: 1013 }
];

test("OLD LOGIC (pre-fix): a burst tears the captured error down and rebuilds it every time - FAILS", () => {
  let captured = null;
  const timestampsSeen = [];
  for (const next of burst) {
    captured = naiveCaptureReducer(captured, next);
    timestampsSeen.push(captured.t);
  }

  // This is the actual bug: every arrival replaced the previous one, so
  // the modal re-rendered 4 times during one burst - a click landing
  // between any two of these would hit a modal mid-teardown.
  assert.deepEqual(timestampsSeen, [1000, 1004, 1009, 1013]);
  assert.equal(captured.message, "rejection 4 of 4");

  // Prove this is really the failure mode: "only the first one should
  // have been kept" is FALSE for the old reducer.
  assert.notEqual(captured.message, "rejection 1 of 4");
});

test("NEW LOGIC (the fix): only the first error in a burst is captured - PASSES", () => {
  let captured = null;
  const timestampsSeen = [];
  for (const next of burst) {
    captured = captureIfNone(captured, next);
    timestampsSeen.push(captured.t);
  }

  // The modal never tears down mid-burst: every subsequent arrival in
  // this burst is dropped until the gate resets.
  assert.deepEqual(timestampsSeen, [1000, 1000, 1000, 1000]);
  assert.equal(captured.message, "rejection 1 of 4");
});

test("closing the modal (resetCapture) lets a genuinely new, later error through", () => {
  let captured = captureIfNone(null, burst[0]);
  assert.equal(captured.message, "rejection 1 of 4");

  captured = resetCapture();
  assert.equal(captured, null);

  const laterError = { message: "a real new error after the burst ended", t: 5000 };
  captured = captureIfNone(captured, laterError);
  assert.equal(captured.message, "a real new error after the burst ended");
});

test("a single, isolated error (no burst) behaves identically under both reducers", () => {
  const solo = { message: "one error, no burst", t: 42 };
  assert.deepEqual(naiveCaptureReducer(null, solo), captureIfNone(null, solo));
});
