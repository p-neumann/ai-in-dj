// Session history (migration 4): Mike's evaluation dataset (CLAUDE.md 6.5).
// Each entry is stored whole, as JSON, in the shape the caller gives it.
// appendHistoryEntry, updateHistoryEntry and listHistory come from Ranjish
// Kumar's ranjish/ccdj-desktop branch (pieces 20-22), combined with the
// entry_id column from migration 4. The prototype changes an entry after it
// is written (logResultsForSeed, logOutcome on drag or vote, setEntryNote),
// so the screen keeps the row id that append returns and patches by it.
// No size cap: the prototype's 300 was a storage limit, not a retention
// policy (R23, Mike to decide).

import type Database from "better-sqlite3";

export interface HistoryRow {
  id: number;
  timestamp: number;
  entry: unknown;
}

// The entry's own "id" field, when it has a string one (CLAUDE.md 6.5).
// Stored in entry_id; empty (NULL) when the entry has none.
function entryIdOf(entry: unknown): string | null {
  if (entry && typeof entry === "object" && "id" in entry) {
    const id = (entry as { id: unknown }).id;
    if (typeof id === "string" && id !== "") return id;
  }
  return null;
}

// Returns the new row's id, which updateHistoryEntry takes. Source's own
// logOutcome/setEntryNote (lines 1656-1666, 1772-1777) find the entry to
// patch by searching backwards for a result with the same NAME; the screen
// here already knows which fetch it is reacting to, so it hands this id
// back instead, which is more precise (two fetches can share a result name).
export function appendHistoryEntry(db: Database.Database, entry: unknown): number {
  const result = db
    .prepare("INSERT INTO history (timestamp, entry, entry_id) VALUES (?, ?, ?)")
    .run(Date.now(), JSON.stringify(entry), entryIdOf(entry));
  return Number(result.lastInsertRowid);
}

// Shallow merge (Object.assign semantics, same as the source's own update
// functions), not a deep patch: the caller sends the full replacement value
// for each top-level field it changes (e.g. the whole updated `results`
// array). Returns false, and changes nothing, for an unknown id: an update
// never creates an entry. entry_id is kept in step with the merged entry.
export function updateHistoryEntry(db: Database.Database, id: number, patch: Record<string, unknown>): boolean {
  const row = db.prepare("SELECT entry FROM history WHERE id = ?").get(id) as { entry: string } | undefined;
  if (!row) return false;
  const next = { ...JSON.parse(row.entry), ...patch };
  db.prepare("UPDATE history SET entry = ?, entry_id = ? WHERE id = ?").run(JSON.stringify(next), entryIdOf(next), id);
  return true;
}

export function listHistory(db: Database.Database, limit: number): HistoryRow[] {
  const rows = db
    .prepare("SELECT id, timestamp, entry FROM history ORDER BY id DESC LIMIT ?")
    .all(limit) as Array<{ id: number; timestamp: number; entry: string }>;
  return rows.map((r) => ({ id: r.id, timestamp: r.timestamp, entry: JSON.parse(r.entry) }));
}
