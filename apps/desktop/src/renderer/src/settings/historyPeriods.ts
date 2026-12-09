// History panel, Piece B, B3 (CLAUDE2.md, 2026-12-08). Ported from
// reference/CheatCodeDJ_v_1_0_22016.sanitized.jsx: historyByDate
// (1778-1790), groupSessionsByPeriod (1801-1813), fmtHistoryDate
// (1792-1800).
//
// His grouping prefers e.sessionId when present, falling back to a
// synthesized "date_YYYY-MM-DD" key from the entry's own timestamp. Our
// entries have no sessionId concept at all yet (not ported - see
// CLAUDE2.md's own note on this), so every entry here takes his fallback
// branch. Functionally this means grouping is by calendar day only for
// us today - honest about the gap, not a redesign of his grouping logic;
// the moment a real sessionId exists, this is the same fallback his own
// code already falls back to.
//
// One real adaptation, not a behavior change: his code safely reads
// "first"/"last" entry in a group by array POSITION, because his own
// sessionHistory array is always kept sorted ascending by ts before this
// runs. Ours arrives from history.list() sorted DESCENDING (newest id
// first) - so this computes min/max timestamp explicitly instead of
// trusting array order. Same grouping result either way, just made
// order-independent since our input order differs from his.

export interface HistoryRowLike {
  id: number;
  timestamp: number;
}

export type PeriodKey = "last7" | "thisYear" | "previous";

export function dateKeyFor(timestampMs: number): string {
  const d = new Date(timestampMs);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// source 1778-1790 (historyByDate): groups, then sorts groups by their
// most-recent entry's timestamp, descending.
export function groupHistoryByDate<T extends HistoryRowLike>(rows: T[]): Array<[string, T[]]> {
  const groups = new Map<string, T[]>();
  const order: string[] = [];
  rows.forEach((r) => {
    const key = dateKeyFor(r.timestamp);
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key)!.push(r);
  });
  return order
    .map((k): [string, T[]] => [k, groups.get(k)!])
    .sort((a, b) => Math.max(...b[1].map((r) => r.timestamp)) - Math.max(...a[1].map((r) => r.timestamp)));
}

export interface PeriodBuckets<T> {
  last7: Array<[string, T[]]>;
  thisYear: Array<[string, T[]]>;
  previous: Array<[string, T[]]>;
}

// source 1801-1813 (groupSessionsByPeriod): raw millisecond diff against
// `now` (NOT day-truncated) - deliberately different math from
// formatHistoryDateLabel below, which IS day-truncated. That asymmetry is
// his own source's real behavior, preserved, not reconciled.
export function groupByPeriod<T extends HistoryRowLike>(
  groups: Array<[string, T[]]>,
  now: Date = new Date()
): PeriodBuckets<T> {
  const thisYear = now.getFullYear();
  const buckets: PeriodBuckets<T> = { last7: [], thisYear: [], previous: [] };
  groups.forEach((g) => {
    const firstTs = Math.min(...g[1].map((r) => r.timestamp));
    const d = new Date(firstTs);
    const diffDays = Math.round((now.getTime() - d.getTime()) / 86400000);
    if (diffDays < 7) buckets.last7.push(g);
    else if (d.getFullYear() === thisYear) buckets.thisYear.push(g);
    else buckets.previous.push(g);
  });
  return buckets;
}

// source 1792-1800 (fmtHistoryDate): day-truncated diff (midnight to
// midnight), unlike groupByPeriod above.
export function formatHistoryDateLabel(rows: HistoryRowLike[], now: Date = new Date()): string {
  const firstTs = rows.length ? Math.min(...rows.map((r) => r.timestamp)) : now.getTime();
  return formatDateKeyLabel(dateKeyFor(firstTs), now);
}

// History panel, Piece B (CLAUDE2.md, 2026-12-09): the date-sidebar no
// longer loads full rows to build itself (that was the 200-row-cap bug)
// - it loads {dateKey, count} pairs instead (history:listDateCounts).
// These two functions classify/label a bare dateKey string directly,
// same math as groupByPeriod/formatHistoryDateLabel above, just without
// needing any row to read a timestamp from - the dateKey string alone
// already fully determines the answer.

export function classifyDateKeyPeriod(dateKey: string, now: Date = new Date()): PeriodKey {
  const d = new Date(dateKey + "T00:00:00");
  const diffDays = Math.round((now.getTime() - d.getTime()) / 86400000);
  if (diffDays < 7) return "last7";
  if (d.getFullYear() === now.getFullYear()) return "thisYear";
  return "previous";
}

export function formatDateKeyLabel(dateKey: string, now: Date = new Date()): string {
  const d = new Date(dateKey + "T00:00:00");
  const todayKey = dateKeyFor(now.getTime());
  const diffDays = Math.round(
    (new Date(todayKey + "T00:00:00").getTime() - new Date(dateKey + "T00:00:00").getTime()) / 86400000
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export interface DateKeyBuckets<T> {
  last7: T[];
  thisYear: T[];
  previous: T[];
}

export function groupDateCountsByPeriod<T extends { dateKey: string }>(
  dateCounts: T[],
  now: Date = new Date()
): DateKeyBuckets<T> {
  const buckets: DateKeyBuckets<T> = { last7: [], thisYear: [], previous: [] };
  dateCounts.forEach((dc) => buckets[classifyDateKeyPeriod(dc.dateKey, now)].push(dc));
  return buckets;
}
