# Phase 8b plan: import the Serato library

**Date:** 2026-12-16 · **Author:** Hannah · **Status:** agreed plan, no code yet
**Based on:** Mike's email of 2026-12-16 ("My Serato library", "Unplugged drives"), decisions 0024 and 0025, `docs/serato-spike.md` (8a macOS results, Windows path rule, external drive on Windows, Pro check 2), and Hannah's 8b choices of 2026-12-11.

## What 8b must do

In Mike's words (2026-12-16):

- CCDJ **finds the Serato library by itself**, including songs on external drives. The DJ shouldn't have to show it where to look or load anything.
- **Each time it opens**, it checks for files added, changed or removed, and updates itself.
- If it can't find the library, it says **"Unable to locate your Serato library"** and lets the DJ browse to it, **only as a last resort**.
- It only sees **songs that are in Serato**, never a downloads folder (decision 0025; "add a folder", 8b-2, is dropped).
- **Offline tracks** (drive not connected) are kept but **never recommended** (decision 0025).

Hannah's choices (2026-12-11): import automatically on launch, in the background, changes only, plus a **Re-import** button; missing drives mark tracks **offline**, never removed; **iTunes / Apple Music off by default** with an on/off setting (decision 0024).

## Where the app is today

- The library comes from a **CSV import** (`apps/desktop/src/main/library/`), which replaces the whole `tracks` table each time (`replaceAllTracks`).
- `tracks.id` is a hash of the **absolute path** (`db/trackId.ts`, decision 0008). Its own comment notes the limit: a drive mounted under another name gives new IDs; the fix belongs with 8b.

## Pieces, in order

| # | Piece | What it does |
|---|---|---|
| 0 | **Merge Ranjish's work** | Merge `origin/ranjish/ccdj-desktop` (27 commits ahead on 2026-12-16) into `hannah/phase8` before any 8b code, so migrations and files don't collide. |
| 1 | **Find the libraries** | The computer's library (`master.sqlite`: Windows `%LOCALAPPDATA%\Serato\Library`, macOS `~/Library/Application Support/Serato/Library`, per the spikes) and **every connected drive** with `_Serato_/Library/location.sqlite` (Windows drive roots, macOS `/Volumes/*`). Never `_Serato_Backup` or `Library/Backups`. Nothing found → "Unable to locate your Serato library" + browse. |
| 2 | **Read them safely** | Copy each database (`.sqlite` + `-wal` + `-shm`) to a temp folder, open the **copy** read-only, never write to Serato's files. Works while Serato is open. |
| 3 | **Rows → tracks** | From `asset`: `artist`, `name` (title), `bpm`, `key` (existing normalizer), `genre`, `year` (text → number), `length_ms` (→ seconds), `dj_play_count`, `time_added` (needed later for Mike's "Recently Added"), `file_name`, `is_missing`. Path = the library's drive root + `portable_id`. A drive's songs come from **that drive's own database**, not from the copy in `master.sqlite`, so nothing is imported twice. iTunes / streaming tracks skipped unless the setting is on (marker to confirm, Pro check 1). |
| 4 | **Stable track IDs** | IDs that survive a drive being renamed or getting another letter: path within the drive + a drive identifier (CLAUDE.md 5.5). **Short check first, then a decision record** (see below). |
| 5 | **Offline** | A drive's tracks are offline when its `_Serato_` folder isn't on any connected drive. Serato's own `is_missing` stays 0 for an unplugged drive (USB check), so CCDJ decides this itself. Offline tracks are kept and never recommended. Where they're filtered is decided here (proposal: the app doesn't send offline tracks to the server, so the server is unchanged). |
| 6 | **Update on launch** | In the background: added, changed and removed tracks only. Removed from Serato → removed from CCDJ; drive unplugged → offline. Plus a **Re-import** button. |
| 7 | **Library tab** | Status (track count, which libraries/drives, offline count), Re-import, "Unable to locate your Serato library" + browse. The CSV import stays **for developers only**, out of Mike's way. |
| 8 | **Checks** | Unit tests on small made-up Serato-shaped databases (never Mike's data); a real-window check with Hannah's USB test stick (`D:\CCDJ-Test` + its `_Serato_`); then macOS with Ranjish, and Mike's first build. |

## Track IDs: the short check (before piece 4's code)

Today's ID hashes the absolute path, so on the Mac a renamed drive (`/Volumes/VideoDJQ` → `/Volumes/VideoDJQ 1`) would turn every song into a "new" track and lose its history and votes. CLAUDE.md 5.5 asks for the path relative to its library root + a volume identifier. To decide which identifier:

1. **Windows:** the volume serial number (the USB stick's is readable), and whether it survives replugging.
2. **macOS (Ranjish):** the volume UUID of his test stick (`diskutil info` on it), and whether it survives a rename and a replug.
3. **Serato's files:** whether a drive's `_Serato_` holds its own stable ID (the stick's `location.sqlite` didn't show one; `master.sqlite`'s `location` uuid for the stick wasn't found on the stick).
4. **Existing IDs:** what changing the scheme means for data already stored (history, votes, Do Play / Do Not Play), and a migration if needed.

Then a decision record, superseding 0008 where needed.

## Waiting on

- **Ranjish's Pro check 1 / 1b** (2026-12-16 or 17): Pro's library folder and tables vs Lite, the iTunes marker, how a drive looks on the Mac. Pieces 1–3 can start before.

## Not in 8b

- Enrichment (separate design), Deck Watcher (8d), M3U crate drag (8e), filling shortfalls from a streaming service (decision 0025, not decided).
