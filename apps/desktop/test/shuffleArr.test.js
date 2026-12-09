// Playlist Cheat step 2a (CLAUDE2.md) - client-side Fisher-Yates
// shuffle, ported verbatim from source line 1929.

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { shuffleArr } = require("../src/renderer/src/playlistCheat/shuffleArr.ts");

test("shuffleArr: returns an array with the exact same elements, never adding/dropping/duplicating any", () => {
  const input = [1, 2, 3, 4, 5];
  const result = shuffleArr(input);
  assert.deepEqual(result.slice().sort((a, b) => a - b), input);
});

test("shuffleArr: does not mutate the input array", () => {
  const input = [1, 2, 3, 4, 5];
  const copy = input.slice();
  shuffleArr(input);
  assert.deepEqual(input, copy);
});

test("shuffleArr: an empty array or single-element array is returned unchanged, not an error", () => {
  assert.deepEqual(shuffleArr([]), []);
  assert.deepEqual(shuffleArr([1]), [1]);
});

test("shuffleArr: over many runs, produces more than one distinct ordering (real randomness, not a no-op)", () => {
  const input = [1, 2, 3, 4, 5, 6, 7, 8];
  const orderings = new Set();
  for (let i = 0; i < 30; i++) {
    orderings.add(shuffleArr(input).join(","));
  }
  assert.ok(orderings.size > 1, `expected more than one distinct ordering across 30 runs, got ${orderings.size}`);
});
