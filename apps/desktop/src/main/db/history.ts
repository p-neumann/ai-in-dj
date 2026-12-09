// A generic history log (step 4). Stores whatever JSON-serializable entry
// it's given - the real session-history shape (CLAUDE.md Section 6.5)
// gets written here once real Track Cheat sessions exist (step 5); this
// layer doesn't need to know that shape in advance.

import type Database from "better-sqlite3";

export interface HistoryRow {
  id: number;
  timestamp: number;
  entry: unknown;
  // B1/B5 (CLAUDE2.md, 2026-12-09): real columns, not part of the entry
  // blob - source's setEntryNote (1772-1777) and sessionTag (1628) are
  // both their own concepts, not Track-Cheat-result data, and a real
  // column lets a future export/filter query by either without parsing
  // every entry blob in the table.
  note: string | null;
  sessionTag: string | null;
}

function rowToHistoryRow(r: { id: number; timestamp: number; entry: string; note: string | null; sessionTag: string | null }): HistoryRow {
  return { id: r.id, timestamp: r.timestamp, entry: JSON.parse(r.entry), note: r.note, sessionTag: r.sessionTag };
}

// Piece 20 (History panel, Piece A - recording, 2026-11-14) - now
// returns the new row's real id. Source's own logOutcome/setEntryNote
// (lines 1656-1666, 1772-1777) find the entry to patch by searching
// backwards through history for a result matching by NAME, since his
// app has no better handle available. We don't need that heuristic -
// the renderer already knows exactly which fetch it's reacting to, so
// it can hand this id straight back for updateHistoryEntry below,
// which is more precise than his own name-search (two different
// fetches can legitimately share a result name).
//
// B5 (2026-12-09): optional sessionTag, stamped in AT CREATION - matches
// source line 1628 (`sessionTag:currentSessionTag||null` baked into the
// entry object the moment it's built), not something patched in after
// the fact. Defaults to null so every existing call site is unaffected.
export function appendHistoryEntry(db: Database.Database, entry: unknown, sessionTag: string | null = null): number {
  const result = db
    .prepare("INSERT INTO history (timestamp, entry, sessionTag) VALUES (?, ?, ?)")
    .run(Date.now(), JSON.stringify(entry), sessionTag);
  return Number(result.lastInsertRowid);
}

// New this piece - didn't exist before. Source's logResultsForSeed/
// logOutcome/setEntryNote are all PATCHES to an entry already written
// by logSeedEvent, not fresh appends - our history table had no way
// to do that at all until now. A shallow merge (Object.assign
// semantics, same as his own update functions), not a deep patch -
// the caller sends the full replacement value for whichever top-level
// field(s) it's changing (e.g. the whole updated `results` array, not
// a single result's delta), same division of responsibility his own
// code uses.
//
// B1/B5 (2026-12-09): `note` and `sessionTag` are pulled OUT of the
// patch and written to their real columns instead of being merged into
// the entry blob - everything else in the patch still merges into the
// blob exactly as before. One real home for each, not two.
export function updateHistoryEntry(db: Database.Database, id: number, patch: Record<string, unknown>): boolean {
  const row = db.prepare("SELECT entry FROM history WHERE id = ?").get(id) as { entry: string } | undefined;
  if (!row) return false;

  const { note, sessionTag, ...blobPatch } = patch;
  const sets: string[] = [];
  const params: Record<string, unknown> = { id };

  if (Object.keys(blobPatch).length > 0) {
    const entry = JSON.parse(row.entry);
    const next = { ...entry, ...blobPatch };
    sets.push("entry = @entry");
    params.entry = JSON.stringify(next);
  }
  if ("note" in patch) {
    sets.push("note = @note");
    params.note = (note as string | null) ?? null;
  }
  if ("sessionTag" in patch) {
    sets.push("sessionTag = @sessionTag");
    params.sessionTag = (sessionTag as string | null) ?? null;
  }

  if (sets.length > 0) {
    db.prepare(`UPDATE history SET ${sets.join(", ")} WHERE id = @id`).run(params);
  }
  return true;
}

export function listHistory(db: Database.Database, limit: number): HistoryRow[] {
  const rows = db
    .prepare("SELECT id, timestamp, entry, note, sessionTag FROM history ORDER BY id DESC LIMIT ?")
    .all(limit) as Array<{ id: number; timestamp: number; entry: string; note: string | null; sessionTag: string | null }>;
  return rows.map(rowToHistoryRow);
}

// B6 (CLAUDE2.md, 2026-12-09) - "Export All History" must mean ALL.
// Guaranteed by construction, not by a large enough number: there is no
// LIMIT clause anywhere in this query, and no limit PARAMETER exists on
// this function's signature for a caller to misuse. Tested against 500
// rows in history.test.js - well past the old 200-row cap just fixed
// and Mike's own never-ported 300-row cap (R23).
export function listAllHistory(db: Database.Database): HistoryRow[] {
  const rows = db
    .prepare("SELECT id, timestamp, entry, note, sessionTag FROM history ORDER BY id ASC")
    .all() as Array<{ id: number; timestamp: number; entry: string; note: string | null; sessionTag: string | null }>;
  return rows.map(rowToHistoryRow);
}

// B6 - source's clearHistory (1667) is one line, no confirmation at
// all: setSessionHistory([]);persistHistory([]). The confirmation is
// built in the renderer (HistoryPopup.tsx), a deliberate deviation per
// Ranjish's explicit instruction, not a port. This function itself
// stays a bare, unconditional delete - the safety belongs at the one
// point a human decides, not duplicated here.
export function clearAllHistory(db: Database.Database): number {
  return db.prepare("DELETE FROM history").run().changes;
}

export interface HistoryDateCount {
  dateKey: string; // "YYYY-MM-DD", local calendar day
  count: number;
}

// History panel, Piece B (CLAUDE2.md, 2026-12-09) - replaces loading
// every row to build the date sidebar. SQLite's own date() function
// with the 'localtime' modifier groups by the same LOCAL calendar day
// historyPeriods.ts's dateKeyFor already uses (both zero-pad to
// "YYYY-MM-DD"), and GROUP BY here never reads the entry column at
// all - this is the "cheap" half of load-dates-then-load-one-date.
export function listHistoryDateCounts(db: Database.Database): HistoryDateCount[] {
  return db
    .prepare(
      `SELECT date(timestamp / 1000, 'unixepoch', 'localtime') AS dateKey, COUNT(*) AS count
       FROM history
       GROUP BY dateKey
       ORDER BY dateKey DESC`
    )
    .all() as HistoryDateCount[];
}

// The second half: full rows (with entry) for exactly one calendar day,
// fetched only when the DJ actually clicks that date - never capped,
// because it was never loading "everything" to begin with. Same date()
// expression as listHistoryDateCounts above, so a row can never land in
// a different bucket between the count and the detail fetch.
//
// B5 (2026-12-09): updated to select/return note and sessionTag too,
// same as listHistory above - a row looks the same regardless of which
// of these two functions found it.
export function listHistoryByDate(db: Database.Database, dateKey: string): HistoryRow[] {
  const rows = db
    .prepare(
      `SELECT id, timestamp, entry, note, sessionTag FROM history
       WHERE date(timestamp / 1000, 'unixepoch', 'localtime') = ?
       ORDER BY id DESC`
    )
    .all(dateKey) as Array<{ id: number; timestamp: number; entry: string; note: string | null; sessionTag: string | null }>;
  return rows.map(rowToHistoryRow);
}
