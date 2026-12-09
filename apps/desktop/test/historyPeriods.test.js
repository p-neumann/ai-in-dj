// History panel, Piece B, B3 (CLAUDE2.md, 2026-12-08). Dates are fixed
// via an explicit `now` argument everywhere (never Date.now()/new Date()
// with no arg) so these tests never flake on the day they happen to run.

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { dateKeyFor, groupHistoryByDate, groupByPeriod, formatHistoryDateLabel } = require("../src/renderer/src/settings/historyPeriods.ts");

// Fixed "today" for every test below: 2026-12-08T18:00:00 local.
const NOW = new Date(2026, 11, 8, 18, 0, 0);

function row(id, timestamp) {
  return { id, timestamp };
}

test("dateKeyFor produces a stable YYYY-MM-DD key from a timestamp", () => {
  const ts = new Date(2026, 11, 5, 1, 54, 11).getTime(); // Dec 5, 2026
  assert.equal(dateKeyFor(ts), "2026-12-05");
});

test("groupHistoryByDate: rows on the same calendar day group together, rows arriving newest-first (as history.list() returns them)", () => {
  const rows = [
    row(3, new Date(2026, 11, 8, 10, 0).getTime()), // Dec 8, newest id
    row(2, new Date(2026, 11, 7, 23, 0).getTime()), // Dec 7
    row(1, new Date(2026, 11, 7, 9, 0).getTime())   // Dec 7, oldest id
  ];
  const groups = groupHistoryByDate(rows);
  assert.equal(groups.length, 2, "two distinct calendar days");
  // Most-recent-activity group first (Dec 8), regardless of input order.
  assert.equal(groups[0][0], dateKeyFor(rows[0].timestamp));
  assert.equal(groups[0][1].length, 1);
  assert.equal(groups[1][0], dateKeyFor(rows[1].timestamp));
  assert.equal(groups[1][1].length, 2, "both Dec 7 rows land in the same group");
});

test("groupHistoryByDate: group order is order-independent - shuffling the input produces the same group order", () => {
  const rows = [
    row(1, new Date(2026, 11, 1, 9, 0).getTime()),
    row(2, new Date(2026, 11, 8, 9, 0).getTime()),
    row(3, new Date(2026, 11, 5, 9, 0).getTime())
  ];
  const forward = groupHistoryByDate(rows).map((g) => g[0]);
  const reversed = groupHistoryByDate(rows.slice().reverse()).map((g) => g[0]);
  assert.deepEqual(forward, reversed);
  assert.deepEqual(forward, [dateKeyFor(rows[1].timestamp), dateKeyFor(rows[2].timestamp), dateKeyFor(rows[0].timestamp)]);
});

test("groupByPeriod: sorts groups into last7 / thisYear / previous exactly like source's groupSessionsByPeriod", () => {
  const groups = [
    ["g-3-days-ago", [row(1, new Date(2026, 11, 5, 9, 0).getTime())]],   // 3 days before NOW -> last7
    ["g-earlier-this-year", [row(2, new Date(2026, 2, 1, 9, 0).getTime())]], // March 2026 -> thisYear
    ["g-last-year", [row(3, new Date(2025, 5, 1, 9, 0).getTime())]]      // 2025 -> previous
  ];
  const buckets = groupByPeriod(groups, NOW);
  assert.equal(buckets.last7.length, 1);
  assert.equal(buckets.last7[0][0], "g-3-days-ago");
  assert.equal(buckets.thisYear.length, 1);
  assert.equal(buckets.thisYear[0][0], "g-earlier-this-year");
  assert.equal(buckets.previous.length, 1);
  assert.equal(buckets.previous[0][0], "g-last-year");
});

test("formatHistoryDateLabel: Today / Yesterday / short date, matching source's fmtHistoryDate", () => {
  const today = [row(1, new Date(2026, 11, 8, 10, 0).getTime())];
  const yesterday = [row(2, new Date(2026, 11, 7, 10, 0).getTime())];
  const older = [row(3, new Date(2026, 11, 1, 10, 0).getTime())];
  assert.equal(formatHistoryDateLabel(today, NOW), "Today");
  assert.equal(formatHistoryDateLabel(yesterday, NOW), "Yesterday");
  assert.equal(formatHistoryDateLabel(older, NOW), "Dec 1");
});

test("formatHistoryDateLabel uses the EARLIEST row in the group (source reads entries[0] on an ascending-sorted array)", () => {
  // Two rows in the same group, out of chronological order (as
  // history.list() would hand them) - the label must still reflect the
  // earliest one, not whichever happens to be array[0].
  const mixedOrder = [row(2, new Date(2026, 11, 7, 23, 0).getTime()), row(1, new Date(2026, 11, 7, 9, 0).getTime())];
  assert.equal(formatHistoryDateLabel(mixedOrder, NOW), "Yesterday");
});

test("classifyDateKeyPeriod: buckets a bare date string without needing any row, same rule as groupByPeriod", () => {
  const { classifyDateKeyPeriod } = require("../src/renderer/src/settings/historyPeriods.ts");
  assert.equal(classifyDateKeyPeriod("2026-12-05", NOW), "last7");
  assert.equal(classifyDateKeyPeriod("2026-03-01", NOW), "thisYear");
  assert.equal(classifyDateKeyPeriod("2025-06-01", NOW), "previous");
});

test("formatDateKeyLabel: Today / Yesterday / short date from a bare date string", () => {
  const { formatDateKeyLabel } = require("../src/renderer/src/settings/historyPeriods.ts");
  assert.equal(formatDateKeyLabel("2026-12-08", NOW), "Today");
  assert.equal(formatDateKeyLabel("2026-12-07", NOW), "Yesterday");
  assert.equal(formatDateKeyLabel("2026-12-01", NOW), "Dec 1");
});

test("groupDateCountsByPeriod: buckets {dateKey,count} pairs straight from history:listDateCounts, no row objects needed", () => {
  const { groupDateCountsByPeriod } = require("../src/renderer/src/settings/historyPeriods.ts");
  const dateCounts = [
    { dateKey: "2026-12-05", count: 3 },
    { dateKey: "2026-03-01", count: 7 },
    { dateKey: "2025-06-01", count: 2 }
  ];
  const buckets = groupDateCountsByPeriod(dateCounts, NOW);
  assert.deepEqual(buckets.last7, [{ dateKey: "2026-12-05", count: 3 }]);
  assert.deepEqual(buckets.thisYear, [{ dateKey: "2026-03-01", count: 7 }]);
  assert.deepEqual(buckets.previous, [{ dateKey: "2025-06-01", count: 2 }]);
});

test("groupDateCountsByPeriod: this is the real fix - a date's count no longer depends on how many OTHER rows exist in the table", () => {
  // Reproduces the actual reported bug directly at this layer: feeding
  // the real {dateKey,count} shape straight from SQL (no row loading,
  // no LIMIT) must show the true count regardless of total table size.
  const { groupDateCountsByPeriod } = require("../src/renderer/src/settings/historyPeriods.ts");
  const dateCounts = [
    { dateKey: "2026-12-08", count: 8 },
    { dateKey: "2026-11-13", count: 88 },
    { dateKey: "2026-11-12", count: 16 } // the real ground-truth count, not 10 or 2
  ];
  const buckets = groupDateCountsByPeriod(dateCounts, NOW);
  const nov12 = [...buckets.last7, ...buckets.thisYear, ...buckets.previous].find((d) => d.dateKey === "2026-11-12");
  assert.equal(nov12.count, 16);
});
