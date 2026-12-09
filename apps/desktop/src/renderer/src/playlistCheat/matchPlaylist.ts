// Orchestrates the plain-text Playlist Cheat flow: parse -> find every
// matching version of each song in the library -> pick N diverse
// versions per song, excluding anything already shown this session.
// Mirrors the source's buildFromPlainText (source lines 4943-4972)
// minus the double-requestAnimationFrame paint-timing workaround (a
// browser-freeze fix specific to the artifact sandbox, irrelevant to
// Electron's renderer).
//
// Vibe Prompt type-lock (piece 15, 2026-11-12): source combines the
// DJ's permanent Style Profile with this tab's own Vibe Prompt text
// (styleProfile+" "+spotifyPrompt, line 4522) before parsing a type
// lock out of it - see typeLock.ts's getSavedStyleProfile for why that
// fold-in reads localStorage directly.
//
// Step 2a (shuffle) + step 2b (exclusion), CLAUDE2.md - both halves of
// source's pickWithSessionVariety (lines 4746-4772, quoted in full in
// pickWithSessionVariety.ts's own header). Shuffle happens here, before
// handing candidates to pickWithSessionVariety, matching his own
// `shuffled=shuffleArr(pool.dedupedCandidates.slice())` - the exclusion/
// shortfall/recording logic lives in pickWithSessionVariety.ts.
//
// shownTracks is read-only here (filtering what NOT to pick); this
// function does not update it - that's the caller's job
// (recordShownTracks below), kept separate per Ranjish's "don't bundle
// the state lift, the shuffle, and the no-repeat rule into one change"
// instruction - reading and writing shownTracks are two different
// pieces of logic even though they ship in the same step (2b).

import { parsePlainText } from "./parsePlainText.ts";
import { buildCandidatePools } from "./buildCandidatePools.ts";
import { shuffleArr } from "./shuffleArr.ts";
import { pickWithSessionVariety, recordShown, srcKeyFor, type ShownTracksMap, type ShownSet } from "./pickWithSessionVariety.ts";
import { detectStyleTypeLock, getSavedStyleProfile } from "./typeLock.ts";

export interface MatchedResult {
  sourceArtist: string;
  sourceName: string;
  matches: CcdjLibraryRow[];
}

export function matchPlaylistFromPlainText(
  text: string,
  library: CcdjLibraryRow[],
  resultCount: number,
  vibePromptText = "",
  shownTracks: ShownTracksMap = {}
): MatchedResult[] {
  const sourceTracks = parsePlainText(text);
  const typeLock = detectStyleTypeLock(`${getSavedStyleProfile()} ${vibePromptText}`);
  const pools = buildCandidatePools(sourceTracks, library, typeLock);
  return pools.map((p) => {
    const shuffled = shuffleArr(p.dedupedCandidates);
    const shownSet: ShownSet = shownTracks[srcKeyFor(p.spotifyTrack.artist, p.spotifyTrack.name)] || {};
    const { picks } = pickWithSessionVariety(shuffled, resultCount, shownSet);
    return { sourceArtist: p.spotifyTrack.artist, sourceName: p.spotifyTrack.name, matches: picks };
  });
}

// The write half: the screen calls this AFTER matchPlaylistFromPlainText
// to record what was just shown, then saves the result into
// PlaylistCheatWork.shownTracks. Kept as its own function (not folded
// into matchPlaylistFromPlainText's return value) so the read and write
// sides of this session-variety mechanism stay two separately-testable
// pieces of logic, same reasoning as the module header above.
export function recordShownTracks(results: MatchedResult[], shownTracks: ShownTracksMap): ShownTracksMap {
  let next = shownTracks;
  for (const r of results) {
    const key = srcKeyFor(r.sourceArtist, r.sourceName);
    next = { ...next, [key]: recordShown(r.matches, next[key] || {}) };
  }
  return next;
}
