// History panel, Piece B (CLAUDE2.md, 2026-12-09): fixing the 200-row
// cap found while verifying the B1 migration. Real root cause: the panel
// loaded every entry up front (window.ccdj.history.list(200)) instead of
// loading what the date sidebar actually needs - cheap date+count pairs,
// then one date's real rows on click. These two new functions are the
// SQL-side half of that: counts computed with GROUP BY, never touching
// the entry blobs; a single date's rows fetched only when asked for.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");

const { runMigrations } = require("../src/main/db/migrate.ts");
const { listHistoryDateCounts, listHistoryByDate } = require("../src/main/db/history.ts");

function insertRaw(db, timestamp, entry) {
  db.prepare("INSERT INTO history (timestamp, entry) VALUES (?, ?)").run(timestamp, JSON.stringify(entry));
}

function freshDb() {
  const db = new Database(":memory:");
  runMigrations(db);
  return db;
}

test("listHistoryDateCounts: groups by local calendar day and counts, without needing to read any entry blob", () => {
  const db = freshDb();
  insertRaw(db, new Date(2026, 10, 12, 14, 0).getTime(), { n: 1 }); // Nov 12
  insertRaw(db, new Date(2026, 10, 12, 23, 59).getTime(), { n: 2 }); // Nov 12, late
  insertRaw(db, new Date(2026, 10, 13, 0, 1).getTime(), { n: 3 }); // Nov 13, just after midnight
  insertRaw(db, new Date(2026, 11, 8, 9, 0).getTime(), { n: 4 }); // Dec 8

  const counts = listHistoryDateCounts(db);
  const asMap = Object.fromEntries(counts.map((c) => [c.dateKey, c.count]));
  assert.equal(asMap["2026-11-12"], 2, "both Nov 12 rows, including the one 1 minute before midnight, count together");
  assert.equal(asMap["2026-11-13"], 1, "the row 1 minute after midnight is a separate day, not merged into Nov 12");
  assert.equal(asMap["2026-12-08"], 1);
  assert.equal(counts.length, 3, "exactly 3 distinct calendar days");
});

test("listHistoryDateCounts: sorted most-recent day first", () => {
  const db = freshDb();
  insertRaw(db, new Date(2026, 9, 9, 12, 0).getTime(), { n: 1 }); // Oct 9
  insertRaw(db, new Date(2026, 11, 8, 12, 0).getTime(), { n: 2 }); // Dec 8
  insertRaw(db, new Date(2026, 10, 20, 12, 0).getTime(), { n: 3 }); // Nov 20

  const counts = listHistoryDateCounts(db);
  assert.deepEqual(counts.map((c) => c.dateKey), ["2026-12-08", "2026-11-20", "2026-10-09"]);
});

test("listHistoryByDate: returns only that date's rows, full entry included, newest first", () => {
  const db = freshDb();
  insertRaw(db, new Date(2026, 10, 12, 10, 0).getTime(), { n: "first" });
  insertRaw(db, new Date(2026, 10, 12, 18, 0).getTime(), { n: "second" });
  insertRaw(db, new Date(2026, 10, 13, 9, 0).getTime(), { n: "different day" });

  const rows = listHistoryByDate(db, "2026-11-12");
  assert.equal(rows.length, 2, "only the two Nov 12 rows, the Nov 13 one is excluded");
  assert.deepEqual(rows.map((r) => r.entry.n), ["second", "first"], "newest id first, like history:list already does");
});

test("listHistoryByDate: a real reproduction of the exact bug this fixes - 16 Nov-12 rows, far beyond any old LIMIT 200 corner case, all come back", () => {
  const db = freshDb();
  for (let i = 0; i < 16; i++) {
    insertRaw(db, new Date(2026, 10, 12, 14, i).getTime(), { seedName: "seed " + i });
  }
  // Pad with enough other-day rows that a naive "load everything, then
  // slice 200" approach would have been fine here anyway - the real
  // bug only showed up over 200 total, so this proves listHistoryByDate
  // doesn't depend on total row count AT ALL, not just that it happens
  // to work under 200.
  for (let i = 0; i < 250; i++) {
    insertRaw(db, new Date(2026, 11, 8, 9, i).getTime(), { seedName: "filler " + i });
  }
  const rows = listHistoryByDate(db, "2026-11-12");
  assert.equal(rows.length, 16, "every Nov 12 row comes back, regardless of how many other rows exist in the table");
});

test("listHistoryByDate: a date with no rows returns an empty array, not an error", () => {
  const db = freshDb();
  insertRaw(db, new Date(2026, 10, 12, 9, 0).getTime(), { n: 1 });
  assert.deepEqual(listHistoryByDate(db, "2099-01-01"), []);
});
