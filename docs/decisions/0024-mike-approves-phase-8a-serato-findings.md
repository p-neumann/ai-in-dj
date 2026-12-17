# 0024 - Mike approves the Phase 8a Serato findings, and his Serato choices for 8b–8e

**Date:** 2026-12-08
**Owner/source:** Mike, email reply to Hannah's "CCDJ Phase 8 (Serato): your OK on a few results + questions" (sent 2026-12-08, CC Ranjish and Dr. Wang)
**Status:** Accepted

## Decision

Mike approved the four Phase 8a findings (`docs/serato-spike.md`, "macOS results (Phase 8a)") and the Deck Watcher risk. This is the human gate in CLAUDE.md §8.4 and §9: Phases 8b–8e may now be built on those findings. The Pro 5.0.0 items are confirmed afterwards, before each piece counts as done (`docs/serato-spike.md`, "Status for 8a").

His answers, by question:

| # | Question | Mike's answer |
|---|---|---|
| 1 | Reading the library | **OK.** Read the **whole Serato library ("All")**, not just what's in crates, **from every Serato folder CCDJ can find**: the Mac's and each connected drive's. Crates are extra information; some DJs don't keep everything in crates. Keep **"add a folder"** as a backup for music outside Serato. *(Changed 2026-12-16: Mike dropped "add a folder"; CCDJ only sees songs in Serato. See decision 0025.)* |
| 2 | Deck detection | **OK.** Auto Seed uses the **most recent load into either deck**. |
| 3 | Drag and drop, counted at drag start | **OK** ("perfect"). |
| 4 | Deck Watcher relies on Serato's private files; shows "unavailable" if an update breaks it | **OK for version 1.** He expects small Serato updates are unlikely to break it. |
| 5 | External drives (VideoDJQ, DJ Downloads) | "I think we're covered, since CCDJ already handles MP3 and MP4 fine." His earlier emails describe the setup: almost all music on the external drive **VideoDJQ**, which has its own Serato folder (`database V2`, `Subcrates`, `Library/location.sqlite`), plus a **DJ Downloads** folder on the Mac's Desktop; mostly mp4 video; CCDJ must handle the drive being unplugged or renamed. |
| 6 | Apple Music / iTunes library | He doesn't use "Show iTunes Library", but other DJs do, so CCDJ should have an **on/off setting** for it. On streaming services, see "Not decided by this record" below. |
| 7 | Crates during a gig | **M3U is the one way** to get a CCDJ crate into Serato, whether Serato is open or closed, "so DJs never wonder where a crate went". He asks for a **handle you drag straight onto Serato's crate panel** (no Finder), with a short tooltip such as "Drag onto Serato's crate panel". |
| 8 | `_Serato_Backup` | Serato makes it automatically as an occasional backup of the Serato folder. **CCDJ reads only Serato's live files, never the backup.** |

## Why

- CLAUDE.md §8.4 and Phase 8a require Mike's approval of the Serato findings before 8b–8e are built on them.
- The choices in the table are Mike's product decisions about what CCDJ reads and how crates reach Serato.

## Consequences

- **8b (library import):** reads the whole library from `~/Library/Application Support/Serato/Library/master.sqlite` **and** every connected drive's Serato library. The drive's `Library/location.sqlite` was not covered by 8a, so it is the first thing to investigate. Skips `_Serato_Backup`. Adds an iTunes/Apple Music on/off setting and keeps "add a folder". Rebuilds full paths and handles a drive that is unplugged or renamed.
- **8c (drag):** a drag counts when it starts (current prototype behavior, R7).
- **8d (Deck Watcher / Auto Seed):** reacts to the most recent **load** on either deck. If Serato's files change and reading fails, CCDJ shows "unavailable" and seeding falls back to manual drops.
- **8e (crates):** **CCDJ does not write `.crate` files.** Crates reach Serato only as an M3U through a drag handle with a tooltip. This replaces the "Serato crate writer" in CLAUDE.md §3.2 and Phase 8e ("Serato `.crate` export with backup of `Subcrates` first"). To test first in 8e, since none of these was covered by 8a:
  1. **Dragging the M3U from CCDJ's own window** (the handle). 8a only dragged an M3U from Finder.
  2. **M3U import on Pro 5.0.0** (Pro check 4).
  3. **A crate name that already exists:** does Serato add to it, make a second crate, or refuse?
  4. **mp4 files in the M3U.** 8a's M3U held mp3s only; Mike's library is mostly mp4.
- **Still to confirm on Mike's Pro 5.0.0** (not blocking the build, see `docs/serato-spike.md`): Pro check 1 must now include an external drive's Serato library; check 4 (M3U drop creates a crate on Pro) matters for 8e. Mike's earlier note that "Serato 5.0 added M3U playlist import" points to yes, but it is untested.

## Not decided by this record

- **Streaming services in Serato as a library source.** Mike: "If it's easy to support more than one, with an on/off for each service, I'd love to launch with several. If it's a lot of extra work, let's start with Spotify and add the others later. Your call." CLAUDE.md §1.2 puts TIDAL and Apple Music in v2.0 and Spotify in v1.0. The team's choice is recorded separately once made.
- Mike's question about the Explicit column (Serato 5.0) came in an earlier email whose text was cut off; not covered here.
