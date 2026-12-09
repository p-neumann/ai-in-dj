// Client-side library search (CLAUDE.md Section 5.4: library search is
// acceptable, unprotected client-side logic). Pure on purpose - testable
// directly with node:test, no React/DOM needed.
//
// Same fields the measured SQL benchmark searched (displayName/artist/
// title) - the real database LIKE-search timing that justified this
// architecture stays directly comparable to what this function does.
//
// Fuzzy/typo fallback (CLAUDE2.md, Phase 5): ported from source lines
// 1933-1955 (sortedLibrary). Mike's own dated comment there (v1.0.22014,
// 9/11/26): plain substring search had zero spelling tolerance -
// "booty wurk" never matches "Booty Work" because that literal phrase
// never appears. Fuzzy only runs when the exact stage above finds
// NOTHING - a deliberate exact phrase search still behaves exactly as
// before. This is fallback-only, same as Track Cheat's resolveSeedTrack
// and Playlist Cheat's buildCandidatePools - consistent with our own
// precedent, not inventing a fourth behaviour.
//
// Reuses shared/fuzzyMatch.ts's fuzzyEq (already promoted there, used by
// both those features) - no new typo-tolerance math.
//
// Deliberately NOT cached (Ranjish's call): a per-track word-split cache
// would cut this fallback's worst case roughly in half, but it's new
// state that must be invalidated on every library import/reload, and a
// stale-cache bug there would cost far more than the ~150ms this path
// already only runs on the keystrokes where exact substring found
// nothing. Revisit only if real use shows it's actually too slow.
//
// One real extension beyond his literal 2-field rule (displayName+
// artist only): this checks title too, matching the exact stage right
// above it, which already treats all three fields as one match target.

import { fuzzyEq } from "../shared/fuzzyMatch.ts";

function wordsOf(text: string): string[] {
  return text.split(/[^a-z0-9]+/i).filter((w) => w.length > 1);
}

export function filterTracks(tracks: CcdjLibraryRow[], term: string): CcdjLibraryRow[] {
  const q = term.trim().toLowerCase();
  if (!q) return tracks;

  const exact = tracks.filter(
    (t) => t.displayName.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q) || t.title.toLowerCase().includes(q)
  );
  if (exact.length) return exact;

  const qWords = wordsOf(q);
  if (!qWords.length) return exact;

  return tracks.filter((t) => {
    const targetWords = wordsOf(`${t.displayName} ${t.artist} ${t.title}`.toLowerCase());
    return qWords.every((qw) => targetWords.some((tw) => tw.includes(qw) || fuzzyEq(qw, tw)));
  });
}
