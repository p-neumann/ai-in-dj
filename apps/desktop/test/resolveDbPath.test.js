// Dev-only database path override (Ranjish, 2026-12-09: verify the
// empty-library card without touching his real library). CCDJ_DB_PATH,
// gated to !isPackaged - a packaged build must ignore it entirely, which
// is the whole point of the gating, so that gets its own explicit test,
// not just asserted in passing.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { resolveDbPath } = require("../src/main/db/resolveDbPath.ts");

const userDataDir = join("C:", "Users", "kumar", "AppData", "Roaming", "ccdj-desktop");
const defaultPath = join(userDataDir, "ccdj.sqlite");
const devOverridePath = join("C:", "Users", "kumar", "ccdj-test-copy.sqlite");

test("dev build (isPackaged: false) + CCDJ_DB_PATH set: uses the override path, not the live one", () => {
  const path = resolveDbPath(false, { CCDJ_DB_PATH: devOverridePath }, userDataDir);
  assert.equal(path, devOverridePath);
});

test("dev build + no CCDJ_DB_PATH set: falls back to the normal live path", () => {
  const path = resolveDbPath(false, {}, userDataDir);
  assert.equal(path, defaultPath);
});

test("PACKAGED build (isPackaged: true) + CCDJ_DB_PATH set: ignores it entirely - the whole point of the gating", () => {
  const path = resolveDbPath(true, { CCDJ_DB_PATH: devOverridePath }, userDataDir);
  assert.equal(path, defaultPath);
  assert.notEqual(path, devOverridePath);
});

test("packaged build + no CCDJ_DB_PATH set: same default path as the dev-build no-override case", () => {
  const path = resolveDbPath(true, {}, userDataDir);
  assert.equal(path, defaultPath);
});

test("dev build + an empty-string CCDJ_DB_PATH (e.g. a stray export with no value): treated as unset, not as a literal empty path", () => {
  const path = resolveDbPath(false, { CCDJ_DB_PATH: "" }, userDataDir);
  assert.equal(path, defaultPath);
});

test("confirms the REAL main/index.ts wires resolveDbPath with app.isPackaged, not a hardcoded value", () => {
  const indexSource = readFileSync(join(__dirname, "..", "src", "main", "index.ts"), "utf8");
  assert.match(indexSource, /resolveDbPath\(app\.isPackaged,\s*process\.env,\s*app\.getPath\("userData"\)\)/);
});
