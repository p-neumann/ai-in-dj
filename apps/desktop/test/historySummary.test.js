// Phase 5, step 5 piece 22 (History panel readability fix, 2026-11-13).

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { summarizeHistoryEntry, filterHistoryRows, extractResultChips } = require("../src/renderer/src/settings/historySummary.ts");

test("summarizeHistoryEntry: pulls seed name, trigger, resultStatus, and tallies outcomes", () => {
  const entry = {
    seed: { name: "Daft Punk - One More Time" },
    trigger: "search",
    resultStatus: "ok",
    results: [
      { trackId: 1, outcome: "shown" },
      { trackId: 2, outcome: "up" },
      { trackId: 3, outcome: "down" },
      { trackId: 4, outcome: "up" }
    ]
  };
  const summary = summarizeHistoryEntry(entry);
  assert.equal(summary.seedName, "Daft Punk - One More Time");
  assert.equal(summary.trigger, "search");
  assert.equal(summary.resultStatus, "ok");
  assert.equal(summary.resultCount, 4);
  assert.equal(summary.shownCount, 1);
  assert.equal(summary.upCount, 2);
  assert.equal(summary.downCount, 1);
});

test("summarizeHistoryEntry: an empty results array (pending/empty entries) summarizes as zero counts, not a crash", () => {
  const summary = summarizeHistoryEntry({ seed: { name: "X" }, trigger: "freshSeed", resultStatus: "pending", results: [] });
  assert.equal(summary.resultCount, 0);
  assert.equal(summary.shownCount, 0);
  assert.equal(summary.upCount, 0);
  assert.equal(summary.downCount, 0);
});

test("summarizeHistoryEntry: a foreign/unrecognized entry shape gets honest fallbacks, not a crash", () => {
  assert.deepEqual(summarizeHistoryEntry(null), {
    seedName: "(unrecognized entry)",
    trigger: "-",
    resultStatus: "-",
    resultCount: 0,
    shownCount: 0,
    upCount: 0,
    downCount: 0,
    vibeOffset: 0,
    energyOffset: 0,
    seedGenre: ""
  });
  assert.deepEqual(summarizeHistoryEntry("just a string"), {
    seedName: "(unrecognized entry)",
    trigger: "-",
    resultStatus: "-",
    resultCount: 0,
    shownCount: 0,
    upCount: 0,
    downCount: 0,
    vibeOffset: 0,
    energyOffset: 0,
    seedGenre: ""
  });
  const summary = summarizeHistoryEntry({ n: 1 });
  assert.equal(summary.seedName, "(no seed)");
  assert.equal(summary.trigger, "-");
});

test("filterHistoryRows: an empty query returns every row untouched", () => {
  const rows = [
    { id: 1, timestamp: 0, entry: { seed: { name: "A" }, trigger: "search" } },
    { id: 2, timestamp: 0, entry: { seed: { name: "B" }, trigger: "daisyChain" } }
  ];
  assert.deepEqual(filterHistoryRows(rows, ""), rows);
  assert.deepEqual(filterHistoryRows(rows, "   "), rows);
});

test("filterHistoryRows: matches the seed name case-insensitively", () => {
  const rows = [
    { id: 1, timestamp: 0, entry: { seed: { name: "Kanye West - I Love It" }, trigger: "search" } },
    { id: 2, timestamp: 0, entry: { seed: { name: "Hanson - Mmm Bop" }, trigger: "search" } }
  ];
  const result = filterHistoryRows(rows, "kanye");
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 1);
});

test("filterHistoryRows: matches the trigger too, so 'every search-triggered one' is findable", () => {
  const rows = [
    { id: 1, timestamp: 0, entry: { seed: { name: "A" }, trigger: "search" } },
    { id: 2, timestamp: 0, entry: { seed: { name: "B" }, trigger: "daisyChain" } }
  ];
  const result = filterHistoryRows(rows, "daisy");
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 2);
});

test("filterHistoryRows: no matches returns an empty array, not an error", () => {
  const rows = [{ id: 1, timestamp: 0, entry: { seed: { name: "A" }, trigger: "search" } }];
  assert.deepEqual(filterHistoryRows(rows, "nonexistent"), []);
});

test("extractResultChips: pulls name and outcome per result, matching source's results.map shape", () => {
  const entry = {
    results: [
      { trackId: 1, name: "TLC - No Scrubs", outcome: "up" },
      { trackId: 2, name: "Seal - Kiss From A Rose", outcome: "down" },
      { trackId: 3, name: "Bobby Brown - Humpin' Around", outcome: "shown" }
    ]
  };
  assert.deepEqual(extractResultChips(entry), [
    { name: "TLC - No Scrubs", outcome: "up" },
    { name: "Seal - Kiss From A Rose", outcome: "down" },
    { name: "Bobby Brown - Humpin' Around", outcome: "shown" }
  ]);
});

test("extractResultChips: a result row missing a name falls back to '?', matching source's r.name||\"?\"", () => {
  assert.deepEqual(extractResultChips({ results: [{ outcome: "up" }] }), [{ name: "?", outcome: "up" }]);
});

test("extractResultChips: no results array, or not an object at all, returns empty - not a crash", () => {
  assert.deepEqual(extractResultChips({}), []);
  assert.deepEqual(extractResultChips(null), []);
  assert.deepEqual(extractResultChips("not an object"), []);
});

test("summarizeHistoryEntry: pulls vibeOffset, energyOffset, and seed genre (source's Vibe/Energy/genre line, 5450)", () => {
  const summary = summarizeHistoryEntry({ seed: { name: "X", genre: "House" }, vibeOffset: -3, energyOffset: 4, trigger: "freshSeed", resultStatus: "ok", results: [] });
  assert.equal(summary.vibeOffset, -3);
  assert.equal(summary.energyOffset, 4);
  assert.equal(summary.seedGenre, "House");
});

test("summarizeHistoryEntry: missing vibeOffset/energyOffset/genre default to 0/0/'' , not undefined", () => {
  const summary = summarizeHistoryEntry({ seed: { name: "X" }, trigger: "freshSeed", resultStatus: "ok", results: [] });
  assert.equal(summary.vibeOffset, 0);
  assert.equal(summary.energyOffset, 0);
  assert.equal(summary.seedGenre, "");
});
