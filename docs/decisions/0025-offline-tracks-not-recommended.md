# 0025 - Offline tracks are not recommended; CCDJ only sees songs in Serato

**Date:** 2026-12-16
**Owner/source:** Mike.
1. Pro check 2 video call (2026-12-16, 3:30pm; Hannah, Ranjish, Mike): Hannah proposed "no" as the default for offline tracks; Mike agreed. Notes: `docs/serato-spike.md`, "Mike's answers on the call".
2. His follow-up email the same evening, putting the call in writing: "CCDJ should never recommend songs from a drive that isn't connected, since they won't load", and CCDJ "should only see songs that are in Serato, never a downloads folder."

**Status:** Accepted
**Category (CLAUDE.md 1.7):** Musical behavior. Both parts change which tracks can be recommended, so they need Mike's recorded approval; this record is that approval.
**Supersedes:** part of decision 0024 (row 1: "Keep 'add a folder' as a backup for music outside Serato").

## Context

From 8b on, CCDJ imports Mike's library from Serato, including tracks on external drives such as VideoDJQ (decision 0024). Hannah's 8b choice (2026-12-11): when a drive is unplugged or renamed, its tracks are kept in CCDJ's library and marked **offline**, never removed. The prototype had no concept of offline tracks: every imported track could be recommended.

Decision 0024 also kept an "add a folder" option (planned as piece 8b-2) so CCDJ could see music outside Serato, mainly Mike's `~/Desktop/DJ Downloads` folder. On the 2026-12-16 call Mike said new downloads go into Serato right away.

## Decision

1. **Tracks marked offline are not recommended** while they are offline. They stay in CCDJ's library and come back as soon as their drive is connected again.
2. **CCDJ only sees songs that are in Serato.** No "add a folder" for music outside Serato, and never a downloads folder: a song Serato doesn't know can't be loaded on a deck. **Piece 8b-2 is dropped.**
   Mike's email doesn't name "add a folder"; dropping it is our reading of "only songs that are in Serato, never a downloads folder", since that option existed only for music outside Serato. To be confirmed with Mike in one line in the next email; if he still wants it, this part is reopened.

This does not remove the last-resort browse in 8b: if CCDJ can't find the Serato library by itself, it shows "Unable to locate your Serato library" and lets the DJ browse **to the Serato library** (Mike's email, 2026-12-16). That points CCDJ at Serato's files; it doesn't add music from elsewhere.

## Not decided by this record

- **Filling a shortfall from a streaming service.** Mike said that if CCDJ ends up using a streaming service (e.g. Spotify), he'd want a shortfall filled from it; it doesn't need to be in the beta ("if it's easy to include, that would be amazing"). Which streaming services are used is still open (decision 0024, "Not decided by this record"; CLAUDE.md v1 scope is Spotify for playlist import and metadata only). Needs its own decision.
- **Where offline tracks are filtered** (candidate selection on the server, or before sync) and how other features treat them (Crate Cheat, Playlist Cheat matching, search, thumbs-up versions). To be settled in the 8b design.
- How offline tracks are shown in the Library tab.

## Why

- Mike can't play a track whose drive isn't connected, or a song that isn't in Serato, so recommending it is a wasted slot at a gig.
- Keeping offline tracks (instead of deleting them) means unplugging a drive doesn't lose any data or history.

## Consequences

- 8b must record each track's online/offline state, and the recommendation path must exclude offline tracks.
- **CCDJ has to detect offline drives itself.** The USB check (`docs/serato-spike.md`, "External drive on Windows (8b Step B)") showed that Serato hides an unplugged drive's tracks but keeps `is_missing = 0` for them, so Serato's own flag can't be used. CCDJ marks a drive's tracks offline when that drive's `_Serato_` folder isn't on any connected drive.
- With a drive unplugged, fewer tracks are available, so a batch may return fewer than 10 results more often. How shortfalls are handled stays as the prototype does it until Mike's "10 songs every time" request (his email 2026-12-16) is designed and recorded separately.
- Decision 0024's "add a folder" line no longer applies; 0024 gets a one-line pointer to this record.
