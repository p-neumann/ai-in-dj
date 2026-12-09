# Phase 8: Serato DJ Pro checks: runbook for Ranjish

**Date:** 2026-12-09 · **Author:** Hannah · **For:** Ranjish (Mac) and the video call with Mike
**Based on:** `docs/serato-spike.md` ("Still to confirm on Mike's Serato DJ Pro 5.0.0"), decision 0024, and the 8a runbook in `docs/design-notes/phase-8-serato-plan.md`.

## The short version

8a was run on **Serato DJ Lite 5.1.0 / macOS 27**. Mike uses **Serato DJ Pro 5.0.0 / macOS Sonoma 14.6.1** with a controller and an external drive. These checks confirm the 8a findings on Pro. Each Phase 8 piece only counts as done once its check passes.

| # | Check | Needed for | Where | Time |
|---|---|---|---|---|
| 1 | Library location, tables, path rule on Pro | 8b | **Your Mac**, Pro trial | ~30 min |
| 1b | **USB stick**: the drive's own `_Serato_/Library/location.sqlite`, path rule, unplug/rename | 8b | **Your Mac**, Pro trial + any USB stick | ~45 min |
| 4 | M3U dropped on Serato's crate panel creates/fills a crate | 8e | **Your Mac**, Pro trial | ~30 min |
| 3 | When Pro rewrites crate files | 8e | Your Mac, *optional* | ~20 min |
| 2 | Deck loads with a **real controller** (deck numbers, timing) | 8d | **Video call with Mike** | ~20 min |
| 5 | Drag from Serato into CCDJ on **Sonoma** | 8c | With Mike, on the first CCDJ build | later |

**Part A (your Mac, ~2 hours) doesn't need any CCDJ build.** It can be done as soon as you're free. **Part B (call with Mike, ~30 min)** can come right after.

Why check 3 is optional: CCDJ will never write `.crate` files; crates go to Serato as M3U (decision 0024). Do it only if there's time left.

Why check 5 waits: your Mac runs macOS 27, not Sonoma, so only Mike's Mac can answer it. The easiest way is to try it on the first CCDJ build Mike installs (8c), not with a throwaway app on his Mac.

## Rules (same as 8a)

- **Test library only on your Mac**: Serato's demo tracks plus the four test songs in `~/Music/CCDJ-Serato-Test/`. Never real music.
- Read Serato's databases **only from copies** (`.sqlite` + `-wal` + `-shm`, SHA-256 checked, opened read-only).
- Never open or print `user_tokens.json`. Never read `_Serato_Backup` (Mike: it's Serato's automatic backup).
- Nothing is written inside Serato's folders. Check 4 only drags an M3U onto Serato's window, so Serato does the writing itself.
- Throwaway scripts go in `spikes/serato/mac/`, never in `apps/`. Don't commit or push unless you decide to.
- Label every observation: loaded / played / selected / simulated.

---

## Part A: on your Mac (Pro trial)

### Before you start (by hand, no Claude)

1. **Get the Serato DJ Pro trial** from serato.com. Check the current terms there. In December it was a 14-day free trial with no card needed, and Serato suggested the **DJ Suite** trial if you have no controller. **The 14 days start when you activate it, so do Part A and the call with Mike within those days.**
2. If serato.com offers **5.0.0** among older versions, install that (Mike's version). If not, install the current one and write down the exact version. Every result gets "Pro x.y.z / macOS 27" next to it.
3. Keep the 8a test library. The 8a leftover test crates are fine to leave in place.
4. Have **any USB stick** ready (nothing on it you need; a few hundred MB is enough). Copy **3 of the test songs** onto it, into a folder like `CCDJ-Test`. If you have a small **mp4** music video or any short test mp4, put one on the stick too (Mike's library is mostly mp4).
5. `git pull` and check out `hannah/phase8` (this file is there).

### Prompt 0: paste first in every new Claude Code session

```
Read CLAUDE.md completely and follow it. Then read docs/serato-spike.md
(sections "macOS results (Phase 8a)" and "Mike's setup and answers") and
docs/design-notes/phase-8-pro-checks.md.

We are running the Serato DJ PRO checks from phase-8-pro-checks.md, Part A,
on my Mac with the Pro trial. Research with throwaway code only. Rules for
this whole session:
- Test library only. Never touch real music or real crates.
- Never write, move or delete anything inside Serato's folders.
- Read Serato databases only from COPIES (.sqlite + -wal + -shm, SHA-256
  checked, opened read-only), in a new folder under /tmp.
- Never open or print user_tokens.json. Never read _Serato_Backup.
- Throwaway scripts go in spikes/serato/mac/ only.
- Label every observation: loaded / played / selected / simulated.
- Don't commit, push or create branches unless I ask in that message.
  zsh commands, with the folder to run them in.
- Each step: tell me what you'll do, do it, show the real output, stop.

First, without changing anything: report git branch and status, macOS
version (sw_vers), CPU (uname -m), and the installed Serato app name and
version from its Info.plist. Then stop.
```

### Prompt 1: check 1, library on Pro (startup disk)

```
Pro check 1 (8b). Serato CLOSED.
1. Find Serato's live library on this Mac. 8a found
   ~/Library/Application Support/Serato/Library/master.sqlite and
   root.sqlite. Is it the same folder with Pro? Any new files next to it
   (Mike's Mac has a spotify.sqlite there)? List names, sizes, mod times.
2. Copy master.sqlite (+ -wal/-shm if present) to /tmp/ccdj-pro-1/, verify
   SHA-256, open read-only.
3. Compare with 8a (docs/serato-spike.md "macOS results"): same tables?
   Same columns in asset, location, container, container_asset,
   location_container, history_entry? List anything added or missing.
4. Path rule: for every asset row, does "/" + portable_id point to an
   existing file? Report "N of M exist", and show 3 example rows.
5. Apple Music / iTunes tracks (8a saw a "Music" container with type = 4;
   Mike wants an on/off setting for them). How does a synced Apple Music
   track differ from a normal one? Compare one of each: which container
   root it hangs under (the Windows copy has "iTunes root" and "Apple Music
   root" rows, type = 0), third_party_type, external_id, location_id, and
   portable_id (does it point to a real file?). Same question for any
   streaming tracks, if Serato shows any.
Report as a table (same / different / new) and stop.
```

### Prompt 2: check 1b, USB stick (external drive)

This is **the most important check for 8b**: almost all of Mike's music is on an external drive with its own `_Serato_` folder, and nobody has looked inside one yet.

```
Pro check 1b (8b), external drive. The USB stick is plugged in, with
test songs in a folder on it. Do steps one at a time and wait for me.
1. Before: list the stick's root (ls -la /Volumes/<stick>). Is there a
   _Serato_ folder yet?
2. I will open Serato, drag the stick's test folder into Serato's
   library, load one stick track on a deck, then quit Serato.
3. After: list /Volumes/<stick>/_Serato_ recursively (names, sizes, mod
   times; don't open token files). Is there Library/location.sqlite?
   database V2? Subcrates?
4. Copy location.sqlite (+ -wal/-shm) and the Mac's master.sqlite to
   /tmp/ccdj-pro-1b/, verify SHA-256, open read-only.
   - location.sqlite: tables, columns, row counts.
   - Are the stick's tracks in location.sqlite, master.sqlite, or both?
     How does each row say which drive it is on (location table: path,
     uuid, name)?
   - Path rule: what rebuilds the full path, e.g.
     "/Volumes/<stick>/" + portable_id? Report "N of M exist".
5. Unplug test: I quit Serato, eject the stick, open Serato. Are the
   stick tracks shown as missing? Which column changes (is_missing?)
   Copy master.sqlite again and check. Then I quit and re-plug.
6. Rename test: I rename the stick in Finder, re-plug, open Serato. Does
   Serato still find the tracks? Does location.uuid stay the same while
   the path/name changes? Then I rename it back.
Report as a table and stop.
```

### Prompt 3: check 4, M3U onto the crate panel

```
Pro check 4 (8e). Serato RUNNING. Decision 0024: CCDJ sends crates to
Serato as an M3U the DJ drags onto Serato's crate panel.
1. Write these test M3U files to /tmp/ccdj-pro-4/ (absolute paths of my
   test songs, one per line, #EXTM3U header):
   a) "CCDJ Test A.m3u": 3 test songs from ~/Music/CCDJ-Serato-Test
   b) "CCDJ Test B.m3u": 2 different test songs
   c) "CCDJ Test Video.m3u": the mp4 on the USB stick + 1 mp3
      (skip if there is no test mp4)
   d) "CCDJ Spike Test.m3u": same name as an existing 8a crate, 2 songs
   Show me the files.
2. Then I drag them from Finder onto Serato, and tell you what I see:
   a) onto EMPTY space in the crate panel: new crate named after the file?
   b) onto an EXISTING crate: songs added to that crate, or a new crate?
   c) mp4 included and playable?
   d) name already exists: second crate, merged, or replaced?
3. After each drop, copy master.sqlite and confirm from container /
   container_asset what Serato really did.
Report as a table and stop. Don't remove anything; I'll clean up inside
Serato afterwards.
```

### Prompt 4 (optional): check 3, when Pro rewrites crate files

```
Pro check 3 (optional). 8a found Lite 5.1 on macOS rewrites every
.crate file and neworder.pref about 30 s after any crate change, but not
after a deck load. Watch ~/Music/_Serato_/Subcrates and neworder.pref
(mod times + SHA-256 every 2 s, read only) while I: a) load a track,
wait 60 s; b) add a track to a test crate, wait 60 s; c) drag a test
track out of Finder onto a deck, wait 60 s. Report what got rewritten
and when. Stop.
```

### Prompt 5: write up

```
Add the results to docs/serato-spike.md as a new section
"## Pro results (Serato DJ Pro <version>, macOS <version>, <date>)":
environment; checks 1, 1b, 4 (and 3 if done): result, evidence, same or
different from 8a, each marked Feasible / Uncertain / Blocked; anything
that changes the 8b or 8e plan; new questions for Mike. Don't change
other sections. Show me the diff and stop.
```

**Afterwards:** remove the test crates **inside Serato** (not by deleting files: Serato would re-export them), remove the stick's tracks from Serato's library, and delete `/tmp/ccdj-pro-*`. Tell Hannah, and share the new section.

---

## Part B: video call with Mike (check 2, ~30 min)

**Goal:** confirm Deck Watcher's signal on Mike's real setup: with a controller, does loading a track on a deck add a `history_entry` row with the right deck number, and does `end_time = -1` mean "still loaded"?

This only **reads a copy** of his database and prints deck numbers and times, **not track names**. Nothing in his library changes; loading a track on a deck is something he does every gig. Mike shares his screen; you tell him what to paste.

### Ask Mike to have ready

- Serato DJ Pro open, **controller plugged in**.
- The **Terminal** app open (Applications → Utilities → Terminal).
- Screen sharing on (Zoom or similar).
- Optional, for check 1b on his real drive: **VideoDJQ plugged in** (ask him first; see the end of this section).

### Steps

**1. Setup (Mike pastes once):**

```
mkdir -p /tmp/ccdj-check
```

**2. Snapshot command.** Mike pastes this after **every** action below. It copies the database to `/tmp` and shows the last 4 deck loads (deck, controller name, start, end), with no song names:

```
cd "$HOME/Library/Application Support/Serato/Library" && cp master.sqlite* /tmp/ccdj-check/ && sqlite3 -readonly /tmp/ccdj-check/master.sqlite "SELECT id, deck, device, start_time, end_time FROM history_entry ORDER BY id DESC LIMIT 4;"
```

If macOS asks whether Terminal may access files, he allows it. **Write down that the prompt appeared** (it matters for the real app's first launch). If `sqlite3` is not found, stop there and tell Hannah; don't install anything on Mike's Mac.

**3. Actions.** Note the clock time of each action, then paste the snapshot command:

| # | Mike does | Expect |
|---|---|---|
| a | Snapshot before anything | Baseline row ids |
| b | Load a track on **deck 1** | New row, `deck = 1`, `end_time = -1`, `device` = his controller (8a without controller said `Offline`) |
| c | Load a track on **deck 2** | New row, `deck = 2`, `end_time = -1` |
| d | **Play** deck 1 for ~10 s, then pause | **No new row** (a play isn't a load) |
| e | Load a different track on deck 1 | Old deck 1 row gets an `end_time`, new deck 1 row with `-1` |
| f | If his controller has **decks 3/4**: load on deck 3 | `deck = 3`? |
| g | Repeat b and c once | Same result |

Record a table: action, clock time, row id, deck, device, `end_time`, matches expectation yes/no.

**4. Clean up (Mike pastes):**

```
rm -rf /tmp/ccdj-check
```

### Optional: check 1b on Mike's real drive (only if he agrees)

Only after Part A's USB test is done, and only if Mike says yes. This reads a **copy** of the drive's library and prints **counts only**, no paths or song names.

```
mkdir -p /tmp/ccdj-drive && cp /Volumes/VideoDJQ/_Serato_/Library/location.sqlite* /tmp/ccdj-drive/ && sqlite3 -readonly /tmp/ccdj-drive/location.sqlite ".tables"
```

Then use the queries that worked on your USB stick (Prompt 2), changed to print counts only (e.g. number of tracks, how many rebuilt paths exist). Have your Claude write those exact commands **before** the call, so Mike just pastes. Afterwards: `rm -rf /tmp/ccdj-drive`.

### After the call

Add a short "Pro check 2 (Mike's Mac, <date>)" part to the Pro results section in `docs/serato-spike.md`: his Serato version, controller model, the results table, and any permission prompt seen. No song names, no paths.

---

## What's still left after this (not for now)

- **After 8e is built:** drag the M3U from **CCDJ's own window** onto Serato (Part A drags it from Finder).
- **After 8c is built:** check 5, dragging from Serato into CCDJ on Mike's Sonoma Mac, done on the first CCDJ build he installs.
- Questions for Hannah: anything that looks different from 8a, especially in check 1b.
