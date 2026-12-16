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

**Mike's setup (his email, 2026-12-14):** Serato DJ Pro 5.0.0, **Pioneer DDJ-REV5, 4 decks**. He rarely uses decks 3 and 4, but CCDJ must watch all 4, and Auto Seed uses the **most recent load on any deck**. Hannah guides the call (Wed 2026-12-16, 3:30pm); Ranjish fills in the results table.

This only **reads a copy** of his database and prints deck numbers and times, **not track names**. Nothing in his library changes; loading a track on a deck is something he does every gig. Mike shares his screen; you tell him what to paste.

### Ask Mike to have ready

- Serato DJ Pro open, **controller plugged in**.
- The **Terminal** app open (Applications → Utilities → Terminal).
- Screen sharing on (Zoom or similar).
- Serato showing **all 4 decks** on screen (ask him to switch to his 4-deck view if he normally uses 2).

Tell him beforehand: these test loads will appear in Serato's own History for that session. Nothing else in his library changes.

### What to say (Hannah's script)

**How it works:** Mike shares his screen. Hannah pastes each command into the call's chat; Mike copies it into Terminal on his Mac and presses Enter. The command runs on his Mac, and the result prints in his Terminal, which we read from his shared screen. No file leaves his Mac, and we never control his computer. Have the three commands (setup, snapshot, clean-up) ready in a note before the call.

**Opening (~2 min)**
- "This is the Serato check: we'll watch what Serato records when you load tracks, so CCDJ can follow your decks automatically (Deck Watcher and Auto Seed)."
- "Nothing in your library changes. The command copies Serato's database to a temporary folder and reads the copy. It shows deck numbers and times, never song names. We delete the copy at the end."
- "These test loads will show up in Serato's History for today's session."
- Ask him to: share his screen, open Terminal, plug in the controller, switch Serato to the 4-deck view.
- Note his Serato version (in Serato's settings) and confirm the controller is the DDJ-REV5.

**During (~25 min)**
- Before each step, say what to do in plain words, e.g. "Load any track on deck 1 with the load button on your controller, then paste the command again."
- After each paste, read the **top row** out loud, e.g. "New row, deck 1, still on deck. That's what we expected."
- If something is unexpected, don't try to fix it on the call: Ranjish writes it down.

**Closing (~5 min)**
- Mike pastes the clean-up command.
- Short summary: "Everything matched", or "Here's what was different; we'll look into it."
- Two questions for Mike (his call; they affect recommendations and the library import):
  1. If the VideoDJQ drive is unplugged, its tracks show as "offline" in CCDJ. **Should offline tracks still be recommended?** (Suggestion: no, since he couldn't play them.)
  2. **Do new downloads (`~/Desktop/DJ Downloads`) go into Serato right away, or stay outside Serato for a while?** CCDJ's import reads Serato's own library, so tracks Serato doesn't know are invisible to CCDJ unless "add a folder" (8b-2) scans that folder directly. The answer decides how early 8b-2 is needed.
- Next steps: "Ranjish is checking the rest on his own Mac this week. I'm starting the Serato library import and the enrichment design."
- If he asks about the early build: "We're close on the app side, and Ranjish is working on the Mac build. The main open item is where the server runs and who pays for it. I'm setting up a short meeting with you, Dr. Wang and Ranjish to decide that, and I'll give you a date after it." Then **ask which days work** for that meeting.
- Afterwards: record his answers to the two questions (decision record if he decides; `docs/QUESTIONS.md` if not).

### Steps

**1. Setup (Mike pastes once):**

```
mkdir -p /tmp/ccdj-check
```

**2. Snapshot command.** Mike pastes this after **every** action below. It copies the database to `/tmp` and shows the last 4 deck loads (deck, controller name, start, end), with no song names. Times are shown as clock times; `ended` shows `-1 (on deck)` while a track is still loaded:

```
cd "$HOME/Library/Application Support/Serato/Library" && cp master.sqlite* /tmp/ccdj-check/ && sqlite3 -readonly -header -column /tmp/ccdj-check/master.sqlite "SELECT id, deck, device, time(start_time,'unixepoch','localtime') AS started, CASE end_time WHEN -1 THEN '-1 (on deck)' ELSE time(end_time,'unixepoch','localtime') END AS ended FROM history_entry ORDER BY id DESC LIMIT 4;"
```

If macOS asks whether Terminal may access files, he allows it. **Write down that the prompt appeared** (it matters for the real app's first launch). If `sqlite3` is not found, stop there and tell Hannah; don't install anything on Mike's Mac.

**What you'll see.** The output is only these five columns. Example after step c (the numbers and device name are made up; Pro may write something different):

```
id  deck  device    started   ended
--  ----  --------  --------  ------------
43  2     DDJ-REV5  15:41:10  -1 (on deck)
42  1     DDJ-REV5  15:40:02  -1 (on deck)
41  1     Offline   20:12:25  20:41:16
40  2     Offline   20:05:11  20:41:16
```

- **id** only goes up, so the top row is always the newest load. Compare the top id with the previous snapshot: higher means a new row appeared.
- **deck** is 1-4. **device** is what loaded it (8a without a controller said `Offline`).
- **ended** is `-1 (on deck)` while the track is still on the deck. Serato stores `end_time = -1` as "not ended yet" and writes the real time when the track is replaced, ejected, or Serato quits.
- Older rows from past sessions can appear underneath; only the rows with ids above the baseline (step a) matter.
- The **action** and **clock time** are not in the output: Ranjish writes those down himself.

**3. Actions.** Note the clock time of each action, then paste the snapshot command:

| # | Mike does | Expect | Why it matters |
|---|---|---|---|
| a | Snapshot before anything | Baseline row ids | So we can tell which rows are new |
| b | Load a track on **deck 1** with the **controller's load button** | New row, `deck = 1`, `end_time = -1`, `device` = his controller (8a without controller said `Offline`) | The main question: controller loads are seen |
| c | Load a track on **deck 2** by **dragging it with the mouse** | New row, `deck = 2`, `end_time = -1` | Both ways he loads at gigs |
| d | Only **highlight** a track in his library (don't load it) | **No new row** (selected isn't loaded) | Browsing must not count as a seed |
| e | **Play** deck 1 for ~10 s, then pause | **No new row** (a play isn't a load) | Pressing play isn't a new track |
| f | Load a different track on deck 1 | Old deck 1 row gets an `end_time`, new deck 1 row with `-1` | We can tell when a track leaves a deck |
| g | Load a track on **deck 3** | New row, `deck = 3`, `end_time = -1` | He wants all 4 decks watched; 8a only saw 2 |
| h | Load a track on **deck 4** | New row, `deck = 4`, `end_time = -1` | Same |
| i | Load a track on **deck 2** again | Newest row (highest id) is `deck = 2`: "most recent load on any deck" for Auto Seed | Auto Seed's rule |
| j | **Eject** deck 3 | Deck 3's row gets an `end_time`; no new row | An eject must not look like a load |
| k | Repeat b and c once | Same result | Shows it wasn't a one-off |

**What the results mean:**

- **Everything matches:** 8d can be built on `history_entry`; check 2 passes.
- **No row from controller loads:** a real problem for 8d. Write it down, tell Mike, look for another signal later (8a saw Serato's log mention loads too).
- **Different deck numbers or `device` value:** usually fine. Record what Pro writes; 8d uses that.
- **A play or highlight adds a row:** 8d must filter those out. Record exactly what the extra row looks like.
- **`sqlite3` missing or Terminal blocked:** stop, write it down, install nothing on his Mac.

### Results table (Ranjish fills in during the call)

Ranjish copies this blank table into a doc he shares with Hannah during the call, so both can see it live. Afterwards it goes into `docs/serato-spike.md` (see "After the call"). Label each action loaded / played / selected / ejected.

| # | Action (loaded / played / selected / ejected) | Clock time | Row id | Deck | Device | Ended | Matches? |
|---|---|---|---|---|---|---|---|
| a | baseline | | | | | | |
| b | loaded, deck 1, controller button | | | | | | |
| c | loaded, deck 2, mouse drag | | | | | | |
| d | selected (highlight only) | | | | | | |
| e | played deck 1, paused | | | | | | |
| f | loaded, deck 1, new track | | | | | | |
| g | loaded, deck 3 | | | | | | |
| h | loaded, deck 4 | | | | | | |
| i | loaded, deck 2 again | | | | | | |
| j | ejected deck 3 | | | | | | |
| k | repeat b and c | | | | | | |

Also note: Mike's Serato version, the controller model, and whether a permission prompt appeared.

**4. Clean up (Mike pastes):**

```
rm -rf /tmp/ccdj-check
```

### Optional: check 1b on Mike's real drive (only if he agrees)

**Not on the 2026-12-16 call:** Part A's USB test won't be done yet. Do it on a later call.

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
