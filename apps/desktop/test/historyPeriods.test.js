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
