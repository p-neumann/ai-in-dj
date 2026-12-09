// Phase 5, step 1 guard. These are security settings (CLAUDE.md Section
// 7.5), not preferences someone can quietly turn off to fix a bug - if one
// of these flags is removed from main/index.ts or preload/index.ts, this
// test fails instead of the problem shipping silently.
//
// Deliberately a source check, not a running-app check - it runs in CI
// with no Electron binary and no display. The real, built-app proof is a
// separate step: grep the compiled output in out/ after `npm run build`.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const mainSource = readFileSync(join(__dirname, "..", "src", "main", "index.ts"), "utf8");
const preloadSource = readFileSync(join(__dirname, "..", "src", "preload", "index.ts"), "utf8");

test("the window is created with contextIsolation on", () => {
  assert.match(mainSource, /contextIsolation:\s*true/);
});

test("the window is created with nodeIntegration off", () => {
  assert.match(mainSource, /nodeIntegration:\s*false/);
});

test("the window is created sandboxed", () => {
  assert.match(mainSource, /sandbox:\s*true/);
});

test("the window refuses to open new windows of its own", () => {
  assert.match(mainSource, /setWindowOpenHandler/);
  assert.match(mainSource, /action:\s*"deny"/);
});

test("the preload bridge is the only thing exposed to the renderer", () => {
  assert.match(preloadSource, /contextBridge\.exposeInMainWorld/);
});

test("the preload refuses to expose anything if isolation is somehow off", () => {
  assert.match(preloadSource, /process\.contextIsolated/);
});

test("only one copy of the app may run at once (two copies would fight over the same database file)", () => {
  // Found for real: a second instance running by accident produced
  // "Unable to move the cache: Access is denied" GPU-cache errors, and
  // would mean two processes writing the same SQLite file at once.
  assert.match(mainSource, /requestSingleInstanceLock/);
  assert.match(mainSource, /second-instance/);
});

test("Phase 5 gate: no artifact-era shortcuts anywhere in the desktop source", () => {
  // CLAUDE.md's own Phase 5 gate: "no window.storage or api.anthropic.com
  // strings in the desktop bundle." Checked here against source as a fast
  // first check; the authoritative check is against the real built output
  // in out/, done separately after `npm run build`.
  for (const source of [mainSource, preloadSource]) {
    assert.doesNotMatch(source, /window\.storage/);
    assert.doesNotMatch(source, /api\.anthropic\.com/);
  }
});

// Error Report popup. Source-text checks, same reasoning as every check
// above in this file: these are Electron-wiring facts that can't be
// exercised headless (no real crash, no real crashed renderer), so the
// authoritative proof is the real-window check - these just make sure
// nobody can quietly remove the wiring without a test noticing.
const appSource = readFileSync(join(__dirname, "..", "src", "renderer", "src", "App.tsx"), "utf8");
const accountTabSource = readFileSync(join(__dirname, "..", "src", "renderer", "src", "account", "AccountTab.tsx"), "utf8");
const errorBufferSource = readFileSync(join(__dirname, "..", "src", "main", "diagnostics", "errorBuffer.ts"), "utf8");
const buildErrorReportSource = readFileSync(join(__dirname, "..", "src", "main", "diagnostics", "buildErrorReport.ts"), "utf8");
const errorReportPopupSource = readFileSync(join(__dirname, "..", "src", "renderer", "src", "settings", "ErrorReportPopup.tsx"), "utf8");

test("Standing Rule #2: the Error Report auto-trigger state lives in App.tsx, not AccountTab", () => {
  assert.match(appSource, /\[capturedError,\s*setCapturedError\]/);
  assert.match(appSource, /\[showErrorReportPopup,\s*setShowErrorReportPopup\]/);
  // AccountTab must NOT re-grow its own local copy of this state - it
  // only ever calls the callback App.tsx hands it down.
  assert.doesNotMatch(accountTabSource, /useState/);
  assert.match(accountTabSource, /onOpenErrorReport/);
});

test("main process registers real catch points with no equivalent in the source prototype", () => {
  const mainIndexSource = readFileSync(join(__dirname, "..", "src", "main", "index.ts"), "utf8");
  assert.match(mainIndexSource, /process\.on\(\s*"uncaughtException"/);
  assert.match(mainIndexSource, /process\.on\(\s*"unhandledRejection"/);
  assert.match(mainIndexSource, /render-process-gone/);
});

test("the renderer's window-level catch points are wired (ported from reference source lines 1398-1399)", () => {
  assert.match(appSource, /addEventListener\(\s*"error"/);
  assert.match(appSource, /addEventListener\(\s*"unhandledrejection"/);
});

// Strips // line comments and /* */ block comments before a security
// check runs - these files' own header comments legitimately DISCUSS
// Mike's error.stack usage in prose (explaining why this port doesn't
// do it), which would otherwise false-positive a naive text match.
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

test("no diagnostics source file ever reads/forwards a .stack property in real code", () => {
  // The single biggest field-level difference from Mike's version
  // (reference source line 1416: error.stack goes straight into the
  // report). Checked across every file that touches a diagnostic entry.
  for (const source of [errorBufferSource, buildErrorReportSource, errorReportPopupSource, appSource]) {
    assert.doesNotMatch(stripComments(source), /\.stack\b/);
  }
});

test("errorBuffer.ts never spreads a caught error object into an entry - only named fields", () => {
  // A regression guard for the whitelist itself: a caught error object
  // must never be able to pass its fields through unexamined.
  assert.doesNotMatch(errorBufferSource, /\.\.\.(err|error|e|input as)\b/i);
});

test("the real compiled renderer bundle has no diagnostics-specific leak (dev token/backend URL), same gate every backend-calling piece has needed", (t) => {
  const { readdirSync, existsSync } = require("node:fs");
  const assetsDir = join(__dirname, "..", "out", "renderer", "assets");
  if (!existsSync(assetsDir)) {
    // No build exists yet (`npm run build` hasn't run in this
    // environment) - the same honest gap every earlier piece's "real
    // compiled output" check has. Skip rather than fail for an absent
    // prerequisite, but don't silently pass either.
    t.skip("out/renderer/assets does not exist - run `npm run build` first");
    return;
  }
  const jsFiles = readdirSync(assetsDir).filter((f) => f.endsWith(".js"));
  assert.ok(jsFiles.length > 0, "expected at least one built renderer bundle");
  for (const file of jsFiles) {
    const bundle = readFileSync(join(assetsDir, file), "utf8");
    assert.doesNotMatch(bundle, /BACKEND_DEV_TOKEN/);
    assert.doesNotMatch(bundle, /localhost:8080/);
  }
});
