# Serato feasibility spike (Phase 2S)

**Status: all four checks have answers on Windows / Serato DJ Lite.** Sessions
on 2026-10-07 and 2026-10-12/13. Checks 2, 3 and 4 answered on this platform
(check 2 including a live read while Serato runs); check 1 partly answered
(path rule open). Nothing is confirmed on macOS or Mike's version — see
"Questions for Mike". The 2026-10-12 session
re-ran the load/play tests with a corrected method and **overturned several
2026-10-07 conclusions** — see "What changed on 2026-10-12" below.

**Update 2026-12-07: Phase 8a re-run on macOS** (Serato DJ Lite 5.1.0,
macOS 27.0, tested by Ranjish 2026-11-23/24). All four checks are feasible
on that setup and nothing is blocked; see "macOS results (Phase 8a)" below.
Still **not** confirmed on Mike's Serato DJ Pro 5.0.0 / macOS Sonoma, and
Mike has **not yet approved** the findings (CLAUDE.md §9 human gate for
8b–8e).

**Update 2026-12-08: Mike approved the 8a findings** (decision 0024), so
8b–8e can be built. His setup and choices are in "Mike's setup and answers"
below. Two of them change the plan: almost all his music is on an external
drive with **its own Serato library**, which 8a never looked at, and CCDJ
will **not write `.crate` files** (M3U only).

**Update 2026-12-09: Windows path rule found** (`C:/` + `portable_id`, 19 of
19 files); see "Windows path rule (8b Step A)" below. External drives are
still open.

**Environment for every finding below:** Serato DJ **Lite 4.0.10.213**
(version as recorded by Serato itself in `history_entry.app_version`),
Windows 11, against Serato's own bundled demo tracks and scratch samples — a
disposable set, never a real collection. CLAUDE.md 8.1 warns the folder layout
may differ on macOS, and the product owner runs the full version, so
**everything here is provisional until re-confirmed in Phase 8a**.

**Method (2026-10-12, corrected):** snapshot every file under both Serato
locations (below) with true size and SHA-256, perform exactly one action in
Serato, snapshot again, diff; for the log, print only appended lines, with the
periodic `AudioRenderSummary` / `FrameRenderSummary` / `PerformanceMetrics`
noise filtered out. An idle baseline (40 s, no action) changed only the log,
and only with noise. Serato's databases were inspected only as **byte-identical
copies** (SHA-256 verified), opened read-only. Checks 1 and 2 wrote nothing
to either Serato location. Check 4 wrote test crate files only, after a
hash-verified backup of both locations taken with Serato closed, and both
locations were restored from that backup afterwards (45 files verified
byte-identical) — see check 4. Check 3's drag-out test caused Serato itself to
add one demo track to a demo crate and log new deck loads (not reverted;
restorable from the same backup).

**Correction to the 2026-10-07 method:** it compared directory listings. On
Windows the listed size and modification time of a file another process holds
open can lag well behind its real state (observed: the listing reported a log
last written at 21:53 while it contained lines from 22:08). "File X did not
change" conclusions from 2026-10-07 are therefore unreliable. The 2026-10-12
method opens each file with shared read access and measures it directly.

Time box per CLAUDE.md: ~3 working days.

## The two Serato locations

| Location | What it is |
|---|---|
| `%LOCALAPPDATA%\Serato\Library\master.sqlite`, `root.sqlite` | **Serato's live library** — SQLite databases. `master.sqlite` runs in WAL mode while Serato is open (`master.sqlite-wal` / `-shm` side files appear on launch and are folded back in on quit). |
| `%USERPROFILE%\Music\_Serato_\` | `database V2`, `Subcrates\*.crate`, `neworder.pref`, `Logs\`, and others. `database V2` and the crates are an **export** of the SQLite library, written on quit when the library changed during the session (log: `Dbv2: Exporting DBv2 library to '…\_Serato_'`; every crate file rewritten at the same moment). Changes to these files made while Serato is closed are **imported** on the next launch. `neworder.pref` is the crate display order (UTF-16 text, one `[crate]Name` line per crate). |

CLAUDE.md 8.3 expected the library database and crates in `_Serato_` only. That
is true of the *export*; the source of truth in this version is the SQLite
library. Do not read `%LOCALAPPDATA%\Serato\Serato DJ\user_tokens.json` (Serato
account tokens) — this spike never opened it, and no CCDJ code should.

## Checks to run (CLAUDE.md Section 8.4)

### 1. Library access
Can we list tracks and crates from Serato's own files? Which fields are
available (path, BPM, key, play count)?
- **Result:** Fields located (schema read from a copy); paths and crate
  membership not yet worked through.
- **Evidence:**

  `master.sqlite` table `asset` has, among others: `file_name`, `location_id`,
  `portable_id`, `artist`, `name` (title), `bpm`, `key`, `genre`, `year`,
  `length_sec`, `dj_play_count`, `dj_recently_played`, `time_added`,
  `is_missing`, `is_corrupt`. Crates appear to be `container` +
  `container_asset`; drive roots appear to be `location` (`path`, `uuid`).
  Sample row: `ScratchBeat1.mp3 · Serato · Scratch Beat 1 · bpm 100 · key Am ·
  Hip Hop/Rap · 2021`. On the demo tracks `length_sec` was null and several
  fields were empty, so field coverage on a real library is unknown.

  The `_Serato_` export (`database V2`, `.crate` files) still exists and is the
  format community parsers target; it has not been parsed either.

  **Still to do:** work out the full-path rule (`location.path` +
  `portable_id`?), crate membership, and whether reading SQLite or the export
  is the better import path.

### 2. Deck load detection
When a track is loaded on a deck, does any file on disk change? How fast?
Can deck 1 vs deck 2 be told apart? Does it only change on play, not load?
- **Result:** Load is detectable, **with deck identity, via the database —
  read live while Serato runs, within ~1 s.** The log detects the load but not
  the deck. Play probably increments a play counter (unconfirmed).
- **Evidence (2026-10-12):**

  | Action (time) | Log | Database |
  |---|---|---|
  | Load fresh track on deck 1 (22:24:20) | `[View] The cache '…/SweepUp.mp3' was requested` ×4, then `[Library] Adding entry to history session with id 3` | `master.sqlite-wal` grew ~692 KB; `master.sqlite`, `root.sqlite` changed |
  | Play ~10 s, then pause (one write seen, 22:25:30) | No path, no history line — only a generic keyboard-shortcut notification | `master.sqlite-wal` rewritten (same size), `root.sqlite` changed |
  | Load fresh track on deck 2 (22:26:36) | Same two lines, same format, ×1 — **no deck named** | written at load time |
  | Load Sweep Up (already loaded once) on deck 2, replacing Scratch Beat 1 (22:28:37) | `[Library] Updating entry with id 5`, then the same cache + history lines | written at load time |

  Read from a copy after quit, `master.sqlite` → `history_entry` (one row per
  load) matches every action exactly:

  | id | file_name | deck | start_time | end_time |
  |---|---|---|---|---|
  | 4 | SweepUp.mp3 | 1 | 22:24:20 | 22:30:50 (quit) |
  | 5 | ScratchBeat1.mp3 | 2 | 22:26:36 | 22:28:37 (replaced) |
  | 6 | SweepUp.mp3 | 2 | 22:28:37 | 22:30:50 (quit) |

  The 2026-10-07 rows also match that session (Hey You → deck 1, Oww → deck 2).
  Other columns: `session_id` (→ `history_session`), `asset_id` (→ `asset`),
  `played`, `app_name`, `app_version`, `device`, `notes`.

  Findings:
  - **Deck identity is recoverable from `history_entry.deck`.** It is not in the
    log: the deck 1 and deck 2 log lines are identical apart from the path.
  - **The log path line fires on every load**, including a second load of the
    same track — it is not first-time-only caching. Repeat count varies (×4,
    ×1), so a log watcher must de-duplicate.
  - **`end_time` is written when a track leaves a deck** (replaced or quit); the
    log's `Updating entry with id N` line is that write.
  - **`played = 1` does not mean audio played.** Scratch Beat 1 was never
    played and has `played = 1`.
  - **Play probably increments `asset.dj_play_count`**: Sweep Up (played) = 1,
    Scratch Beat 1 (not played) = 0, consistent with the database write at
    22:25:30. Unconfirmed: one play only, count not captured before it, and it
    is unknown whether the play or the pause produced that write.

  **Live read test (2026-10-12, Serato running throughout).** A watcher copied
  `master.sqlite` with its `-wal` and `-shm` side files every ~1 s (files
  opened with shared read access, never for writing; ~40 ms per copy) and
  queried each copy read-only for new `history_entry` rows. It ran for 4
  minutes (~230 copies) with no read errors and no errors in Serato's log.

  | Action | Serato log (load) | Row seen in live copy | Delay | `deck` |
  |---|---|---|---|---|
  | Scratch Beat 2 → deck 2 | 22:43:30.998 | 22:43:31.406 | 0.4 s | 2 |
  | Scratch Beat 4 → deck 1 | 22:44:11.154 | 22:44:12.277 | 1.1 s | 1 |

  - **The row is readable while Serato runs, with the correct deck.** Deck 2
    was loaded first, so the value is not a default.
  - **Delay is bounded by the 1 s polling interval, not by Serato** — the row is
    in the WAL as soon as the load happens.
  - **`end_time = -1` while the track is still on the deck**; it is filled in
    when the track leaves (replaced or quit). This gives a "currently loaded"
    state, not just a load event.
  - **A `history_session` is created on the first load after launch**, not at
    launch.

  Not tested: long sessions, large libraries, reading the live file directly
  instead of a copy, behaviour across Serato updates, macOS, and Mike's
  version. The database is undocumented and private to Serato; a Serato
  update could change it without notice.

### 3. Drag contents
What arrives when dragging from Serato's library, crates, and decks into an
Electron (or plain browser/file-manager) window? What raw formats appear on
the drag payload?
- **Result:** **Both directions work.** Serato → window delivers the full file
  path (but nothing Serato-specific). Window → Serato loads a deck or adds to
  a crate.
- **Evidence (2026-10-13 00:23–00:27):** a throwaway Electron app,
  `spikes/serato/drag-test/`, with the same renderer security settings as
  `apps/desktop` (`sandbox`, `contextIsolation`, no `nodeIntegration`). Drop
  contents were logged; Serato's side was confirmed from a live database copy.

  **Serato → window (drag in), 3 drops** (library, crate, and — per the
  history row loaded 4 s earlier — a deck). Every drop carried the same three
  things:

  | Payload | Content |
  |---|---|
  | `text/plain` | `file:///…/_Serato_/Imported/Serato Demo Tracks/03 - House Track ….mp3` (not percent-encoded) |
  | `text/uri-list` | The same URL, percent-encoded |
  | One `File` (`audio/mpeg`) | `webUtils.getPathForFile` (from the sandboxed preload) returns the native path, e.g. `…\Music\_Serato_\Imported\Serato Demo Tracks\03 - House Track ….mp3` |

  No Serato-specific type and no deck, crate or Serato id: **a drag from a deck
  is indistinguishable from a drag from the library.** CCDJ has to map the
  path to its own `trackId`.

  **Window → Serato (drag out), via `webContents.startDrag({ file, icon })`:**

  | Drag started | Serato's database |
  |---|---|
  | 00:26:04.6 `04 - Hip Hop …` | `history_entry` id 10, **deck 1**, start 00:26:05, `end_time = -1` — loaded |
  | 00:26:26.7 `04 - Hip Hop …` | Nothing added (track already in the target crate, per the tester) |
  | 00:26:37.7 `03 - House …` | Added to crate "Serato Scratch Beats" (`container_asset.time_added` 00:26:39) |
  | 00:26:49.9 `03 - House …` | Nothing added — duplicate in that crate; crate went 5 → 6 tracks, no second copy |

  Findings:
  - **Drag out of a sandboxed Electron window onto a Serato deck loads the
    track**, and Deck Watcher (check 2) sees the load ~0.4 s after the drag
    began.
  - **Dropping onto a Serato crate adds the track via Serato's own database**,
    so — unlike a `.crate` file written while Serato runs (check 4) — it is not
    lost at the next export. This is a possible user-driven route for crates
    while Serato is open. Multi-file drags (`startDrag({ files: [...] })`) not
    tested.
  - **The window gets no drop result for a drag out.** With `startDrag` the
    renderer received no `dragend` and nothing reports where the file landed.
    The drag start is the only signal (supports R7's count-on-dragstart);
    Deck Watcher can confirm a deck load after the fact.
  - **The window's own drop zone saw its own outgoing drag** (`dragenter`
    with `["Files"]` as the drag passed over it). The real app must ignore its
    own drags (CLAUDE.md 4.1).
  - Dev note: VS Code sets `ELECTRON_RUN_AS_NODE=1` in its terminals, which
    makes `electron.exe` run as plain Node with no window. Clear it to launch
    from the IDE.

  Not tested: dragging from Serato's file browser or from a crate list as a
  whole, multi-file drags, and anything on macOS (where drag pasteboard
  formats differ).

### 4. Crate export visibility
Does a newly written `.crate` file appear in Serato while it's running, or
only after a restart? Does Serato ever overwrite a crate file we wrote?
- **Result:** A crate written **while Serato is closed** is imported on the
  next launch and kept. A crate written **while Serato is running** is not
  shown, and is **deleted** at the next export on quit.
- **Evidence (2026-10-12 22:53 – 2026-10-13 00:14):**

  Setup: Serato closed; both locations backed up and verified by hash (45
  files). Test crates were byte copies of Serato's own crates, so the test is
  about Serato's handling, not CCDJ's file format.

  | Step | Result |
  |---|---|
  | With Serato **closed**, write `CCDJ Spike Test.crate` (copy of Demo Tracks) | — |
  | Launch | Log: `Location 'C:/' DJ library status is now IMPORT_REQUIRED`, notification "Importing Serato DJ library", `Dbv2: Starting DBv2 import of '…\_Serato_/database V2'` (via a temporary `dbv2-import-….sqlite`). New `container` row "CCDJ Spike Test" with 6 tracks (same as Demo Tracks); `last_import_revision` 0 → 98; crate added to `last_seen_dbv2_library`. Shown in Serato first in the crate list, same tracks as Demo Tracks; no prompt the user had to answer. Our file was not modified. |
  | Quit, no library changes in that session | **No export** (`export status updated to: None`; `last_export_revision` unchanged). All crate files untouched, ours byte-identical. |
  | With Serato **running**, write `CCDJ Spike Live.crate` (copy of Scratch Beats, fresh timestamp) | Log 4 s later: `Dbv2 library export status updated to: None` / `All drive operations have been completed` — Serato noticed something but imported nothing. ~70 s later: not shown in Serato, no `container` row, `last_import_revision` unchanged. |
  | Load a track (library changes), quit | Export ran: `Dbv2: Exporting DBv2 library to '…\_Serato_'`; `last_export_revision` 94 → 116. **`CCDJ Spike Live.crate` deleted.** `CCDJ Spike Test.crate` rewritten from the database (same bytes, new timestamp). `neworder.pref` now lists "CCDJ Spike Test" first. |

  Before overwriting, the export zips the previous `database V2`, crates and
  `neworder.pref` into `_Serato_\Export Backups\backup-<date>_<time>.zip`; the
  deleted crate was found in that zip. It is recoverable from there, but gone
  from the user's library with no notice.

  Findings:
  - **Serato only keeps crates that are in its database.** Files in
    `Subcrates` are an export; the database is the source of truth.
  - **The import happens at launch only** (as far as observed), and imports
    the whole `database V2` export, not just the changed crate. On a large
    library this may be slow, and what a full re-import does to edits made
    since the last export is unknown.
  - **The export on quit appears to run only when the library changed** (3 of
    3 quits consistent: loads → export; no loads → no export). Inferred, not
    proven.
  - Test only covered *new* crates. Editing an existing crate's contents was
    not tested.

  **Implication for CCDJ crate export (R26, Phase 8e):** writing `.crate`
  files is only safe while Serato is closed. During a gig Serato is open and
  the library always changes, so a crate CCDJ wrote mid-gig would be silently
  deleted when Mike quits. Options to decide with the team and Mike — e.g.
  block crate export while Serato is running and explain why, or queue the
  crate and write it after CCDJ sees Serato close. Writing into Serato's SQLite
  database directly would avoid this but is not recommended: it is
  undocumented and the risk of corrupting the library is real.

  **Cleanup:** after the test, both locations were restored from the pre-test
  backup with Serato closed and verified byte-identical (45 files, no extras).
  The post-test state was kept in a separate verified backup outside the repo.

## What changed on 2026-10-12

| Topic | 2026-10-07 said | 2026-10-12 evidence |
|---|---|---|
| Library source | `_Serato_\database V2` | SQLite in `%LOCALAPPDATA%\Serato\Library`; `database V2` is an export written on quit |
| Deck identity | Unknown | Recoverable from `history_entry.deck` (not from the log), live, within ~1 s |
| Play detection | No track path and no history entry written on play | Confirmed for the log; but the database *is* written, probably `dj_play_count` |
| Keyboard-shortcut notification | Appended on play | Appears on load as well — a generic deck-action notice, not a signal |
| Log path line | Might be first-time waveform caching | Fires on every load, including reloads |
| `History` folder | Maybe written on exit | Not created even after a clean quit; history lives in `history_entry` / `history_session` |
| `DJLite.gai` | Fixed size, 16,384 bytes | Grows: 28,672 → 32,768 bytes |
| Log file | One active log | A new log per launch: `Logs\<date>-<time>.<processId>.log` |
| "Did not change on load" | From directory listings | Method unreliable for open files on Windows; replaced |
| Crate export | Not tested | Imported at launch if written while Serato is closed; deleted on export if written while running (check 4) |
| Drag in / out | Not tested | Both work: drag in gives the full path only; drag out loads a deck or adds to a crate (check 3) |

## Expected file locations to check first (per CLAUDE.md 8.3 - UNVERIFIED, do not assume)
- A `_Serato_` folder in the user's Music folder — **confirmed on Windows**, but
  it holds the DBv2 export, not the live library (see above)
- `_Serato_` folders at the root of external drives — not tested, no external drive present
- Inside: a library database file, a `Subcrates` folder of `.crate` files, a `History` folder
  — database and Subcrates confirmed as export files; **no History folder**
- Not listed in 8.3: `%LOCALAPPDATA%\Serato\Library\*.sqlite` — the live library on
  this version. **macOS location unknown.**

## Prerequisites — corrected 2026-10-07
An earlier version of this file stated "Have Serato DJ installed (already true,
per CLAUDE.md 8.1)". That was a misreading: 8.1 says *"Serato DJ runs on
Windows; folder layout may differ — VERIFY"*, which is a statement about
platform capability, not about what is installed. CLAUDE.md 12.1 independently
lists "Serato installed" as an unmet blocker for Phase 2S. Neither developer had
it installed. Serato DJ Lite was installed on 2026-10-06 to unblock this spike.

Whether Lite is sufficient, or whether the full version is needed to answer
checks 2–4 properly, is still open.

## macOS results (Phase 8a)

**Source:** Ranjish's report "CCDJ Phase 8a: Serato checks on a Mac" (PDF,
marked draft for review; kept by Ranjish, not in the repo), summarized here.
Runbook: `docs/design-notes/phase-8-serato-plan.md`.

**Environment:** Serato DJ **Lite 5.1.0** (build 5.1.0.25, also recorded by
Serato in `history_entry.app_version`), no controller (`device = Offline`) ·
macOS **27.0** (26A8425) · Apple Silicon (arm64) · Node 26.13.1, sqlite3
3.54.0, Electron 44.7.0 from `apps/desktop/node_modules` (that copy had been
re-signed ad-hoc on the Mac). Ranjish did the Serato actions; Claude Code ran
the scripts and queries.

**Test library:** Serato's bundled demo tracks and samples, plus four free test
songs in `~/Music/CCDJ-Serato-Test/`. Never a real collection.

**Method:** same as the Windows spike. Databases were read only from SHA-256
checked copies, opened read-only. The Deck Watcher copied the three database
files about every second. Nothing was written inside Serato's folders except
the test `.crate` files in check 4, after a hash-verified backup. Every
observation is labelled loaded, played, selected or simulated; nothing was
simulated.

### Where Serato keeps its files on macOS

| Location | What it is | Same as Windows? |
|---|---|---|
| `~/Library/Application Support/Serato/Library/master.sqlite`, `root.sqlite` | Live library (SQLite, WAL mode while Serato runs) | Same, Mac equivalent of `%LOCALAPPDATA%` |
| `…/Serato/Library/Backups/*.sqlite-backup-<date>_<time>.zip` | Serato's own zipped database backups, seen written at quit | New (not recorded on Windows) |
| `~/Music/_Serato_/` | `database V2`, `Subcrates/*.crate`, `neworder.pref`, `Export Backups/`, `Logs/` (one per launch); no `History` folder | Same |
| `…/Serato/Serato DJ/user_tokens.json` | Serato account tokens. **Not opened** | Same rule |
| `~/Music/_Serato_Backup/` | A full copy of `_Serato_`, timestamped at one Serato quit; not updated at later quits. Ranjish doesn't remember creating it | New; origin uncertain |

### Results

| Check | macOS result | Compared with Windows |
|---|---|---|
| **1. Library access** | **Feasible** (external drives uncertain). Same tables (`asset`, `history_entry`, `history_session`, `container`, `container_asset`, `location`, `location_container`); `asset` also has `length_ms`, `explicit`, `remixer`, `label`. **Full-path rule found for the startup disk: path = `/` + `asset.portable_id`** (25 of 25 rows point to existing files; `location.path` is NULL). Crates: `container_asset` → `location_container` → `container` (`type = 1`). | Same; the path rule was open on Windows |
| **2. Deck load detection** | **Feasible** (selection uncertain). A load shows as a new `history_entry` row with the right deck (5 of 5, plus 3 of 3 drag-out loads), seen within 1.4 s at 1 s polling. `end_time = -1` means still loaded; replacing a track closes the old row in the same write, an eject closes it within ~1 s. A load does **not** raise `dj_play_count`; a real play does. Pause changes no row. 0 read errors in 13,152 polls. | Same; eject and play are new and clearer |
| **3. Two-way drag** | **Feasible.** Drag in (11 drops from library list, crates and a deck): only `types: ["Files"]`; `webUtils.getPathForFile` gives the full path. No `text/plain` or `text/uri-list`. The source (library vs crate vs deck) can't be told apart. Drag out (`webContents.startDrag`): onto a deck loads it; onto a crate adds the track once (no duplicates). The window never learns where a drag out landed. **The window receives its own drags as full drops** (7 accidental self-drags). | Different payload (Windows also sent text); self-drags much stronger on Mac |
| **4. Crate export** | **Feasible with a constraint.** A `.crate` written while Serato is closed is imported at next launch (file left unchanged). One written while it runs is not shown. **New:** Lite 5.1 on macOS rewrites every crate file and `neworder.pref` about **30 s after any crate or library change** during the session (seen 6 times); deck loads don't trigger it. An **M3U dropped on empty crate-panel space** creates a crate named after the file, while Serato runs. | Partly different: on Windows the export ran at quit |

Smaller observations:
- Field coverage on the demo library: BPM 11/25, key 15/25, genre 15/25, year 11/25, `length_sec` 0/25. Key notation is mixed (`Em`, `9A`). Coverage on a real library is unknown.
- **Apple Music:** Lite synced Apple Music into its own crate (`Music`, `type = 4`) at launch, so library rows can come from outside `_Serato_` and outside folders the DJ chose.
- A new `history_session` starts with each launch.
- Every drag out printed `sandbox_extension_consume failed: 1 (Operation not permitted)`, and each launch printed a `sandbox_extension_issue_file failed` warning. Drags worked anyway. Not yet checked on an unmodified (not re-signed) Electron.
- No macOS privacy prompt was reported for the terminal, Node, sqlite3 or Electron. Earlier grants on that Mac aren't recorded, so re-check on a clean user account (Phase 10).

### What this means for the Phase 8 code

- **8b (library import):** read from a copy of `master.sqlite`; path = `/` + `portable_id` on the startup disk. External drives and Apple Music tracks need Mike's answers first.
- **8c (drag):** read a dropped song's location from the dropped File (`webUtils.getPathForFile`), not from text. **Ignore the app's own drags**, or a result dragged over the drop zone becomes a reseed. Drag start is the only drag-out signal (fits R7's count-on-dragstart); Deck Watcher confirms deck loads afterwards.
- **8d (Deck Watcher):** react to **loads** (`history_entry` rows with `end_time = -1`), not plays or selections.
- **8e (crate export):** write `.crate` files only while Serato is closed, or use an M3U drag onto the crate panel while it runs. Which one is Mike's call.

### Still open after 8a

- **Not tested:** a `.crate` written while Serato runs, followed by a crate change in the same session (would it be deleted, as on Windows?). Uncertain.
- **Not checked:** one export (20:12:25) came ~30 s after a drag-out deck load, so a load started from outside Serato may count as a change.
- **Not checked:** whether the sandbox warnings in check 3 also appear on an unmodified Electron.
- **Unknown:** what created `_Serato_Backup`.
- **Test leftovers on Ranjish's Mac** (to remove inside Serato, not by deleting files, since Serato would re-export them): crates CCDJ Spike Test / Live / M3U; three test songs in the library; two samples added to "Serato Scratch Samples"; copies in `/tmp/ccdj-8a-*`.

### Still to confirm on Mike's Serato DJ Pro 5.0.0 (Sonoma 14.6.1, arm64)

Lite 5.1.0 on macOS 27 differs from Mike's setup in edition, version and macOS.

1. Same library location, tables and `/` + `portable_id` path rule (and how external drives look).
2. Same Deck Watcher signals **with a controller connected**; Pro has more decks.
   *Confirmed 2026-12-16 on Mike's Mac, all 4 decks (see "Pro check 2" below).*
3. When Pro exports: also ~30 s after crate changes mid-session? Does a deck load trigger it?
4. Does an M3U dropped on empty crate-panel space create a crate (Mike's own tip)?
5. Same `["Files"]`-only drag payload on Sonoma.

Any test on Mike's Mac uses a test library, never his real music.

### Status for 8a

| Check | macOS result (Lite 5.1.0) |
|---|---|
| 1 Library access | Feasible (external drives uncertain) |
| 2 Deck load detection | Feasible (selection uncertain) |
| 3 Two-way drag | Feasible |
| 4 Crate export | Feasible with a constraint (`.crate` only while Serato is closed, or M3U drag while it runs; deletion of a mid-session `.crate` uncertain) |

Nothing is blocked on Lite 5.1.0 / macOS 27. **Mike approves these findings
before 8b–8e are built on them** (CLAUDE.md §8.4, §9). The Pro 5.0.0 items
above are confirmed afterwards: each piece is done only once the Pro item it
depends on is confirmed (1 → 8b, 2 → 8d, 3 and 4 → 8e, 5 → 8c). This is the
team's rule; the Phase 8 gate itself asks for "verified on macOS", and the
beta (CLAUDE.md 11.3) runs on Mike's Pro setup. Pro check 1 should be done
early, since 8b depends on it most.
Questions for him are below.

## Mike's setup and answers (2026-12-08)

**Sources:** Mike's emails to Hannah in November (his setup), and his
2026-12-08 reply approving the 8a findings (recorded in
`docs/decisions/0024-mike-approves-phase-8a-serato-findings.md`). All of this
is **reported by Mike**; none of it has been checked on his Mac yet.

### His setup

- **Serato DJ Pro 5.0.0** (build 5001236, arm64) on **macOS Sonoma 14.6.1**, Apple Silicon.
- **On the Mac:** `master.sqlite` (about 181 MB, so a much larger library than the 8a demo set) and `root.sqlite` in `~/Library/Application Support/Serato/Library`, next to a **`spotify.sqlite`** file. The `database V2` in `~/Music/_Serato_` was last updated **Oct 11**, while `master.sqlite` was updated Nov 9; Mike thinks that `database V2` only covers tracks stored on the Mac, so it is **not** a full export.
- **External drive "VideoDJQ"**, which holds almost all of his music, has **its own Serato folder at its root**:
  - its own `database V2` (about 32 MB),
  - a `Subcrates` folder,
  - a **`Library` folder with `location.sqlite`** (about 39 MB) plus zipped backups of it.
- **New downloads** go into a **DJ Downloads** folder on the Mac's Desktop (about 355 GB, 2,474 items), so his tracks are in two places.
- **Formats:** mostly **mp4 video**. CCDJ should handle mp3, mp4, m4a, wav, mov, and anything else Serato supports.
- **Paths:** tracks on the drive have paths starting with `/Volumes/VideoDJQ/`. Mike believes Serato stores them relative to the drive. CCDJ must rebuild full paths (also for M3U export) and handle the drive being unplugged or renamed.
- He wants **configurable music-folder paths** so tracks play.

**What 8a did not cover:** the drive's own Serato library. 8a's path rule
(`/` + `asset.portable_id`) is verified for the Mac's startup disk only, and
nobody has looked inside a drive's `Library/location.sqlite`. Since that is
where most of Mike's library lives, it is **the first thing to investigate in
8b**, and Pro check 1 must include an external drive.

### His choices for 8b–8e

| Area | Mike's choice |
|---|---|
| Library (8b) | Read the **whole library ("All")**, not just crates, from **every Serato folder** CCDJ can find: the Mac's and each connected drive's. Keep **"add a folder"** as a backup for music outside Serato. |
| `_Serato_Backup` (8b) | Serato makes it automatically as an occasional backup. **Read only Serato's live files, never the backup.** |
| Apple Music / iTunes (8b) | He doesn't use "Show iTunes Library", but other DJs do: an **on/off setting**. |
| Deck Watcher / Auto Seed (8d) | OK. Auto Seed uses the **most recent load into either deck**. The risk of a Serato update breaking it is OK for version 1. |
| Drag (8c) | OK, counted at drag start. |
| Crates (8e) | **M3U is the only way**, whether Serato is open or closed, so DJs never wonder where a crate went. A **drag handle** in CCDJ goes straight onto Serato's crate panel (no Finder), with a tooltip such as "Drag onto Serato's crate panel". CCDJ does **not** write `.crate` files. |

**8e risks to test first** (not covered by 8a; also in decision 0024):
dragging the M3U from CCDJ's own window (8a dragged it from Finder); M3U
import on Pro 5.0.0 (Pro check 4); a crate name that already exists; mp4
files in the M3U.

## Windows path rule (8b Step A, 2026-12-09)

**Environment:** Serato DJ Lite 4.0.10.213 (from `history_entry.app_version`),
Windows 11, the same demo library as the October spike (19 tracks). Serato
was closed (no `-wal`/`-shm`). `master.sqlite` and `root.sqlite` were copied
to a scratch folder, SHA-256 checked, and opened read-only. Nothing in
Serato's folders was changed; `user_tokens.json` was not opened.

- **Path rule on the system drive: `C:/` + `asset.portable_id`**: 19 of 19
  files exist (e.g. `Users/<user>/Music/_Serato_/Imported/...mp3`). The only
  `location` row has `path = NULL` and a uuid, so the system drive is implied,
  not stored. This matches the Mac rule (`/` + `portable_id`): one rule with a
  per-OS root. External drives are not covered (Step B, USB stick).
- **Same tables as the Mac** (`asset`, `location`, `container`,
  `container_asset`, `location_container`, `history_entry`,
  `history_session`), plus about 40 internal tables 8b doesn't need.
- **Fields for import (`asset`):** `artist`, `name` (title), `bpm`, `key`,
  `genre`, `year` (stored as text), `length_ms`, `dj_play_count`,
  `file_name`, `type`, `format`, `time_added`, `is_missing`, `is_corrupt`,
  plus `remixer`, `label`, `album`, `comments`, `grouping`.
- **Coverage on the demo tracks:** BPM 11/19, key 15/19, genre 15/19, year
  9/19, `length_ms` 11/19, **`length_sec` 0/19**, so duration should come
  from `length_ms`. Keys are mixed notation (`Am`, `9A`, `Ebm`) and need the
  existing key normalizer.
- **Crates:** `container.type = 1`; membership via `container_asset` →
  `location_container` → `container` (same as the Mac). 8b doesn't need crates.
- **iTunes and streaming:** `container` has root rows for iTunes, Apple Music,
  Spotify, Tidal, Beatport, Beatsource, SoundCloud, Streaming Search and
  Streaming Temporary (`type = 0`). This library has no such tracks, so how
  they are marked is unknown; `third_party_type` is 0 for every track here and
  may be the marker. To check on Ranjish's Mac, where 8a saw Apple Music synced
  (Pro check 1, Prompt 1 step 5 in `docs/design-notes/phase-8-pro-checks.md`).

Demo library only: field coverage on a real library is still unknown.

## External drive on Windows (8b Step B, USB stick, 2026-12-16)

**Environment:** Serato DJ Lite 4.0.10 on Windows 11. A 14.6 GB **FAT32**
USB stick with **no volume label**, mounted as `D:` (it already held an
unrelated `UPG` folder, left untouched). Three Serato demo tracks were copied
into `D:\CCDJ-Test\` and that folder was dragged onto Serato's "All" track
list. Databases were read by copying `master.sqlite*`, `root.sqlite*` and the
stick's `location.sqlite*` to a scratch folder and opening the **copies**
read-only (`spikes/serato/windows/usb_inspect.py`; no SHA-256 check this
time). Nothing in Serato's folders was changed; `user_tokens.json` and
`Library/Backups` were not opened.

**What Serato created on the stick** (after adding the folder and quitting):

```
D:\_Serato_\database V2                  (1,755 bytes)
D:\_Serato_\neworder.pref                (0 bytes)
D:\_Serato_\Library\location.sqlite      (258,048 bytes)
D:\_Serato_\Library\Backups\location.sqlite-backup-<date>.zip
```

The same layout Mike described on his VideoDJQ drive.

**Findings**

- **The tracks are listed in both databases.** The stick's own
  `location.sqlite` has an `asset` table (same columns as `master.sqlite`'s)
  with the 3 tracks; the computer's `master.sqlite` also lists them (assets
  20–22) with `location_id = 2`.
- **No drive letter is stored anywhere.** `portable_id` is relative to the
  drive root (`CCDJ-Test/ScratchBeat1.mp3`), and `location.path` is NULL for
  both rows. **Path rule for an external drive: the root of the drive whose
  `_Serato_` folder holds the database + `portable_id`**: `D:/` +
  `portable_id`, 3 of 3 files exist. Same rule as the system drive (`C:/` +
  `portable_id`).
- **How the computer links the stick:** `master.sqlite`'s `location` table
  has one row per Serato database: row 1 = the system drive's library, row 2
  = the stick (row 2 already existed, empty, before the stick was added; it
  got a uuid when the stick was added). The stick's `location.sqlite` has a
  `master` table naming the computer's library (its uuid = `root.sqlite`'s
  `master.uuid`), with the same `last_sync_time` and `last_sync_secret` as
  `location` row 2. Row 2's own uuid was not found in the stick's database.
  So `master.sqlite` alone cannot tell which connected drive row 2 is.
- **Unplugging, with Serato open:** the stick's tracks **disappeared from
  Serato's list** (hidden, not deleted). In `master.sqlite` they were still
  there with **`is_missing = 0`**, and `location` row 2 was unchanged
  (`show_when_disconnected = 0`, which fits "hide while disconnected").
  **Plugging it back in** (Serato still open, same letter `D:`) showed them
  again.
- **Not tested:** a different drive letter (it came back as `D:`; changing it
  needs Disk Management, and no letter is stored, so CCDJ doesn't depend on
  it). Renaming a drive matters on the Mac (`/Volumes/<name>`): Ranjish's
  Pro check 1b.

**What this means for 8b**

- **Find external libraries by scanning connected drives** for
  `_Serato_/Library/location.sqlite`, and read each drive's own database;
  build paths as that drive's root + `portable_id`. This is also what Mike
  asked for (decision 0024: every Serato folder CCDJ can find).
- **Offline detection is CCDJ's job:** Serato's `is_missing` stays 0 for an
  unplugged drive, so CCDJ marks a drive's tracks offline when its `_Serato_`
  folder isn't on any connected drive (decision 0025: offline tracks are not
  recommended).
- The tracks also appear in `master.sqlite`, so 8b must not import them twice
  (match by drive + `portable_id`).

The stick is kept as-is (demo tracks + its `_Serato_` folder) as a ready-made
test drive for 8b.

## Pro check 2 (Mike's Mac, 2026-12-16)

**Setup:** video call, Mike sharing his screen; Hannah guided, Ranjish took notes.
Serato DJ Pro (version not re-checked on the call; last reported as 5.0.0),
macOS Sonoma, **Pioneer DDJ-REV5, 4 decks**. Runbook: Part B of
`docs/design-notes/phase-8-pro-checks.md`. Mike pasted a command that copied
`master.sqlite*` to `/tmp/ccdj-check` and read the copy with
`sqlite3 -readonly` (last 4 `history_entry` rows; no song names or paths).
Nothing was written to Serato's folders. The loads used tracks from his real
library: loading a deck is not destructive (CLAUDE.md rule 8), and the only
side effect is these loads appearing in Serato's own History for that session.
`sqlite3` was present; **no macOS permission prompt** appeared for Terminal.

**Load methods:** keyboard (Shift+Left Arrow loads decks 1 and 3,
Shift+Right Arrow loads decks 2 and 4) unless noted; step c was a mouse drag.
The controller load button was asked for in steps b and k (deck 1).

| # | Action | Row id | Deck | `end_time` | Matches? |
|---|---|---|---|---|---|
| a | Baseline (no action) | top 112107 (his last session, ended 01:11:54) | 1 | ended | Baseline, nothing on any deck |
| b | Loaded, deck 1 (controller) | 112108 (15:36:27) | 1 | -1 | Yes |
| c | Loaded, deck 2 (mouse drag) | 112109 (15:37:48) | 2 | -1 | Yes |
| d | Selected (highlight only) | no new row | | | Yes |
| e | Played deck 1, paused | no new row | | | Yes |
| f | Loaded, deck 1, new track | 112110 (15:42:26) | 1 | -1; **112108 ended 15:42:26**, same second | Yes |
| g | Loaded, deck 3 | 112111 (15:44:24) | 3 | -1 | Yes |
| h | Loaded, deck 4 | 112112 (15:44:53) | 4 | -1 | Yes |
| i | Loaded, deck 2 again | 112113 (15:45:29) | 2 | -1; top row = deck 2 | Yes |
| j | Ejected deck 3 | no new row | 3 | **112111 ended 15:46:04** | Yes |
| k1 | Loaded, deck 1 (controller) | 112114 (15:46:44) | 1 | -1 | Yes |
| k2 | Loaded, deck 2 | 112115 (15:47:17) | 2 | -1; **112113 ended 15:47:17**, same second | Yes |

**Findings**

- **Deck Watcher's signal holds on Pro with a controller, on all 4 decks.**
  Every load added exactly one `history_entry` row with the right deck and
  `end_time = -1`, whether loaded by keyboard, mouse drag or controller.
  Selecting and playing/pausing added no row; an eject only filled in the
  row's `end_time`.
- **Newest id = most recent load on any deck** (step i): Auto Seed's rule
  (decision 0024) can use the highest id.
- **`device` is `midi_pioneer_DDJ_REV5` on every row**, including rows from
  his earlier sessions and the mouse-drag load. It names the connected
  controller, not how the track was loaded, so it cannot tell load methods
  apart (8a without a controller: `Offline`).
- **His table is large:** ids above 112,000. Deck Watcher should look only for
  rows with an id above the last one it saw.
- **Not observed:** the `end_time` of 112109 and 112110 after their decks were
  reloaded (steps i and k1); those rows were below the 4 rows shown. Every
  replacement that was visible (f, k2) closed the old row in the same second.
- Timing (load → row visible) was not measured on this call; 8a measured
  0.4–1.4 s.

**Status:** Pro check 2 **passed**. 8d (Deck Watcher, Auto Seed) can be built on
`history_entry`.

### Mike's answers on the call

1. **Tracks on an unplugged drive ("offline") are not recommended.** If a
   streaming service is decided later, he'd fill a shortfall from it (e.g.
   Spotify). This changes what is recommended, so it needs a decision record
   (CLAUDE.md 1.7) before it is built.
2. **New downloads go into Serato right away** (he adds them himself). So
   CCDJ's Serato import covers them, and "add a folder" (8b-2) isn't urgent.
3. Meeting with Dr. Wang (hosting, early build): Mike is flexible on any day.

## Questions for Mike (raised by this spike)
1. **Which Serato DJ version and edition does he run, on which macOS?** The
   SQLite library found here may not exist in older versions; if his version
   only has `_Serato_`, the deck-detection route found here does not apply.
   *Answered 2026-11-09: Serato DJ **Pro 5.0.0** (build 5001236, arm64) on
   macOS **Sonoma 14.6.1**.*
2. With his permission, where do `master.sqlite` / `root.sqlite` live on his
   Mac (only the location and file names — not the contents)?
   *2026-12-07: covered by Pro check 1 above.*

Added after 8a (2026-12-07). Sent to Mike by email on 2026-12-08, except
question 7; **answered 2026-12-08** (see "Mike's setup and answers" and
decision 0024):

3. **Approve the findings** for checks 1–4 above, and accept the Deck Watcher
   risk: it relies on Serato's private, undocumented database, so a Serato
   update could break it; CCDJ would then show "unavailable" and seeding falls
   back to manual drops. *Answered: OK to all four, and OK to the risk for
   version 1.*
4. **External drives:** does he keep music on them? The path rule is only
   verified for the startup disk. *Answered (from his November emails): yes,
   almost all music is on "VideoDJQ", which has its own Serato library.*
5. **Apple Music:** does he sync it into Serato, and should CCDJ import those
   tracks or skip them? *Answered: he doesn't, but other DJs do; an on/off
   setting.*
6. **Crates during a gig:** drag an M3U onto Serato's crate panel, write
   crates only while Serato is closed, or queue them until it closes?
   *Answered: M3U is the only way, through a drag handle.*
7. **M3U tip on Pro 5.0.0:** dropped on empty crate-panel space, does it make
   a crate named after the file? Dropped on an existing crate, does it add the
   songs there? *Not sent; deferred to 8e (Pro check 4). Mike's earlier note
   that "Serato 5.0 added M3U playlist import" suggests yes, untested.*
8. **`_Serato_Backup`:** does he know this folder? Is it a Serato feature he
   uses? *Answered: Serato makes it automatically as an occasional backup;
   CCDJ must never read it.*

Still open from Mike: an earlier email of his raised Serato 5.0's **Explicit
column**; the text received was cut off, so the question isn't recorded yet.

## Next step when this resumes
1. Ask Mike the questions above; nothing here transfers to his setup until
   answered. Share this doc with him (Phase 2S gate).
2. **Check 1's remaining part** — the full-path rule (`location.path` +
   `portable_id`?). Crate membership is known: `container_asset` →
   `location_container` → `container`.
3. Raise the crate-export constraint (check 4), and the drag-onto-crate
   alternative (check 3), with the team and Mike before Phase 8e is designed.
4. Phase 8a: re-run checks 2–4 on a Mac with Mike's Serato version, using the
   same method and `spikes/serato/drag-test/`.

*Status 2026-12-07:* (1) this doc has been shared with Mike (Hannah). (2) The
path rule is found for the macOS startup disk; external drives are still
open. (3) Still to raise with Mike: question 6 above. (4) 8a done on a Mac,
but with Serato DJ **Lite 5.1.0**, not Mike's Pro 5.0.0; see "Still to
confirm on Mike's Serato DJ Pro 5.0.0".

## Recommendation
Deck Watcher is **feasible on Serato DJ Lite 4.0.10 for Windows**: reading a
copy of Serato's own database while it runs gives the loaded track, its deck,
and whether it is still loaded, within about a second. This is the first
evidence that R19's simulated Deck Watcher can become real. It is **not yet a
recommendation to build**: it depends on Serato's private, undocumented
database, and nothing is known about macOS or Mike's version.

Crate export via `.crate` files is **feasible with a constraint**: Serato must
be closed when the file is written, or the crate is lost at the next export.
This is a design constraint for Phase 8e, not a blocker, but it needs a
decision on the user-facing behaviour. Dragging tracks from CCDJ onto a Serato
crate works while Serato runs and survives the export (check 3).

Two-way drag is **feasible**: drag in yields the full file path; drag out
loads a deck or adds to a crate. CCDJ cannot learn where a drag out landed,
other than a deck load confirmed by Deck Watcher.

**Do not build Deck Watcher or crate export against this yet.** CLAUDE.md 8.3's rule still
stands: none of this is a Serato API, and none of it may be assumed to hold on
macOS or in Mike's version until Phase 8a re-confirms it.

**Update 2026-12-07 (after 8a):** all four results hold on macOS with
Serato DJ Lite 5.1.0, with two changes for the design: a Mac drop carries the
file only (no text), and Serato rewrites its crate files about 30 s after any
crate change during the session, so a `.crate` written mid-gig is not safe.
The rule above still applies until **Mike approves** the 8a findings: no
8b–8e code before that. The Pro 5.0.0 items are confirmed afterwards, before
each piece counts as done.

**Update 2026-12-08:** Mike approved (decision 0024); 8b–8e may be built.
Crate export will **not** use `.crate` files: Mike chose M3U through a drag
handle as the only route, so the `.crate` constraint above no longer shapes
8e. The first 8b task is the external drive's own Serato library
(`Library/location.sqlite`), which 8a did not cover.
