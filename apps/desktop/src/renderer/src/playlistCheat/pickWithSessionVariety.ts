// Step 2b (CLAUDE2.md) - the exclusion half of source's
// pickWithSessionVariety (lines 4755-4773). Step 2a already added the
// shuffle half (matchPlaylist.ts); this file adds the rest: exclude
// anything already shown for this exact source track this session,
// falling back to repeats rather than coming up short, then record
// what gets shown.
//
//   var pickWithSessionVariety=function(pool,n,keyPrefix){
//     var srcKey=keyPrefix+((pool.spotifyTrack.artist||"")+"|"+pool.spotifyTrack.name).slice(0,120);
//     var shownSet=crateShownTracks[srcKey]||{};
//     var shuffled=shuffleArr(pool.dedupedCandidates.slice());
//     var fresh=shuffled.filter(function(t){return!(shownSet[t.location]||shownSet[getDisplayName(t)]);});
//     var usable=fresh.length>=n?fresh:shuffled; // if we've exhausted fresh options, fall back to full (shuffled) pool rather than come up short
//     var picks=usable.length<=n?usable:localDiversePick(usable,n);
//     setCrateShownTracks(function(prev){
//       var next={...prev};
//       var existing=resetIfOverCap(next[srcKey]);
//       var updated={...existing};
//       picks.forEach(function(t){
//         if(t.location)updated[t.location]=true;else updated[getDisplayName(t)]=true;
//       });
//       next[srcKey]=updated;
//       return next;
//     });
//     return picks;
//   };
//
// Decided (Ranjish, 2026-12-09): port his actual shortfall choice -
// repeats allowed, NOT fewer. His own comment says so directly: "if
// we've exhausted fresh options, fall back to full (shuffled) pool
// rather than come up short." This does NOT follow the playCountMode.js
// deep-mode "fewer but honest" precedent, and deliberately so - deep
// mode is about avoiding tracks that don't FIT the request; this is
// about tracks that fit fine but have already been shown. See
// CLAUDE2.md's Decisions table for the full reasoning - do not "fix"
// this into fewer-but-honest later without reading that first.
//
// Real adaptation forced by our data, not a choice: CcdjLibraryRow has
// no `location` field at all (Phase 5 piece 2's deliberate lean-
// transfer design - getAllTracksForLibrary never sends it). Mike's
// t.location||getDisplayName(t) two-tier key can only ever be
// getDisplayName(t) here - there is no location to prefer.
//
// CRATE_STALE_CAP/resetIfOverCap: source lines 59-60, same constant and
// same meaning as the server's own Crate Cheat copy (sessionStore.js) -
// a different mechanism (this one is client-side, Crate Cheat's is
// server-side), same cap value, ported independently per CLAUDE.md 5.4.

import { localDiversePick } from "./localDiversePick.ts";

export const CRATE_STALE_CAP = 100;

export type ShownSet = Record<string, true>;
export type ShownTracksMap = Record<string, ShownSet>;

function resetIfOverCap(existing: ShownSet | undefined): ShownSet {
  return existing && Object.keys(existing).length >= CRATE_STALE_CAP ? {} : existing || {};
}

// "pl:" matches source's own keyPrefix for buildFromPlainText/
// buildFromSpotify (both pass "pl:" - the same prefix for both, which
// is why the same song shows up excluded across either build path, not
// just within one).
export function srcKeyFor(sourceArtist: string, sourceName: string): string {
  return "pl:" + `${sourceArtist || ""}|${sourceName}`.slice(0, 120);
}

function shownKeyFor(t: { displayName: string }): string {
  return t.displayName;
}

// The write half: merge freshly-picked tracks into a song's shown set,
// applying the stale-cap reset first (source's setCrateShownTracks
// callback, lines 4762-4771). Exported on its own - used internally by
// pickWithSessionVariety below, and directly by matchPlaylist.ts's
// recordShownTracks (which has real picks already in hand and has no
// reason to re-run the filter/shortfall logic to get them recorded).
export function recordShown<T extends { displayName: string }>(picks: T[], shownSet: ShownSet): ShownSet {
  const existing = resetIfOverCap(shownSet);
  const updated: ShownSet = { ...existing };
  picks.forEach((t) => {
    updated[shownKeyFor(t)] = true;
  });
  return updated;
}

export interface SessionVarietyResult<T> {
  picks: T[];
  updatedShownSet: ShownSet;
}

export function pickWithSessionVariety<T extends { displayName: string }>(
  shuffledCandidates: T[],
  n: number,
  shownSet: ShownSet
): SessionVarietyResult<T> {
  const fresh = shuffledCandidates.filter((t) => !shownSet[shownKeyFor(t)]);
  const usable = fresh.length >= n ? fresh : shuffledCandidates;
  const picks = usable.length <= n ? usable : localDiversePick(usable, n);

  return { picks, updatedShownSet: recordShown(picks, shownSet) };
}
