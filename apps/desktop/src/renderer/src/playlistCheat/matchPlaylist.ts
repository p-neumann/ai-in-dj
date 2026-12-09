// Orchestrates the plain-text Playlist Cheat flow: parse -> find every
// matching version of each song in the library -> pick N diverse
// versions per song. Mirrors the source's buildFromPlainText (source
// lines 4943-4972) minus the double-requestAnimationFrame paint-timing
// workaround (a browser-freeze fix specific to the artifact sandbox,
// irrelevant to Electron's renderer) and minus pickWithSessionVariety's
// cross-build "don't repeat this session" EXCLUSION tracking, still
// deferred to step 2b (CLAUDE2.md) - this step (2a) only adds the
// shuffle half of that function.
//
// Vibe Prompt type-lock (piece 15, 2026-11-12): source combines the
// DJ's permanent Style Profile with this tab's own Vibe Prompt text
// (styleProfile+" "+spotifyPrompt, line 4522) before parsing a type
// lock out of it - see typeLock.ts's getSavedStyleProfile for why that
// fold-in reads localStorage directly.
//
// Step 2a shuffle (CLAUDE2.md): source's pickWithSessionVariety (lines
// 4746-4753, 4755-4772) -
//   "localDiversePick above is a fully deterministic greedy algorithm —
//   same input candidates always produce the same output, every single
//   run... that comes entirely from the crateShownTracks session-
//   history pattern... plus a shuffle before the deterministic sort.
//   Playlist Cheat never had either piece wired in. This function ports
//   both: shuffle the candidate pool first (so ties broken by the
//   stable sort differ every run)..."
//   var shuffled=shuffleArr(pool.dedupedCandidates.slice());
//   ...
//   var picks=usable.length<=n?usable:localDiversePick(usable,n);
// His own code shuffles UNCONDITIONALLY, even in the "fewer candidates
// than requested" case (usable, when <=n, is still the shuffled array,
// never the raw library-filter-order one) - ported the same way below;
// the "library-filter order" comment this replaced described what
// happened by default before any shuffle existed, not a deliberate
// choice to skip shuffling when nothing needs picking between.

import { parsePlainText } from "./parsePlainText.ts";
import { buildCandidatePools } from "./buildCandidatePools.ts";
import { localDiversePick } from "./localDiversePick.ts";
import { shuffleArr } from "./shuffleArr.ts";
import { detectStyleTypeLock, getSavedStyleProfile } from "./typeLock.ts";

export interface MatchedResult {
  sourceArtist: string;
  sourceName: string;
  matches: CcdjLibraryRow[];
}

export function matchPlaylistFromPlainText(text: string, library: CcdjLibraryRow[], resultCount: number, vibePromptText = ""): MatchedResult[] {
  const sourceTracks = parsePlainText(text);
  const typeLock = detectStyleTypeLock(`${getSavedStyleProfile()} ${vibePromptText}`);
  const pools = buildCandidatePools(sourceTracks, library, typeLock);
  return pools.map((p) => {
    const shuffled = shuffleArr(p.dedupedCandidates);
    const picks = shuffled.length <= resultCount ? shuffled : localDiversePick(shuffled, resultCount);
    return { sourceArtist: p.spotifyTrack.artist, sourceName: p.spotifyTrack.name, matches: picks };
  });
}
