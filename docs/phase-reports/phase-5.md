# Phase 5 — Desktop shell and durable local data

**Status:** In progress. Built entirely independently on `ranjish/ccdj-desktop` - not based on, referencing, or merging any other branch's desktop work.

---

## Step 1 — Electron shell (commit `84011f7`, `feat(desktop): electron shell`)

### What was built
Main/preload/renderer split per CLAUDE.md Section 5.6, with Section 7.5 hardening on from the first version: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, denied window-open handler. Preload exposes an empty bridge (nothing to call yet - no database or library import exists for it to reach into). Renderer is a placeholder screen that live-checks the isolation is actually working.

### Verification done before committing
- 7/7 security tests pass (`node --test`, source-level checks - no Electron binary or display needed).
- Typecheck clean (`tsc --noEmit`, both the main/preload and renderer configs).
- Real production build succeeds (`electron-vite build`).
- Checked the **real compiled output** in `out/`, not just source: all three hardening flags present in the actual shipped `out/main/index.js`; zero hits for `window.storage` or `api.anthropic.com` anywhere in the built app (CLAUDE.md's own Phase 5 gate).
- Caught and fixed 9 known security advisories (CVEs) in the initially-picked dependency versions (an older Electron release, an old esbuild with a known dev-server vulnerability) before committing - re-pinned to patched, compatible versions (Electron ^44, Vite ^7, electron-vite ^4, `@vitejs/plugin-react` ^5.2). Re-ran `npm audit` after: 0 vulnerabilities.

### Gap found - real evidence, found by Ranjish, not by any automated check
None of the checks above actually launch the real Electron app window. Tests are source-text checks by design (so they run with no GUI); the build only compiles JavaScript, it doesn't run it; typecheck never executes anything. **The one thing that actually opens a real window - `npm run dev` - was never run by me**, deliberately, since this tool has no display to see a GUI window on.

When Ranjish ran `npm run dev` himself to see the window with his own eyes (exactly as asked), it failed first with `Error: Electron uninstall` - the actual Electron program binary had never been downloaded during `npm install` in this environment, only Electron's small JavaScript wrapper package. Likely cause: Electron's installer needs to download a large (~100+ MB) platform-specific binary from the network as part of `npm install`, and that step didn't complete in this tool's environment, without `npm install` itself reporting any error - so every check above passed cleanly while the one thing that actually matters (a real window opening) was still broken.

**Fix (Ranjish, confirmed working):** ran `node node_modules\electron\install.js` manually from `apps\desktop`, which downloaded the missing binary. After that, `npm run dev` opened a real window showing **4 of 4 security checks green**.

### Standing process change, effective immediately
For every remaining Phase 5 step, "the tests pass and the build succeeds" is no longer treated as sufficient proof on its own. Each step's verification now explicitly includes **a real `npm run dev` launch, confirmed by Ranjish with his own eyes** (since this environment has no display to confirm it directly) - not just source-level tests and a compiled build. This gap is exactly why that matters: every automated check available passed while the app genuinely did not open.

---

## Step 2 — SQLite persistence (commit pending, `feat(desktop): sqlite persistence`)

### What was built
A real, permanent local database (`better-sqlite3`), per CLAUDE.md Section 6.2:
- **Migrations** (`db/migrations.ts`, `db/migrate.ts`) - forward-only, tracked via a `schema_meta` table, each applied inside its own transaction. Migration 1 creates `window_bounds` and `preferences`.
- **Corruption safety** (`db/openDatabase.ts`) - checks `PRAGMA integrity_check` on open; a damaged file is renamed aside (`*.corrupt-<timestamp>`) and a fresh, working database takes its place, rather than crashing. No restore-from-backup history exists yet (that needs real backup infrastructure, not built this step) - this is the honest, minimal safe behavior for now.
- **Window bounds** (`db/windowBounds.ts`) - wired into `main/index.ts`: the window opens at its last saved size/position (falling back to the provisional D7 default on first run), and saves on every resize, move, and close.
- **Preferences** (`db/preferences.ts`) - simple key/value get/set. Built and tested, not yet wired to any UI (no screen exists yet to set one).

### Verification done
- 13/13 tests pass (6 new: migrations from empty, migrations run twice safely, window-bounds round-trip, preferences round-trip, a real corrupt-file recovery test that writes genuine garbage bytes to a file and confirms the app backs it up and recovers, and a clean-file open).
- Typecheck clean, build succeeds.
- `npm run rebuild-native` run (rebuilds the native module for Electron's own Node version) - and re-ran the full test suite afterward specifically to check it hadn't broken plain-Node testing. It hadn't: direct evidence (the prebuilt `.node` files are named only by OS+architecture, e.g. `win32-x64.node`, not by a Node-version/ABI number) shows `better-sqlite3` v13 ships ABI-stable N-API binaries - the same file already worked for both. The rebuild step is kept in the scripts as a documented safety net for any future native dependency that isn't N-API-based, not because a real conflict was found this time.
- Confirmed the real Electron binary (from step 1's fix) was still intact after this step's `npm install`.
- A small, known, harmless warning: Node prints a one-line performance notice about re-parsing the new `.ts` files' module syntax (`MODULE_TYPELESS_PACKAGE_JSON`). Not an error, not something masking a real problem - noted here rather than silently ignored.

### Real-window check
**Confirmed by Ranjish:** moved and resized the window, closed the app, reopened it - it came back at the exact size and position it was left at. Step 2 confirmed working, for real.

### Process correction
Step 2 was committed before Ranjish's real-window check, not after - against our own agreed order (step 1's standing process says the real check happens before committing, not after). Corrected going forward: step 3 (below) is held uncommitted until Ranjish confirms the real-window check himself.

---

## Step 3 — library import (commit pending, `feat(desktop): library import`)

### What was built
Real Serato CSV import, per CLAUDE.md Section 6.1:
- **A proper RFC-4180 CSV parser** (`library/parseCsv.ts`) - handles commas inside quoted fields, escaped quotes (`""`), newlines inside a quoted field, a leading UTF-8 BOM, and both CRLF/LF line endings. Headers are lowercased.
- **Row normalization** (`library/normalizeTrack.ts`) - the display-name rule and the Camelot key-notation cleanup (`8M`->`8A`, `2D`->`2B`, etc.) copied faithfully from the project's own reference spec (`reference/CheatCodeDJ_v_1_0_22016.sanitized.jsx`), not invented fresh or looked at from any other branch. A real `0` play count is kept as `0`, distinct from an empty/absent one (kept as unknown, not silently zeroed). Unknown columns are preserved, not dropped. A row is only rejected if it has none of title/location/filename, with the reason and 1-based line number recorded - never a crash.
- **A new `tracks` table** (migration 2) and storage functions (`db/tracks.ts`) - a full import replaces the table in one transaction (no partial-merge/sync logic yet - that's real Phase 5/6 work, not built here).
- **One narrow IPC function pulled forward from step 4** (`main/ipc.ts`, `preload/index.ts`) - `library.importFromFile()`. The renderer never supplies a file path; the file comes from a native OS "Open" dialog the main process controls.
- **Renderer**: a new "Step 3: library import" section with a real button, plus the step 1/2 lede text updated (it still said "Next: a real local database" after step 2 shipped - fixed).

### Verification done
- 32/32 tests pass (19 new: 5 CSV-parser edge cases incl. quoted commas/quotes/newlines/BOM/CRLF, header lowercasing, 6 `normalizeTrack` rules incl. the real-0-vs-unknown play count distinction, a rejected-row line-number check, 3 `tracks`-table storage tests, and a real, measured benchmark).
- **75,000-row benchmark (CLAUDE.md's own Phase 5 test list), actually measured, not assumed: 512ms.**
- Found and fixed a real break in step 2's own tests: they'd hardcoded "the latest schema version is 1," which broke the moment step 3 legitimately added migration 2. Fixed to check against the real migrations list instead of a hardcoded number, so a future step 4/5 migration won't break this again.
- Typecheck clean, build succeeds. Real build output re-checked: still 0 hits for `window.storage`/`api.anthropic.com`.

### Three real bugs found by Ranjish testing the real window, with real evidence, before committing

**1. Saved data wasn't shown again after restart.** Checked directly, not assumed: queried the real `ccdj.sqlite` file on disk (`%APPDATA%\ccdj-desktop\ccdj.sqlite`) after closing the app - `SELECT COUNT(*) FROM tracks` genuinely returned 38,484, with real track names. **The data was never lost** - the bug was that nothing on startup read it back and displayed it. Fixed: a new `library:getStatus` IPC function + a renderer startup check, so the screen now shows what's already saved instead of looking empty.

**2. Duplicate-import risk, checked at full scale, not just a small test.** Imported the real `Crates.csv` into a real database file three times in a row: `38484 -> 38484 -> 38484`. No duplication, confirmed with real evidence (`replaceAllTracks`'s whole-table replace, inside one transaction, was already correct here).

**3. The real bug behind "38484 rejected."** Direct byte inspection of `Crates.csv` found every row actually ends in a doubled `\r\r\n`, not a plain `\r\n` - a genuine export quirk, not expected. The parser (correctly, by RFC-4180/old-Mac-line-ending rules) treated the lone `\r` and the following `\r\n` as TWO separate line endings, producing one real row plus one spurious empty row for every single real song - doubling the apparent row count and reporting half the file as "rejected," when none of it actually was. **Fixed at the root**: consecutive line-break characters now collapse into one row boundary. Re-ran the import after the fix: **0 rejected**, `38484 -> 38484` kept, confirmed clean.

Also kept, defensively, even though it's no longer triggered on this file: `normalizeTrack` now tells a genuinely blank row apart from a row that has real data but is still unusable, and the screen shows "N blank line(s) skipped" separately from "N row(s) need attention" - not a flat, ambiguous "rejected" number.

**4. The real explanation for 38,486 (prototype) vs 38,484 (this import), checked by directly diffing both parsers' actual output - not guessed:** every one of the 2 missing/differing entries is a title containing an escaped quote mark, like `12"` (a real 12-inch-single mark) or `"N"`. The old prototype's own parser (`apps/server/src/engine/parsing.js`) has no concept of RFC-4180's `""`-escaping - it toggles quote-state on every single `"` character, which corrupts its own field boundaries on exactly these rows (confirmed directly: its output for one of them literally reads `Word Up! (12 Club Mix...)` - missing the real quote mark - and for 2 of them, the corruption causes it to emit one real song as two garbled, duplicate-looking fragments, artificially inflating its own count by 2). This is exactly CLAUDE.md's own R24 parity rule: a difference is expected and correct when it's a row the prototype itself mis-parses (escaped quotes), not a defect in the new parser. 38,484 is the correct, true count of distinct real songs in this file.

### Real-window check
**Confirmed by Ranjish:** import showed 38,484/38,484, restart showed the saved count immediately with no re-import, and importing again stayed at 38,484. Step 3 confirmed working, for real.

---

## Step 4 — the rest of the locked-door bridge (commit pending, `feat(desktop): finish the bridge - prefs, history, showInFinder, setAlwaysOnTop`)

### What was built
Four more narrow, named IPC functions (CLAUDE.md Section 7.5), finishing what the step-1 preload file's own comment had already listed as coming:
- **`prefs.get`/`prefs.set`** - wired to the preferences store already built in step 2.
- **`history.append`/`history.list`** - a new, generic history table (migration 3). Stores whatever JSON-serializable entry it's given; the real Track Cheat session-history shape (CLAUDE.md Section 6.5) doesn't exist to store yet (that's step 5) - this layer doesn't need to guess that shape in advance.
- **`showInFinder(trackId)`** (R18, the prototype's own name) - the renderer only ever says "show me track #N"; the real file path lookup happens on the trusted main-process side (`db/tracks.ts`'s new `getTrackLocation`), never a raw path accepted from the renderer.
- **`setAlwaysOnTop(flag)`** (R18, the prototype's own name) - pins the real window above others.
- **Renderer**: three new sections (preferences, history, always-on-top) plus a "Reveal in Finder" button next to each sample track shown from step 3.

### A real, honest limitation flagged before testing, not discovered by accident
The real library you imported has Mac-style paths (`/Volumes/...`) that don't exist on this Windows machine - clicking "Reveal in Finder" on those will correctly do nothing, since those files genuinely aren't here, not because the feature is broken. Added a small, **local-only, not committed** fixture (`test/fixtures/reveal-in-finder-manual-test.csv`, gitignored - it hardcodes a real path from this one machine, not portable or meant for the shared repo) pointing at two files that actually exist here, so this feature has something real to prove itself against today. Full behavior on an actual Mac next to Serato still needs real Mac verification later - unchanged.

### Verification done
- 39/39 tests pass (4 new: history round-trips the exact entry shape, not just a string; history returns newest-first and respects a limit; `getSampleTracks` returns real ids; `getTrackLocation` returns the real path for a known id and `null` - never a guess - for an unknown one).
- Typecheck clean, build succeeds. Real build output re-checked: still 0 hits for `window.storage`/`api.anthropic.com`.

### Real-window check (Ranjish, confirmed)
Preferences persisted after a real restart, history showed newest first, Reveal in Finder opened a real Explorer window on the test file, and Always on Top kept the window in front. Step 4's four bridge functions confirmed working, for real.

**Also confirmed, real evidence, not assumed:** importing the 2-row test fixture genuinely replaced the saved 38,484-track library down to 2 rows (queried the real `.sqlite` file directly to check) - this is step 3's own documented "a full import replaces the table" behavior working exactly as designed, not a new bug. Flagging it here since it had a real, visible consequence during this test: re-import `Crates.csv` to get the real library back.

### A second real bug found during this same real-window test: two copies of the app running at once
The terminal showed `Unable to move the cache: Access is denied (0x5)` and a GPU cache creation failure, from two process IDs at once - a real second instance of the app had started while the first was still running. Confirmed the cause: both copies were fighting over the same Chromium GPU-cache folder on disk - and, more seriously, both would have been opening the exact same SQLite database file at the same time, risking write conflicts between them (not something to leave to chance in a desktop app).

**Fix:** added Electron's standard single-instance lock (`app.requestSingleInstanceLock()`). Only one copy of the app can ever run now; a second launch attempt just brings the real, already-running window to the front instead of opening a duplicate. Added a regression test (`security.test.js`) so this can't be silently removed later. 40/40 tests pass, typecheck clean, build clean, `requestSingleInstanceLock` confirmed present in the real compiled output.

### Real-window check (Ranjish, confirmed)
Single-instance lock: a real second launch correctly failed to open a second window, no GPU-cache error. Step 4 fully confirmed.

---

## Step 5, piece 1 — the pipe to the real backend (commit pending)

### Plan agreed before building anything (Ranjish's own rules)
- Port Mike's real screens, don't redesign them.
- Every AI request goes through the real backend server - this app must never call Anthropic directly or contain any key.
- `LIVE_AI_CALLS` stays `false`; use the simulated provider until a real call is explicitly approved.
- Ordered pieces: **(1) the pipe** -> (2) Library screen -> (3) Track Cheat core -> (4) daisy-chain/votes -> (5) Crate Cheat -> (6) Playlist Cheat -> (7) Account/Settings -> (8) polish.

### What was built (piece 1 only - no AI involved at all)
A real, proven HTTP connection from this app to the backend server, following CLAUDE.md Section 5.6's own architecture diagram exactly: the real network call lives in the **main process** (`src/main/backendClient.ts`), never the renderer. The renderer only ever asks main, through the same locked-door bridge from steps 1-4, to check the connection or create a session - it never fetches anything itself and never sees the dev token.
- `checkBackendHealth()` -> `GET /healthz` (no auth needed, matches the real route).
- `createBackendSession()` -> `POST /v1/sessions` with the dev-token `Authorization` header (`apps/desktop/.env`, mirroring `apps/server/.env`'s own `DEV_TOKENS` value - a local dev convenience, not a real secret, same category as the server's own dev token).
- Renderer: a new "Step 5, piece 1: backend connection" section - checks health on load, with a "Check again" button and a "Create a real session" button showing the real returned session ID.

### Verification done
- 45/45 tests pass (5 new: real request-shape checks against a stubbed `fetch` - correct URL, correct method, correct `Authorization` header, a network error caught and reported rather than thrown, a non-ok HTTP response reported as a clear failure). The real end-to-end network call itself is proven by the real-window check below, not by these - same approach as every other Electron-specific piece in this project.
- Typecheck clean, build succeeds.
- **Checked the real compiled renderer bundle specifically for this piece** (not just the old gate): zero hits for the dev token, and zero hits for the backend URL, anywhere in `out/renderer/assets/*.js` - confirming the architecture actually holds in the real build, not just in intent. The security gate (`window.storage`/`api.anthropic.com`) still holds too.
- Sanity-checked the real backend server directly (`curl`) against the exact calls the app will make - `/healthz` and `POST /v1/sessions` with the real dev token both responded correctly - before handing this to Ranjish, so a real-window failure would point clearly at the Electron side, not an unrelated server issue.

### Real-window check (Ranjish, confirmed)
Connection worked. Piece 1 confirmed working, for real.

---

## Step 5, piece 2 — the real Library screen (commit pending)

### Two speed questions, answered with real measurements before building anything
Ranjish asked these before any code was written, not after - both measured directly against the real ~38,484-track library:

1. **Does `tracks` have indexes for searching?** No. Measured plain substring search (`LIKE`) for "punk," "daft," "the" (worst case), and even an unfiltered fetch of all 38,484 rows: **7-12ms every time** - about 20x under CLAUDE.md's own 200ms/75k target. Also measured SQLite's FTS5 (full-text search) for comparison: **0-2ms** - genuinely faster, but not something a person could feel while typing. A plain index wouldn't help this query shape anyway (a leading-wildcard `LIKE` can't use one). **Decision: no index, no FTS5** - real, measured complexity-for-no-benefit at this size; FTS5 is the right tool to reach for later if the library grows far larger and search measurably slows down, not now.
2. One more real number that shaped the actual design: moving all 38,484 rows out of the database and across to the screen takes **~50-60ms total**. Cheap enough to do **once** when the screen opens; doing it on every keystroke would add a small but real lag while typing fast. So: fetch once, then search **instantly in the screen's own memory** from there - measurably faster overall than re-querying the database per keystroke, not slower.

### What was built
- `db/tracks.ts`'s `getAllTracksForLibrary` - one query, returns every track with only the fields the screen needs (no `location`/`extra` - keeps the one-time transfer lean).
- `library:getAllTracks` IPC function (main-owned, same pattern as every other IPC function so far).
- `renderer/src/library/filterTracks.ts` - the actual search logic, a small pure function (case-insensitive substring match across displayName/artist/title) so it's directly unit-testable without any React/DOM involved.
- `renderer/src/library/LibraryScreen.tsx` - the real screen: a search box, a live "Showing X of Y tracks" count, and a **virtualized** scrollable list using `@tanstack/react-virtual` (a small, well-established library chosen deliberately over hand-rolling the scroll math, which has real, easy-to-get-wrong edge cases). Only the rows actually visible in the scroll viewport are ever real DOM elements - CLAUDE.md's own R25 limitation ("Library list | only 500 rows") is now removed; all 38,484 tracks scroll, not just the first 500.
- Refreshes automatically after a new library import (via a simple refresh-signal counter), not just once at app start.

### Verification done
- 50/50 tests pass (5 new: `getAllTracksForLibrary` returns the right lean fields; `filterTracks`'s 4 cases - empty search returns everything, case-insensitive substring match, matches artist/title too not just displayName, no match returns an empty list cleanly).
- Typecheck clean, build succeeds. Security gate re-checked: still 0 hits for `window.storage`/`api.anthropic.com` in the real compiled output.
- `@tanstack/react-virtual` installed clean: 0 vulnerabilities.

### Real-window check (Ranjish, confirmed)
38,484/38,484 shown, scrolling smooth, "daft" narrowed instantly, clearing snapped back immediately. Also confirmed before committing: `npm audit` → 0 vulnerabilities, `@tanstack/react-virtual@3.14.15` installed. Piece 2 is not yet styled to Mike's real look (confirmed, deliberate - the visual port is separate, later work) - piece 2 only proves the mechanics.

---

## Step 5, piece 3 — Track Cheat core (commit `d2bef3e`)

### Confirmed before building anything (Ranjish's own check)
The recommendation logic is already built and tested in the backend - that was Phase 3/4's job, not this one. This piece adds only the screen (seed, sliders, button) and wires it to the already-existing `POST /v1/track-cheat/recommend` route; it changes nothing in `apps/server`. Follows `CLAUDE.md`'s own Phase 5 line: *"replace every `window.storage` use and every direct Anthropic `fetch` with the typed API client."* No session yet - chain/bridge/drift/daisy-chain memory is piece 4, kept deliberately separate (the real route runs fully stateless without a `sessionId`, which is its own documented behavior, not a shortcut taken here).

### What was built (first pass)
- `db/tracks.ts`'s `getAllTracksForBackend` - the fields the real `recommendTrackCheat` route actually reads (including `location`, needed to derive the same display name already computed at import time) - read fresh from this process's own database on every call, never passed through the renderer (same reasoning as piece 1).
- `backendClient.ts`'s `recommendTrackCheat` - posts to the real route, same auth pattern as every other call so far.
- `renderer/src/trackCheat/vibeLabels.ts` - Mike's real vibe-slider labels (`-8` "Vibe Lock" through `+8` "Total Chaos"), copied character-for-character from the reference spec's own `VIBE_LABELS` object, not reworded. Vibe `0` shows **no label**, matching the original app's own behavior (its label lookup genuinely returns nothing at 0) - not an invented placeholder.
- `renderer/src/trackCheat/TrackCheatScreen.tsx` - seed search (reuses the same `filterTracks` function from piece 2), vibe slider (-8..+8) with the real label and description shown live, energy slider (-16..+16), play-count mode (familiar/mix/deep), a results list showing name/bpm/key/lane, and the honest diagnostic line CLAUDE.md's own contract already returns: candidate pool size, fallback depth, requested vs. returned, and whether the call was real or simulated.

### First-pass verification
- 58/58 tests pass (8 new: Mike's real vibe labels locked in against the reference spec at -8/0/+5/+8; `getAllTracksForBackend`'s exact field set; `recommendTrackCheat`'s request shape - confirms the library array and every field name match what the real server route expects; a server-reported failure handled as a clear error; a network error caught, never thrown).
- Typecheck clean, build succeeds.
- Security gate re-checked, including the new surface: still 0 hits for `window.storage`/`api.anthropic.com`, and - specifically re-checked since this piece added more backend calls - still 0 hits for the dev token or the backend URL anywhere in the real compiled renderer bundle.
- **Sanity-checked the exact request shape against the real, running server** (mock provider, `LIVE_AI_CALLS=false`, untouched) before handing this to Ranjish: posted the same library/seedTrackId/vibe/energy/playCountMode shape the app will send, got back a real, valid simulated result. Server process stopped immediately after.

### Real bug found by Ranjish testing against his real 38,484-track library: HTTP 413

Seed picking, vibe labels, and sliders all worked. "Get Recommendations" failed with `Error: HTTP 413`. Root cause, confirmed directly: the app sent the entire library inline on every recommend call, and that request body exceeded Fastify's default ~1MB limit once the library was Ranjish's real size, not the small test library the first-pass tests used. Explicit instruction: **don't just raise the limit** - that would hide the real problem (a request that grows without bound as the library grows) instead of fixing it.

#### The fix, explained plainly, agreed before building

The library doesn't need to travel on every recommend call - it only changes when the DJ imports or re-imports. So: **sync it to the server once, then every recommend call afterward just says "use revision #5," not the whole library again.**

1. A new route, `POST /v1/library/sync`, takes the whole library and gives back a `libraryRevision` number. It has its **own**, much larger size limit (30MB) - `recommend`'s own limit is untouched.
2. `recommend` now accepts a `libraryRevision` instead of the library itself. Its request body stays tiny (a seed id and a few numbers) no matter how big the library is.
3. This is a **full-replace sync, not true incremental diffing** - every sync sends the whole library again, it doesn't compute "what changed since last time." CLAUDE.md's own fuller design (upserts/deletes against a last-known revision) is real work this doesn't build. Full replace was chosen because the desktop app already has the complete, current library in SQLite at all times, and syncing only happens rarely (app start, or right after a re-import) - not on every keystroke or every recommend call - so the extra complexity of real diffing isn't earning its cost yet. Written up in full in `docs/decisions/0009`.
4. **The server forgets the synced library on restart** (in-memory only, same as its existing session store) - so a `libraryRevision` the app is holding can go stale at any time, not just after a new import. When that happens, the server returns `LIBRARY_OUT_OF_SYNC` (a code CLAUDE.md's own Section 6.3 already documents for exactly this). The desktop app detects that specific error, **automatically resyncs once, and retries** - the DJ never sees a raw error for something the app can fix itself.
5. **Privacy, confirmed directly, not assumed:** the sync payload is the exact same lean shape already built for the Library screen in piece 2 (`id, displayName, artist, title, bpm, key, genre, year, playcount`) - it has never included `location`/file paths. The server also strips any `location` field from a synced payload anyway, as a second layer of protection, proven by a dedicated test (`libraryStore.test.js`) that sends a fake path on purpose and confirms it's never stored.

#### What changed to build this
- `apps/server/src/library/libraryStore.js` (new) - the in-memory, full-replace store.
- `apps/server/src/routes/library.js` (new) - the sync route, 30MB body limit.
- `apps/server/src/routes/trackCheat.js` - additively accepts `libraryRevision`; throws a new `LibraryOutOfSyncError` (mapped to HTTP 409) when a revision is stale or unknown. The old inline-`library` path is untouched - existing Phase 3/4 tests still exercise it directly.
- `apps/server/src/engine/trackNames.js`'s `getDisplayName` - additively trusts a provided `displayName` first (for location-less synced tracks), falling through to the exact original logic for anything without one.
- `apps/desktop/src/main/db/tracks.ts` - removed `getAllTracksForBackend` entirely. `getAllTracksForLibrary` (already built for the Library screen) is now also the sync payload - one lean shape, not two.
- `apps/desktop/src/main/backendClient.ts` - added `syncLibraryToBackend`; added `recommendTrackCheatWithAutoSync`, a plain, directly-unit-tested function that does the "sync if we don't have a revision yet, recommend, and if the server says `LIBRARY_OUT_OF_SYNC`, resync once and retry" logic - deliberately kept out of the IPC handler itself so it's testable without a real Electron environment.
- `apps/desktop/src/main/ipc.ts` - the `backend:recommendTrackCheat` handler is now a thin wrapper: it owns only where the cached revision lives between calls (module-level state, cleared after a fresh import), and calls the tested function above for everything else.

#### Verification after the fix
- Server: **119/119 tests pass** (16 new in 3 files - `libraryStore.test.js`, `trackNames.test.js`, and `librarySync.test.js`, the real-HTTP-layer proof). The two tests that matter most for proving this is the real fix, not a bigger limit in disguise: a synthetic ~38,484-track sync succeeds and a subsequent recommend call using only `libraryRevision` succeeds too; and `recommend` **still 413s** on an oversized **inline** library, confirming its own limit was never touched.
- Desktop: **64/64 tests pass** (rewrote the old inline-library `recommendTrackCheat` tests to the new `libraryRevision` shape; added tests for `syncLibraryToBackend` and for `recommendTrackCheatWithAutoSync`'s sync-first/skip-sync-when-cached/resync-and-retry-once/resync-failure-reported paths). Fixed a real bug in the tests' own shared fetch-stubbing helper while writing these - it restored the real `fetch` before a test's second sequential call ever fired, which only this piece's multi-call tests exposed.
- Typecheck clean (`tsc --noEmit`, both configs), real build succeeds.
- Security gate re-checked on the real compiled output: still 0 hits for `window.storage`/`api.anthropic.com`, and 0 hits for the dev token or the backend URL anywhere in the compiled renderer bundle - confirming the sync/resync logic, like everything else, stayed entirely on the main-process side.
- All server and desktop test runs done with `--test-concurrency=1` (now the permanent default in both `package.json` files, per Ranjish's standing instruction after a parallel test run exhausted his laptop's memory mid-session and crashed it).

### Real-window check - confirmed by Ranjish, 2026-10-11

Checklist run as planned, with one honest difference from how it was written: by this point `LIVE_AI_CALLS=true` in `apps/server/.env`, so the backend was calling the real Anthropic API, not the mock provider the checklist's step 1 assumed. That's a stronger result, not a weaker one - this is the real regression test for the 413, actually exercised against the real AI, not simulated.

**Result:** searched for a seed, moved the vibe slider (label text changed correctly), clicked "Get Recommendations" against the real, full library. Got back **10 of 20 requested**, `candidatePoolSize: 100`, `fallbackDepth: 0` - a clean first-try result, no fallback chain needed. Marked `simulated: false` (real AI). The 10 returned songs fit the seed musically. No 413, confirming the library-sync fix works end to end against the real backend and the real AI.

Step 5, piece 3 is fully confirmed working, for real, with real AI - not just simulated.

(The second-click-is-fast and stop-server/auto-resync checks from the original plan were not separately reported back - only the core recommend-against-real-AI result above is confirmed with evidence. Treat those two as still open if they matter later.)

## Step 5, piece 5 - Crate Cheat (stopped mid-check, 2026-10-30)

Crate Cheat screen built and committed (`6bf186a`), same pattern as Track Cheat. Ranjish's real-window check against his real library (real AI on) found a real bug: prompt "music for the hip hop", size 10, mix mode failed with `stop_reason:"max_tokens"` ("Response cut off..."). Confirmed with real evidence the Oct 12 max_tokens fix (`0008`) was present and unmodified, and computing the identical numbers (requestCount 15, ceiling 8700) as the scenario it was already tested against - so the formula wasn't the problem, but there was no logging anywhere to see what the model's real token usage actually was for that call.

Added real per-call diagnostics logging and replaced the misleading "try a smaller track count" message (committed `ce1f4ce`, `docs/decisions/0012`). **The failing request has not been re-run yet with this logging in place** - that's the next step: re-run "music for the hip hop" / size 10 / mix against the real AI, read the real `outputTokens`/`thinkingTokens`/`stopReason` from the server console, and only then decide whether anything (a limit, a formula) should actually change.

**Status: Crate Cheat is NOT yet confirmed working end-to-end with real AI.** Both commits above explicitly flag their real-window check as pending/incomplete. Stopped here for an exam; resume by re-running the same failing request.

**Resolved, 2026-10-30:** re-ran the same request with the new logging in place. The real numbers showed the ceiling and the request size were not the actual problem - thinking varies a lot from call to call and does not track pool size, confirmed across three real calls. Applied a stopgap (`docs/decisions/0013`, third time for this failure, marked clearly as a stopgap, not a real fix) and closed a second logging gap in the knowledge-resolver call. Ranjish's real-window re-check passed. Committed `964c686`, `110684c`'s predecessor. Crate Cheat is now confirmed working end-to-end with real AI.

## Step 5, piece 6 - Playlist Cheat, plain text only (committed, 2026-11-04)

Built the plain-text half of Playlist Cheat (parse, match against the real library, pick 1/3/5 versions per song). Spotify URL import left out on purpose - that's Phase 6 (needs D2, the Spotify secret rotated, and a proxy audit, none done). Confirmed directly against the reference source that the real matcher makes no AI calls at all - an AI-based picker exists in the source but is marked dead code by Mike himself and has zero real call sites, independently re-confirmed. Runs entirely in the desktop renderer, no call to `apps/server`.

Ranjish's real-window check found a real bug: pasting an artist name with no title (copied straight from his own Library screen) returned "no match in your library," wrongly implying he didn't own a song he actually owns several versions of. Confirmed, including against Mike's own verbatim source run standalone, that this is an existing limitation in the real prototype (artist-only input was never supported), not something this port introduced. Fixed the wording only (`docs/decisions/0014`) - no matching logic changed. Checked again by Ranjish, passed. Committed `110684c`. Not pushed.

**Backlog (noted, not started):** rewrite `docs/decisions/0006` through `0013` in the same plain-English style as `0014`, so the whole folder reads consistently for Mike and Paul, not just the newest entries.

**Note for anyone picking this up later (2026-11-08):** Ranjish's own Anthropic API key expired on 2026-11-04. All the local, simulated-provider checks in this phase don't need it and keep working fine - but any real-AI check (`LIVE_AI_CALLS=true`) will fail with an authentication error until he generates a new key. If a real-AI check suddenly starts failing with an auth-shaped error, check this before assuming something in the code broke.

## Step 5, piece 7 - Settings screen (in progress, real bug found 2026-11-08)

Settings screen built (theme, Always On Top, Style Profile, Do Play/Do Not Play, History, Report a Problem) - see `docs/decisions/0016`. Ranjish's real-window check found a real bug: a session-only Do Not Play entry survived a full app restart, which CLAUDE.md's own Phase 5 goal line explicitly says should not happen. Root cause confirmed with real evidence (see `docs/decisions/0018` once written) before any fix - this port's own `persistLocal` function never filtered out session-only entries before writing to local storage, unlike Mike's real `persistPrefs`, which does. Same flaw affects both Do Play and Do Not Play. Not yet fixed - investigation reported to Ranjish, fix pending his approval.

Settings screen remains uncommitted pending this fix and Ranjish's remaining checks (theme-after-restart, session-vs-permanent-after-restart, Always On Top, Report a Problem).

---

### Resolution (commit `7739eb98`, 2026-10-29) — the database safety gap, closed before piece 4

Not itself a numbered piece. Before this, `openDatabase()` only recovered from a file already corrupt on open — it never backed up a healthy file before migrating it, never refused a database newer than the build's migrations understood, and ran multi-migration batches outside a single transaction.

Added, per CLAUDE.md Section 6.2: a verified backup before migrating any database with real data (SQLite's own online backup API, so WAL data not yet checkpointed is still captured — verified via `integrity_check`, schema version, and per-table row counts); a "too new" guard (`DatabaseTooNewError`) that refuses to open for writing rather than running silently on an unknown schema, surfaced as a real native error dialog that quits the app; all pending migrations now run inside one transaction, so a mid-batch failure rolls back completely.

Credited to Hannah Sitther (`hannah/phase5-desktop`, `db/backup.ts`/`db/connection.ts`) for the WAL+`synchronous=FULL`+`foreign_keys=ON` pragma combination, the busy-timeout value, and the backup technique itself — reimplemented against this project's own `schema_meta` table rather than her schema-migrations design.

68/68 tests pass (5 new). Real-window checks confirmed by Ranjish: normal launch against his real 38,484-track library unaffected; bumping the real db's schema version to 999 produced the real error dialog with no file touched; reverting to the real version opened normally with all data intact.

---

## Step 5, piece 4 — Track Cheat daisy-chain and votes (commit `f406293b`, 2026-10-29)

Wired the Track Cheat screen into the real session system Phase 3/4 already built server-side (`sessionEvents.js`) — no new chain/bridge/drift/exclusion logic here, only client-side plumbing: a session created once on screen load; a `seedDropped` event before every recommend call (`external` for a manual search pick, `ccdjResult` for daisy-chaining a result back in as the new seed — the server derives chain depth and bridge/drift detection from that event history, not from anything the client computes); real 👍/👎 buttons sending `vote` events, so a thumbs-down genuinely excludes a track from every future recommendation this session (R12), not just this screen's view; `recommendTrackCheat` now forwards `sessionId`/`clientSeq`/`expectedStateVersion` and surfaces chain/trigger/mode/`stateVersion` back to the screen.

72/72 tests pass (5 new). Sanity-checked the real `seedDropped`/`vote` event shapes against the real running backend (session routes only, never the recommend route itself, to avoid a real paid call) before handing off. Real-window checks confirmed by Ranjish: session created on load, a fresh seed worked, daisy-chaining advanced chain depth 1 then 2, status line showed `trigger: daisyChain` / chain depth 2 against the real AI.

---

## Step 5, piece 7 — resolution (Settings screen; see note below on piece-number reuse)

The existing report left piece 7 uncommitted, pending a fix for a session-only Do Not Play entry surviving a restart. That closed out over four commits:

**Prerequisite (commit `632e1028`, 2026-11-04, `docs/decisions/0015`):** found while planning Settings — Track Cheat, Crate Cheat, and the main window were each creating their own server session; Crate Cheat sent no session id at all, so a Track Cheat thumbs-down could never reach Crate Cheat's Do Not Play/staleness checks. App.tsx now creates one session on startup, passed down to both screens; neither creates its own anymore. No change to selection/prompts/ranking. Confirmed by Ranjish, real AI, two rounds: thumbs-downed 11 songs in Track Cheat, built two "hip hop" crates, none of the 11 appeared in either.

**Piece 7b (commit `87bcacb5`, 2026-11-08, `docs/decisions/0017`):** a high/low effort testing dropdown on Track Cheat and Crate Cheat, default unchanged ("high"). Backs it with shared `callWithEffortRetry.js`: watches one real call for a cut-off (`max_tokens`) or a ~45s stall, retries once at low effort, reports plainly rather than failing or waiting out a much longer timeout — error recovery, not a ranking change, so no Mike sign-off needed. Confirmed by Ranjish, real AI, both screens: low effort returned in 7-11s across three prompts; high effort stalled past ~45s once and the automatic retry fired as designed, returning 10 real songs instead of an error. *(Note: `docs/decisions/0010`, referenced in this same commit message as already covering Track Cheat's Oct 29 effort plumbing, does not exist as a file — not recorded.)*

**Piece 7 itself (commit `d952c127`, 2026-11-09):** Theme (accent/background/light-dark — now actually persisted, `docs/decisions/0016`, since Mike's own prototype never saved this despite CLAUDE.md's Phase 5 goal requiring it), Always On Top, Style Profile, Do Play/Do Not Play with session-vs-permanent entries, a first real History panel (view + JSON/CSV export, explicitly marked on-screen as a simplified first version), Report a Problem. Consolidated into one screen rather than Mike's four separate popups since the shared header those hang off didn't exist yet — a packaging difference, not a behavior one (`docs/decisions/0016`). Left out on purpose: login, pricing/referral (Phase 6/D2), themed logo (needs Mike's assets), rating prompt, DEBUG_MODE, Gig Mode (lives in Track Cheat itself) — all in `docs/QUESTIONS.md`.

The actual bug fix (`docs/decisions/0018`): confirmed directly against Mike's own source first — his `persistPrefs` filters to permanent-only before writing to storage; this port's `persistLocal` didn't, so a session-only entry sitting in state got written to disk the next time anything else triggered a save. A port defect, not something Mike's code also has. Fixed by pulling the filtering into one shared, tested function (`buildStoredPrefsPayload`) so every save site gets it right by construction; same bug confirmed and fixed for Do Play too. 139/139 tests pass (4 new covering the exact repro). Checked twice by Ranjish in the real window: both lists now correctly clear session-only entries on a full restart while keeping permanent ones.

**Piece 7c (commit `37121c67`, 2026-11-09):** crate list moved to App.tsx, shared by Crate Cheat and Playlist Cheat (same pattern as the shared session). Playlist Cheat's new "Add To Crate" appends to it, matching Mike's source exactly — including no deduplication. Checked by Ranjish: build → 10, Add To Crate → 11, accidental double-click → 12 with the same song twice (confirms no dedup), new build replaced it back to 10.

---

## Step 5, piece 8 — Export on Crate Cheat and Playlist Cheat (commit `b8553192`, 2026-11-09)

CSV/M3U/JSON/TXT/Copy, ported from the source's `genericExport` family. Native save dialog replaces the source's browser Blob-and-anchor download — the only mechanism change; content and shapes are ported, not redesigned. Crate Cheat gets per-track checkboxes + Select All, resetting to all-true on every list mutation (matching source's own `setPlaylist`/`setSelected` pairing); Playlist Cheat needed no new selection UI since its one-match-per-song radio selection already is the export filter. Preserves one confirmed real asymmetry rather than smoothing it over: Crate Cheat's export includes each track's real file location; Playlist Cheat's never did in the source, so this port doesn't add it.

152/152 tests pass (13 new). Manually checked in the real window by Ranjish: checkboxes/Select All, all five export formats on both screens, the real-paths asymmetry, and selection-reset-on-mutation.

---

## Step 5, piece 9 — Duplicate Finder (commit `d4cbcbc0`, 2026-11-10)

Ported from `runDupScan`/`extractCore`/`getVersionTags`/`sigsCompatible`: bucket by cleaned title, pairwise-compare on name overlap + duration + BPM, gated by version-family compatibility (a Redrum is never compared against a plain Remix of the same song). Groups split Likely/Possible, Keep/Trash per track, defaulting to Keep. Removal is session-only by default, matching source's R20 exactly and deliberately kept that way even though this port's library is a real database: "Send to Recycle Bin" only hides tracks from this session's view (nothing written to disk, fully restorable). A separate "Apply Permanently" action does a real database delete, gated behind a confirm dialog stating the count and that audio/video files are never touched. Two open questions recorded in `docs/QUESTIONS.md`: whether Mike wants permanent removal in CCDJ at all, and whether Dirty/Clean should split into separate version families (confirmed his own source groups them together today — this port matches that, not a bug). Preview playback deliberately deferred (needs the `ccdj-media://` protocol).

165/165 tests pass (13 new). Manually checked in the real window by Ranjish: scan against his real ~38k-track library (795 groups), Keep/Trash, session-only removal + Restore + survives a restart, Apply Permanently (wording, real deletion, survives a restart, Cancel does nothing).

---

## Step 5, piece 10 — Gig Mode (commit `8abe3096`, 2026-11-11)

Confirmed directly against the source (not CLAUDE.md's description) before building: the toggle lives inside Track Cheat's own body, not Settings, and turning it on changes nothing about state or logic — same screen, same handlers, same session, just a denser layout with navigation hidden. This app had no tab bar yet at this point (every screen stacked on one page), so the faithful equivalent was hiding every other section instead, leaving a denser Track Cheat with dev chrome (piece header, debug line, effort dropdown) dropped, matching source's own dropped captions.

165/165 tests pass (no new pure logic — a layout/visibility toggle, verified in the real window). Manually checked by Ranjish: Gig Mode hides every other section, layout visibly tighter, Get Recommendations still works, exiting restores everything with seed/sliders/results/votes untouched.

---

## Step 5, piece 11, Stage 1 — shared header, real tabs, Account tab (commit `5c232ebd`, 2026-11-11)

Replaced the stacked-page dev shell with the source's real structure: sticky header (wordmark, 5-icon row), a real 5-tab bar launching on Account — confirmed as his own deliberate fix (`var [tab,setTab]=s(4)`), not Track Cheat as CLAUDE.md implies. Gig Mode now only has to hide the tab bar, since real tabs already mean only the active one renders. Four logos extracted from the source's embedded base64 to real PNG files, swapped dark/light with theme. One shared theme hook (`useSavedTheme`/`deriveTheme`) replaces two independent copies of the same preference, fixing a real bug found during review: Save Theme persisted correctly but never told the header to re-render, so a change only showed up after restart. Account tab ports the login/trial/pricing card as the Phase 6 placeholder; `PhasePlaceholder` itself stopped desaturating its children in this piece, since grey-and-disabled read as "broken," not "not built yet." `CLAUDE.md` added to `.gitignore` in this same commit, confirmed via `git check-ignore`/`git ls-files`/`git log --all --full-history` that it has never appeared in any commit on any branch.

171/171 tests pass (6 new). Manually checked by Ranjish across two review rounds: all 5 tabs, light/dark swap, pin, settings-bridge icons, Gig Mode hide/exit, library persistence, live theme application on Save, Account tab styling against the real source side by side.

---

## Step 5, piece 12, Stage 2a — Track Cheat real styling + real-ified features (commit `4574bbd3`, 2026-11-12)

Shared components ported verbatim with line numbers checked individually, not assumed uniform. Full render order now matches the source exactly (the first pass had search+GO above the sliders — wrong). Four previously-unbuilt pieces built for real, not placeholders: Vibe Prompt threaded through the full IPC chain (verified with a real paid AI call — "only play redrums" returned only redrum-named tracks); real external-file drag-and-drop seeding; Auto-Seed toggle gating the drop handler; Deck Watcher shell (real toggle, two deck slots, Simulate Drop — matches source's own "Live feed requires desktop app" caption, so this is parity, not a gap; CLAUDE2.md marks it Phase 5/done, only the real Serato feed is Phase 8). Caught and fixed two regressions during its own completeness check: the seed card was missing the chain-link indicator and the Try Again button. A real finding during the real-AI check: the Vibe Prompt's candidate pool jumped from ~100 to 2,525 tracks via the same uncapped `mergeTypeLockIntoCtx` mechanism already open as R3 — a third, independent confirmation via a different code path.

185/185 tests pass (14 new). Manually checked by Ranjish across multiple rounds: colors/theme, full screen order, Deck Watcher, drag-drop seeding + gating, chain indicator, Try Again, sorting, votes, Gig Mode, and a real paid AI call confirming the Vibe Prompt reaches the prompt.

### Piece 12, continued — Track Cheat empty-library card (commit `c0b80361`, 2026-11-12)

Ported verbatim (`EmptyLib`): replaces Track Cheat's entire body when the library is empty, including the Gig Mode button itself — confirmed the source wraps everything, not just part of the screen. Built as a shared component since the source reuses the identical card on Crate Cheat and Playlist Cheat too. Also decided (recorded in CLAUDE2.md, not built): the `superseded`-response warning will not be ported — it's this port's own protection, not a source feature, and is currently unreachable through the UI since Go/vote/daisy-chain are all disabled while a request is in flight.

**Ranjish's real-window check for this card was explicitly flagged as still pending at commit time** — the Library tab had no Clear Library button yet, so there was no way to empty the library and see the card render. Committed at his explicit instruction with the gap stated plainly. **No later commit message confirms this check was ever completed** — treating it as still open, not recorded as verified.

185/185 tests pass — typecheck/build verified mechanically; the real-window check is the only outstanding item.

---

## Step 5, piece 13-15, Stage 2b — Crate/Playlist Cheat real styling, export menu, Playlist Cheat state fixes (commit `bc95e3f3`, 2026-11-12)

Restyled Crate Cheat and Playlist Cheat to match the source's render order, colors, and wording, reusing Track Cheat's shared pieces and adding new ones (`RadioPillPicker`, `CheckboxTrackRow`/`CheckboxListHeader`, `normalizeSmartQuotes`). Found and fixed during the real-window check that followed: Playlist Cheat's matched results/selections were local `useState`, wiped on every tab switch — same root cause piece 7c already fixed for `crateList`, never applied here; lifted to App.tsx. Deselect was impossible (fixed to match source's toggle-to-zero behavior). Select All was a no-op, now restores a song's current-or-default pick — deliberately not the source's literal "select every match," which breaks its own one-per-song rule (flagged for Mike). Export menu expanded from 4 formats to the source's real 10 entries (icons, notes, "Desktop" badges on the 5 unready DJ-software exports) via a shared `ExportMenu`. Playlist Cheat's Vibe Prompt field, missing entirely, was added along with the real hard type-lock filter behind it, duplicated client-side from the already-tested server copy. Investigated and closed a reported alignment difference, traced to a throwaway local Vite harness outside this repo, not the real source.

*(Note: this commit message references `docs/QUESTIONS.md` for the Select-All deviation but does not cite a decisions-doc number; the commit's body contains no explicit "Ranjish confirmed" verification sentence — not recorded as independently confirmed in the commit message itself, though the bug-fixes described were clearly found via real-window testing.)*

---

## Step 5, piece 16, Stage 2c — Library + Duplicate Finder real styling, real drag-drop import, Clear Library (commit `e97f66f8`, 2026-11-13)

Restructured `LibraryScreen.tsx` to own the whole Library tab in the source's real render order, with Duplicate Finder moved inside the Library tab (between the Resolver and "Your Library"), not a separately-stacked section. Real, not decorative: drag-and-drop CSV import (reusing the existing dialog-based import pipeline, never a path, holding CLAUDE.md 5.4/7.5's path-privacy rule); Clear Library, ported literally with no confirmation (matching source's `setLibrary([])`), also clearing `crateList` to match source's `setPlaylist([])`; Duplicate Finder's two independent 520px scroll boxes; Show In Finder wired to the real `window.ccdj.showInFinder`. Library Enrichment and Artist Era Resolver ship as real-looking, inert `PhasePlaceholder` shells (Phase 6/7); Duplicate Finder preview gets the same treatment (Phase 8). Caught and fixed during the port: the Keep/Trash pills' selected background was using the theme's accent color for both actions instead of red specifically for Trash.

*(No explicit Ranjish real-window confirmation sentence in this commit message — not recorded.)*

---

## Step 5, piece 17-18 — Track Cheat thumbs-up reseed + free-typed GO resolver (commit `f05dbc58`, 2026-11-13)

Thumbs-up reseed (`handleLikeAsSeed`) ported exactly: title-only match, BPM window, genre priority by vibe sign, 10-cap sorted by BPM, the literal "No Other Versions Found In Your Library." text, `likedAsSeed` history trigger. ResultRow's thumbs-up now calls `onVote` AND `onLikeAsSeed` unconditionally on every click, including on an un-vote click, matching the source's own unconditional double-call. Chain-depth reset on this path is local/display-only, not sent to the server — a generic `seedDropped` event here risks being misread as an external swerve while a chain is active, flagged as a musical-behavior risk not worth guessing at. Free-typed GO now resolves typed text client-side (exact match, then word-overlap scoring with typo tolerance and a 0.4 floor) and fetches from the resolved track. One deliberate deviation recorded in CLAUDE2.md and `docs/QUESTIONS.md`: below the 0.4 floor the source fetches anyway with no real seed; this port shows "No match in your library" instead, since that's the one place the source breaks its own library-first rule. Promoted `fuzzyEq`/`levenshtein`/`extractCore` to `shared/` rather than duplicating them a third time.

Real-window finding recorded for Mike, not a bug: thumbs-upping a title can pull in a different song that happens to share it (David Guetta's "Bad" also returned Michael Jackson's "Bad") — the source's own title-only matching rule, working as written. *(This finding implies real-window testing occurred; no separate explicit confirmation checklist sentence is present.)*

---

## Step 5, piece 19 — batch of low-priority ports (commit `02ede454`, 2026-11-13)

Six items, two already done (Crate Cheat's Enter-to-build shortcut and smart-quote normalization — built during Stage 2b, CLAUDE2.md's status rows just never updated), one pulled from the batch (the History icon's storage-health indicator — real cross-screen state plus an unanswered product question, deferred). Built for real: seed-search × now also clears results; "Add To Crate" provenance tag (`CrateTrack.reason`, "From Spotify" unconditionally, matching source's own hardcoded string, surfaced only in Crate Cheat's JSON export); Style Profile & Play Lists' two missing/paraphrased warning footnotes, now verbatim; Settings' Custom color picker (conic-gradient swatch + real `<input type="color">`).

*(No explicit Ranjish real-window confirmation sentence in this commit message — not recorded.)*

---

## Step 5, pieces 20-22 — History panel Piece A (recording) + thumbs-up race fix + readability (commit `29cf1885`, 2026-11-13)

**Piece 20 (recording):** `history.update(id, patch)`, richer seed/result entries (bpm/key/genre/year, vibe/energy, chain/mode), real per-result outcome patching on vote, honest explicit triggers (search/daisyChain/manualRetry/freshSeed/likedAsSeed) replacing a 2-way guess from origin alone. Ported to the extent honestly recordable — three deliberate limits recorded in CLAUDE2.md (3 outcomes not 5, flat chain/mode only, no Force Save Now).

**Piece 21 (thumbs-up race fix):** a real-window check found thumbs-up wasn't patching the history entry. Reproduced for real: `ResultRow`'s up button fires `handleVote` and `handleLikeAsSeed` back to back; `handleVote` awaits a backend HTTP round trip before reading the shared history refs, but `handleLikeAsSeed`'s local SQLite write resolves faster and overwrites those refs first — the vote patched the wrong entry. Confirmed with a realistic-timing simulation, then confirmed for real against the live app database (5 separate up outcomes traced to the correct entry, via new `scripts/dumpHistory.js`). Fixed by snapshotting the refs synchronously before the first await, deciding at write time whether the live refs still point at the same entry.

**Piece 22 (readability fix):** the raw list rendered `JSON.stringify(entry)` inline with no indent, laying out as one unbreakable line that visually cut off at the panel's edge — this directly caused two false alarms during pieces 20/21's own real-window checks. Fixed with one-line collapsed summaries (time, trigger, seed, resultStatus, outcome tally), click to expand, plus a filter box; `history.list(50)` bumped to 200.

**Explicitly flagged as unverified at commit time:** the filter box and the live tally-after-a-vote — Ranjish confirmed the summary rows and expand/collapse render correctly, but had not yet typed into the filter box or voted to watch a tally update live. Committed at his explicit instruction with the gap stated plainly. **No later commit confirms these were subsequently checked** — carrying forward as open.

237/237 tests pass. Typecheck/tests/build verified mechanically.

---

## Step 5, piece 23 — manual-retry chain-break + session 409 + screen state lost on tab switch (commit `ccdb2cc3`, 2026-11-20, `docs/decisions/0020-0021`)

**R11 — manual-retry chain-break:** the source's own Try Again takes a different branch, with no retry counter and no chain-break, when the active seed came from the search box versus any other origin. Added `seedFromSearch` to track that distinction, and a dedicated `tryAgain` session event instead of sending another `seedDropped`, which was misclassifying every retry mid-chain as an external swerve.

**`docs/decisions/0020`:** Track Cheat died with HTTP 409 after a tab switch until a full restart. Root cause: `TrackCheatScreen` re-seeded its own `clientSeq` back to 0 on every mount, while the server's session had already moved on — every event after that was rejected as stale forever. Confirmed pre-existing by stashing uncommitted work and reading the committed code directly before touching anything. Fixed by lifting the session's `clientSeq`/`stateVersion`/chain depth into App.tsx, the same pattern already used for `crateList`/`playlistCheatWork`.

**`docs/decisions/0021`:** found immediately after 0020 shipped — switching away from Track Cheat and back wiped the seed, results, and search text too. Same root cause as Playlist Cheat's own "Finding 3," cited in this commit message as `docs/decisions/0019` — **which does not exist as a file; not recorded.** Lifted everything the screen showed into App.tsx. Checked whether Crate Cheat had the same problem rather than assuming only a cosmetic gap applied — it did: `selected` was recomputed to "select all" on every mount, silently reselecting tracks a DJ had deselected before switching tabs. Fixed in the same piece.

241/241 desktop tests pass (4 new), 140/140 server tests pass. Ranjish's real-window check confirmed all three pieces together: the 409 is gone, both screens' state survives a tab switch, nothing else regressed.

---

## Settings split into real popups — Settings, Style Profile, History (commit `c307c9d5`, 2026-11-20)

*(Labeled "piece 13" in its own commit subject — note the collision with `bc95e3f3`'s "piece 13-15," above, which is a different, earlier piece. Reported here as found, not renumbered.)*

Piece 1 of the Settings 6-popup split. The header's three icons now open three distinct real popups instead of one shared bridge screen; the old `SettingsScreen.tsx` is deleted, its content fully redistributed. Settings (theme + referral) ports the live-preview-while-open behavior for the first time — the whole app shows the unsaved theme pick while the popup is open, not just the popup itself; this never existed in the old bridge screen. Style Profile & Play Lists gets pill-chip styling for Do Play/Do Not Play, replacing plain list text — existing logic unchanged. History gets real popup chrome around the existing piece 20-22 content, unchanged — the real detail-pane redesign is deliberately deferred as "History Piece B" (below). Two real port errors found and fixed: "Report a Problem" was in the wrong place the whole time (source has it on the Account tab, not Settings — moved); the old Settings screen had a "Light mode" checkbox the source does not have in its real Settings popup at all (removed as a port correction, not a feature removal — the header's sun/moon icon is unchanged and still the only control).

241/241 tests pass (unchanged — pure UI restructuring). Ranjish's real-window check confirmed all ten check steps: three distinct popups, live theme preview + revert + save + restart, custom picker, referral placeholder, Report a Problem on Account, Gig Mode unaffected, nothing else moved.

---

## Startup preferences reminder (commit `7c0c074f`, 2026-11-20)

*(Labeled "piece 14" in its own commit subject — same note as above on piece-number reuse.)*

Ported the load effect + ref-guarded show effect and the popup itself. App.tsx loads styleProfile/doPlayList/doNotPlayList/`dontAskPrefsReminder` once per launch to decide whether to show it, mirroring the source's split between a load effect and a separately-gated show effect. Chrome deliberately not flattened to match the other three popups — checked directly, not assumed uniform (darker backdrop, higher z-index, no click-outside close, different border alpha). A real gap found and fixed while building, not a design choice: `dontAskPrefsReminder` was never part of this port's stored-prefs shape — without fixing that, ticking "don't ask again" would have been silently overwritten back to false the next time any prefs save fired, since saves always write the whole shape together. `scripts/resetPrefsReminder.js` added so the reminder can be re-tested without wiping the library/history/theme.

246/246 tests pass (5 new). Ranjish's real-window check confirmed all nine steps: appears on restart with only non-empty lines, darker backdrop with no click-outside close, checkbox doesn't close the popup, stays suppressed after ticking don't-ask, the reset script brings it back, doesn't appear with no permanent prefs saved.

---

## Decision only — thumbs-down is Track Cheat only (commit `f3313d3e`, 2026-11-20, `docs/decisions/0022`)

No code change. Mike decided a Track Cheat thumbs-down should only ever affect Track Cheat — a thumbed-down song should keep showing up as a normal Crate Cheat candidate. This reverses the *intent* written into `docs/decisions/0015`, which framed "a thumbs-down in Track Cheat had no way to reach Crate Cheat" as a bug. Checked the actual code first: Crate Cheat's candidate building has zero references to `downvotedTrackIds`/`shownTrackIds`/`playedTrackIds` anywhere — it never consulted Track Cheat's exclusions. 0015's session-*object* unification (needed for chain state/drag lean) is still correct and unchanged; the specific exclusion check 0015 described as its own proof of success was simply never wired in. `docs/decisions/0022` records this; 0015's status line now points to 0022 rather than being silently edited, per the folder's own "supersede, don't rewrite" rule.

---

## Packaged-app exclusion check — CLAUDE.md 11.3's Phase 5 gate (commit `0f6fbf1a`, 2026-11-20)

Phase 5's own completion gate, attempted here for the first time — no packaging tool existed in the repo before this. Three scripts: `package:dev` (unsigned dev packaging via `@electron/packager`, deliberately not `electron-builder`/Forge, since this has no signing/notarization pipeline to reach for — that's Phase 10, needing an Apple Developer account this project doesn't have); `exclusion-check` (extracts the real `app.asar` and searches every file for forbidden devDependencies, `.env` files, source maps, the reference prototype, Anthropic/Spotify/private-key secret *patterns* — never the real `SPOTIFY_CLIENT_SECRET` value itself, per CLAUDE.md's own rule — provider hostnames, `window.storage`, real sentinel phrases from the server's prompt builders, and any path reference to `apps/server`); `exclusion-check:network` (launches the packaged app and watches its real OS-level connections during a live, human-driven fetch).

Two real findings during first runs, both fixed: a stray Vite dev-server cache on disk shipping its own `.map` files; `@tanstack/react-virtual`'s own legitimate npm package also ships `.map` files — no carve-out for "only third-party," so an `afterCopy` hook strips every `.map` file regardless of origin. One real finding during Ranjish's own real-window check: the packaged app hung forever on "Still connecting to the backend session," because `.env` correctly does not exist inside `app.asar` and `BACKEND_DEV_TOKEN` came back empty — the correct, safe consequence of `.env` not shipping, not a bug. Fixed the *test script* (not the package) to load the local `.env` itself for the spawned process. Also fixed, found only by actually running the network watcher: IPv6 loopback (`::1`) was being misclassified as non-loopback because address and port were concatenated then re-split on `:`, lossy for any IPv6 address.

Ranjish's real-window check: a real Track Cheat search + daisy-chain (real AI calls) during the network watch window showed 5 established connections to `::1:8080` (the backend over IPv6 loopback), zero non-loopback. Static check passes clean against 226 real files, 0 findings in checks 3-10. **Not built here, on purpose:** code signing, notarization, certificates (Phase 10). **Not proven here:** the real macOS build — this is Windows dev packaging for the exclusion check only.

---

## History panel "Piece B" (commits `96072c44`, `2539caad`, `246ffd80`, `68189802`, `63244f45`, `69ed4304`, `bdb5fd60`, all 2026-12-08)

The detail-pane redesign explicitly deferred during the Settings split above, sized separately in CLAUDE2.md as "Multi-day." Landed as seven commits; presented here by piece letter for readability — the actual commit order was B3 → B4 → B1 → cap-fix → B5 → B2 → B6, not alphabetical, which is worth noting plainly rather than implying a tidier sequence than what happened.

- **B1** (`96072c44`) — schema migration (version 4): `note TEXT`, `sessionTag TEXT` added to the `history` table, expand-only per CLAUDE.md 6.2. Additive storage only at this point — nothing read or wrote these columns yet.
- **B2** (`2539caad`) — a general native save-text-to-file capability, replacing the source's browser `<a download>` trick (no cancel signal, no write-failure signal, no collision handling in that model at all). Deliberately general, not History-specific, since B6 needs it four ways.
- **B3** (`246ffd80`) — period-grouped date sidebar, porting `historyByDate`/`groupSessionsByPeriod`/`fmtHistoryDate` as pure functions (`historyPeriods.ts`). One real adaptation, not a behavior change: the source trusts array order for a group's first/last entry because its own history stays sorted ascending; this port's data arrives descending, so min/max timestamp is computed explicitly instead.
- **B4** (`68189802`) — outcome chips + vibe/energy/genre summary line, as pure data functions (`extractResultChips`, extended `summarizeHistoryEntry`); chip color/label logic stays in the UI file.
- **Cap-fix** (`63244f45`) — found while verifying B1: the panel's date sidebar loaded `history.list(200)` up front, so once more than 200 rows existed, older sessions silently vanished from the sidebar with no error. Fixed with two new SQL-side functions: a cheap date+count query for the sidebar, and a full-rows-for-one-day query fetched only on click (never capped, since it was never loading "everything" to begin with).
- **B5** (`69ed4304`) — notes and session tagging get real columns (B1's migration), not blob fields folded into the entry JSON, so export/filter can query either directly. The CSV export, found to be silently dropping both, was widened.
- **B6** (`bdb5fd60`) — the four real export actions (Export JSON/CSV for a selected date, Export All History, Clear All History with confirmation), replacing the two textarea-and-Copy buttons, routed through B2's save capability. "Export All" has no limit at all — tested against 500 rows, past both the old 200-row cap and Mike's own never-ported 300-row cap (R23). Clear All requires a confirmation, a deliberate divergence from the source's own one-line, no-confirmation `clearHistory` — Ranjish's call, flagged to Mike as worth raising, not silently diverged from. This commit also carries all the remaining IPC/preload/renderer wiring for B2, B5, the cap-fix, and B6 together, bundled rather than split — per explicit instruction not to force a clean split where the files don't actually separate (`ipc.ts`'s B2 code imports a module B2 itself creates; any earlier partial version wouldn't build).

Verified end-to-end in a real window before the B6 commit: all four exports saved real files, Export All saved 223 entries, cancel did nothing, Clear All showed the confirmation with the right count. B1-B4 individually have no verification lines of their own — expected, since each is pure/unwired storage or data-shape work with the UI wiring landing later in B6.

---

## Library tab — fuzzy/typo search fallback (commit `a8dd9b32`, 2026-12-08)

*(No piece number found in the commit message or CLAUDE2.md for this item — not assigned one here either.)*

Ported the source's `sortedLibrary` fallback: exact substring search first, a word-level fuzzy fallback only when exact search finds zero rows — matching the source's own dated comment flagging the same gap ("booty wurk" never matches "Booty Work" via plain substring search). Reuses the already-promoted `fuzzyEq` rather than new typo-tolerance math; extends the source's literal 2-field rule to also check `title`. A 150ms debounce added so the fuzzy fallback's real measured cost (~165-310ms against the real ~38,486-track library, only on keystrokes where exact search finds nothing) is paid once per typing pause, not once per keystroke. Deliberately shipped without a per-track word-split cache that would cut this further — Ranjish's call, reasoning that a stale-cache bug on an already-rare path would cost more than the time saved.

Confirmed in a real window: an exact match ("OMI") still filters instantly; a deliberate typo ("cheerleadar") finds the real track via the fallback.

---

## Playlist Cheat session variety — 2a and 2b (commits `a3ce4ef3`, `4d085cae`, 2026-12-08)

**2a (the missing shuffle):** ported `pickWithSessionVariety`'s shuffle half — the source's deterministic greedy pick algorithm gets real variety only from a shuffle before the sort, which Playlist Cheat never had wired in. New `shuffleArr.ts` (the same Fisher-Yates algorithm the server already has for Crate Cheat, duplicated per the established cross-boundary convention). Proven with a real statistical test (30 runs landing on more than one distinct pick, where it always picked the same one before) — no explicit real-window UI confirmation sentence beyond the test itself.

**2b (the no-repeat exclusion rule):** the exclusion half 2a deliberately left out. New `pickWithSessionVariety.ts`, split into a read function (filters already-shown candidates, falling back to the full shuffled pool rather than returning fewer when fresh options run out — matching the source's own comment, "rather than come up short") and a separate write function. One forced adaptation, not a choice: this port's library rows have no `location` field at all (a Phase 5 piece 2 design decision), so unlike the source's two-tier key, display name is the only key available here. Proven with a deterministic test (a pre-marked-shown candidate excluded 30/30 runs, failing before the fix) and confirmed in a real window against the real library: five builds, ten top picks, all different, no repeats. Also surfaced, not fixed: three real library rows for one test song have a blank artist field, correctly excluded by the existing artist-matching rule — a library metadata gap, not a defect.

---

## Still open — not part of this catch-up

- **Error Report popup** — one of the six Settings popups CLAUDE2.md's own table names; still unbuilt. **Placeholder only** — no commit implements it, and none should be implied here.
- **R13 (cached-fallback preference filters + banner, 5 commits, 2026-12-09)** — deliberately excluded from this report. It's already fully documented in CLAUDE2.md and its own commit messages, and spans both `apps/server` and `apps/desktop`; folding it into a desktop-piece-numbered report here would misrepresent what it actually is.
- **`apps/server`'s genre-tier investigation (`70e213d9`, 2026-12-08)** — excluded; server-side, not Phase 5 desktop scope.
