// Phase 5, step 4 - the generic history log. Real better-sqlite3, same
// pattern as the rest of this test suite.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");

const { runMigrations } = require("../src/main/db/migrate.ts");
const { appendHistoryEntry, updateHistoryEntry, listHistory } = require("../src/main/db/history.ts");

test("history: an appended entry round-trips with the exact same shape, not just a string", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  appendHistoryEntry(db, { note: "hello", nested: { a: 1, b: [1, 2, 3] } });
  const rows = listHistory(db, 10);

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].entry, { note: "hello", nested: { a: 1, b: [1, 2, 3] } });
  assert.equal(typeof rows[0].timestamp, "number");
  db.close();
});

test("history: listHistory returns newest first, and respects the limit", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  appendHistoryEntry(db, { n: 1 });
  appendHistoryEntry(db, { n: 2 });
  appendHistoryEntry(db, { n: 3 });

  const rows = listHistory(db, 2);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].entry, { n: 3 }, "most recent entry comes first");
  assert.deepEqual(rows[1].entry, { n: 2 });
  db.close();
});

// Piece 20 (History panel, Piece A, 2026-11-14).
test("appendHistoryEntry: returns the new row's real id", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  const id1 = appendHistoryEntry(db, { n: "first" });
  const id2 = appendHistoryEntry(db, { n: "second" });
  assert.equal(typeof id1, "number");
  assert.ok(id2 > id1, "ids increase, so a later append can never collide with an earlier one");
  db.close();
});

test("updateHistoryEntry: shallow-merges the patch into the existing entry, leaving untouched fields alone", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  const id = appendHistoryEntry(db, { seedName: "Song A", resultStatus: "pending", results: [] });
  const ok = updateHistoryEntry(db, id, { resultStatus: "ok", results: [{ trackId: 1, outcome: "shown" }] });
  assert.equal(ok, true);

  const [row] = listHistory(db, 1);
  assert.equal(row.entry.seedName, "Song A", "a field not in the patch survives untouched");
  assert.equal(row.entry.resultStatus, "ok");
  assert.deepEqual(row.entry.results, [{ trackId: 1, outcome: "shown" }]);
  db.close();
});

test("updateHistoryEntry: a second patch only overwrites the keys it names, not the whole entry", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  // B5 (CLAUDE2.md, 2026-12-09): note now has a real column (B1) - this
  // test's own premise changed deliberately, not silently. It used to
  // assert note landed inside entry.note (the only place it could, before
  // the column existed); now it must land in the real column instead,
  // and a note-only patch must still leave the blob's own fields (here,
  // results) untouched - that part of the original intent is unchanged.
  const id = appendHistoryEntry(db, { seedName: "Song A", results: [{ trackId: 1, outcome: "shown" }] });
  updateHistoryEntry(db, id, { note: "crowd loved this one" });

  const [row] = listHistory(db, 1);
  assert.equal(row.note, "crowd loved this one");
  assert.deepEqual(row.entry.results, [{ trackId: 1, outcome: "shown" }], "patching note alone must not drop results");
  db.close();
});

test("updateHistoryEntry: an unknown id is a no-op, reported honestly as false, not a crash", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  const ok = updateHistoryEntry(db, 9999, { note: "x" });
  assert.equal(ok, false);
  db.close();
});

// B5 (CLAUDE2.md, 2026-12-09): note/sessionTag get real columns (B1),
// not blob fields. These prove the column routing directly.

test("appendHistoryEntry: an optional sessionTag is stamped into the real column at creation time, matching source's line 1628 (baked in, not patched in later)", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  const id1 = appendHistoryEntry(db, { n: "tagged" }, "wedding");
  const id2 = appendHistoryEntry(db, { n: "untagged" });

  const rows = listHistory(db, 2);
  const tagged = rows.find((r) => r.id === id1);
  const untagged = rows.find((r) => r.id === id2);
  assert.equal(tagged.sessionTag, "wedding");
  assert.equal(untagged.sessionTag, null, "no sessionTag argument defaults to null, not undefined or ''");
  db.close();
});

test("listHistory and listHistoryByDate both return note/sessionTag as top-level fields, defaulting to null for a row nothing has patched yet", () => {
  const db = new Database(":memory:");
  runMigrations(db);
  const { listHistoryByDate } = require("../src/main/db/history.ts");

  const now = new Date(2026, 11, 9, 12, 0).getTime();
  const result = db.prepare("INSERT INTO history (timestamp, entry) VALUES (?, ?)").run(now, JSON.stringify({ n: 1 }));
  const id = Number(result.lastInsertRowid);

  const [fromList] = listHistory(db, 1);
  assert.equal(fromList.note, null);
  assert.equal(fromList.sessionTag, null);

  const [fromByDate] = listHistoryByDate(db, "2026-12-09");
  assert.equal(fromByDate.id, id);
  assert.equal(fromByDate.note, null);
  assert.equal(fromByDate.sessionTag, null);
});

test("updateHistoryEntry: note and sessionTag write to their real columns, not the entry blob, while other keys still merge into the blob in the SAME call", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  const id = appendHistoryEntry(db, { seedName: "Song A", resultStatus: "pending" });
  const ok = updateHistoryEntry(db, id, { note: "great combo", sessionTag: "club night", resultStatus: "ok" });
  assert.equal(ok, true);

  const [row] = listHistory(db, 1);
  assert.equal(row.note, "great combo");
  assert.equal(row.sessionTag, "club night");
  assert.equal(row.entry.resultStatus, "ok", "resultStatus still merges into the blob, same as before B5");
  assert.equal(row.entry.note, undefined, "note must NOT also be written into the blob - one real home, not two");
  db.close();
});

test("updateHistoryEntry: patching note alone does not require or disturb sessionTag, and vice versa", () => {
  const db = new Database(":memory:");
  runMigrations(db);

  const id = appendHistoryEntry(db, { n: 1 }, "wedding");
  updateHistoryEntry(db, id, { note: "first dance was huge" });

  const [row] = listHistory(db, 1);
  assert.equal(row.note, "first dance was huge");
  assert.equal(row.sessionTag, "wedding", "updating note alone must not clear the sessionTag set at creation");
  db.close();
});

// B6 (CLAUDE2.md, 2026-12-09): Export All History must mean ALL - the
// real, direct motivation being the 200-row cap bug just fixed. Tested
// against 500 rows, clearing both the old 200 default and Mike's own
// never-ported 300 cap (R23), to prove this has no limit at all, not
// just a bigger one.

test("listAllHistory: returns every row, tested against 500 rows - well beyond the old 200 cap and Mike's own 300 (R23)", () => {
  const db = new Database(":memory:");
  runMigrations(db);
  const { listAllHistory } = require("../src/main/db/history.ts");

  for (let i = 0; i < 500; i++) {
    appendHistoryEntry(db, { n: i });
  }
  const rows = listAllHistory(db);
  assert.equal(rows.length, 500, "every single row comes back, not capped at 200 or 300");
  db.close();
});

test("listAllHistory: includes note/sessionTag as top-level fields too, same as listHistory/listHistoryByDate", () => {
  const db = new Database(":memory:");
  runMigrations(db);
  const { listAllHistory } = require("../src/main/db/history.ts");

  const id = appendHistoryEntry(db, { n: 1 }, "wedding");
  updateHistoryEntry(db, id, { note: "huge moment" });

  const [row] = listAllHistory(db);
  assert.equal(row.note, "huge moment");
  assert.equal(row.sessionTag, "wedding");
  db.close();
});

test("clearAllHistory: deletes every row and reports the real count deleted", () => {
  const db = new Database(":memory:");
  runMigrations(db);
  const { listAllHistory, clearAllHistory } = require("../src/main/db/history.ts");

  appendHistoryEntry(db, { n: 1 });
  appendHistoryEntry(db, { n: 2 });
  appendHistoryEntry(db, { n: 3 });

  const deleted = clearAllHistory(db);
  assert.equal(deleted, 3);
  assert.equal(listAllHistory(db).length, 0);
  db.close();
});

test("clearAllHistory: an already-empty table returns 0, not an error", () => {
  const db = new Database(":memory:");
  runMigrations(db);
  const { clearAllHistory } = require("../src/main/db/history.ts");
  assert.equal(clearAllHistory(db), 0);
  db.close();
});
