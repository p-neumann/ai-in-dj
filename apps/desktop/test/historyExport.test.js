// Phase 5, step 5 piece 7 (Settings).

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { formatHistoryAsJson, formatHistoryAsCsv } = require("../src/renderer/src/settings/historyExport.ts");

const ROWS = [
  { id: 1, timestamp: 1700000000000, note: null, sessionTag: "wedding", entry: { seedName: "Song A", trigger: "freshSeed", resultCount: 10 } },
  { id: 2, timestamp: 1700000100000, note: 'Crowd loved this, "huge" moment', sessionTag: null, entry: { seedName: 'Has, a comma "and quotes"', trigger: "daisyChain", resultCount: 3 } }
];

test("formatHistoryAsJson: valid JSON that parses back to the same rows", () => {
  assert.deepEqual(JSON.parse(formatHistoryAsJson(ROWS)), ROWS);
});

test("formatHistoryAsJson: an empty list is a valid empty JSON array", () => {
  assert.equal(formatHistoryAsJson([]), "[]");
});

test("formatHistoryAsCsv: one header row plus one row per entry", () => {
  const lines = formatHistoryAsCsv(ROWS).split("\n");
  // B5 (CLAUDE2.md, 2026-12-09): note/sessionTag are real HistoryRow
  // fields now (B1's columns) - CSV export was still only ever emitting
  // id,timestamp,entry, silently dropping both. Deliberately widened
  // the header, not something this test used to require.
  assert.equal(lines[0], "id,timestamp,note,sessionTag,entry");
  assert.equal(lines.length, 3);
});

test("formatHistoryAsCsv: note and sessionTag appear as their own real columns, not folded into entry", () => {
  const lines = formatHistoryAsCsv(ROWS).split("\n");
  assert.ok(lines[1].startsWith("1,2023-11-14T22:13:20.000Z,,wedding,"), "row 1: no note, a sessionTag, in that column order");
});

test("formatHistoryAsCsv: a field containing a comma and quotes is wrapped and its quotes doubled, per CSV quoting - true for note, same as entry", () => {
  const csv = formatHistoryAsCsv(ROWS);
  const lastLine = csv.split("\n")[2];
  // Confirmed directly against the real output before writing this
  // expectation, not assumed: a field wrapped in quotes (because it
  // contains a comma) has every literal double-quote inside it doubled,
  // which is what makes it safe to re-parse as one field - true for the
  // note field here (a plain string with a comma+quotes, no JSON escaping
  // involved) and separately for the entry field (whose quotes come from
  // JSON.stringify's own backslash-escaping, doubled on top of that).
  assert.ok(lastLine.includes('"Crowd loved this, ""huge"" moment"'), "note field: comma+quotes correctly CSV-quoted");
  assert.ok(lastLine.endsWith('"'));
  assert.ok(lastLine.includes('\\""and quotes\\""'), "entry field: unchanged from before");
});

test("formatHistoryAsCsv: an empty list is just the widened header", () => {
  assert.equal(formatHistoryAsCsv([]), "id,timestamp,note,sessionTag,entry");
});
