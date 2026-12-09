// B2 (CLAUDE2.md, 2026-12-09): general save-text-to-file capability -
// NOT History-specific. B6 needs it four ways (Export JSON/CSV/All
// History per date, Export All History, eventually Clear-and-export),
// other features will want it later. Real electron dialog/app aren't
// available outside a running Electron process, so showSaveDialog/
// writeFile/getDocumentsPath are injectable - default to the real
// Electron APIs in production (saveTextToFile.ts's own defaults),
// swapped for fakes here to exercise cancel/success/error for real,
// without a real window.

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { saveTextToFile } = require("../src/main/files/saveTextToFile.ts");

function fakeDeps(overrides = {}) {
  const calls = { writeFile: [] };
  return {
    deps: {
      showSaveDialog: overrides.showSaveDialog ?? (async () => ({ canceled: false, filePath: "/fake/path/out.json" })),
      writeFile: overrides.writeFile ?? ((path, content) => { calls.writeFile.push({ path, content }); }),
      getDocumentsPath: overrides.getDocumentsPath ?? (() => "/fake/documents")
    },
    calls
  };
}

test("saveTextToFile: the happy path - real dialog result, real write, real filePath returned", async () => {
  const { deps, calls } = fakeDeps({
    showSaveDialog: async () => ({ canceled: false, filePath: "/fake/documents/ccdj_history_2026-12-09.json" })
  });
  const result = await saveTextToFile(null, { content: '{"a":1}', defaultFileName: "ccdj_history_2026-12-09.json" }, deps);
  assert.deepEqual(result, { cancelled: false, filePath: "/fake/documents/ccdj_history_2026-12-09.json" });
  assert.equal(calls.writeFile.length, 1);
  assert.equal(calls.writeFile[0].path, "/fake/documents/ccdj_history_2026-12-09.json");
  assert.equal(calls.writeFile[0].content, '{"a":1}');
});

test("saveTextToFile: user cancels - no write is ever attempted, no error, cancelled:true", async () => {
  const { deps, calls } = fakeDeps({ showSaveDialog: async () => ({ canceled: true }) });
  const result = await saveTextToFile(null, { content: "x", defaultFileName: "f.txt" }, deps);
  assert.deepEqual(result, { cancelled: true });
  assert.equal(calls.writeFile.length, 0, "cancel must never reach the write step");
});

test("saveTextToFile: a dialog result with canceled:false but no filePath is treated as cancelled too (same defensive check as the existing export dialog)", async () => {
  const { deps, calls } = fakeDeps({ showSaveDialog: async () => ({ canceled: false, filePath: undefined }) });
  const result = await saveTextToFile(null, { content: "x", defaultFileName: "f.txt" }, deps);
  assert.deepEqual(result, { cancelled: true });
  assert.equal(calls.writeFile.length, 0);
});

test("saveTextToFile: a real write failure (permission/disk full/path too long) is NOT swallowed - it propagates so the caller can show it, silent failure is not acceptable", async () => {
  const { deps } = fakeDeps({
    writeFile: () => { const err = new Error("EACCES: permission denied, open '/fake/path/out.json'"); err.code = "EACCES"; throw err; }
  });
  await assert.rejects(
    () => saveTextToFile(null, { content: "x", defaultFileName: "f.txt" }, deps),
    /EACCES/
  );
});

test("saveTextToFile: default filename/folder - defaultFolder falls back to getDocumentsPath() when the caller doesn't specify one", async () => {
  let seenDialogOptions = null;
  const { deps } = fakeDeps({
    showSaveDialog: async (opts) => { seenDialogOptions = opts; return { canceled: true }; },
    getDocumentsPath: () => "/fake/documents"
  });
  await saveTextToFile(null, { content: "x", defaultFileName: "ccdj_history_2026-12-09.json" }, deps);
  assert.equal(seenDialogOptions.defaultPath, require("node:path").join("/fake/documents", "ccdj_history_2026-12-09.json"));
});

test("saveTextToFile: an explicit defaultFolder overrides getDocumentsPath()", async () => {
  let seenDialogOptions = null;
  const { deps } = fakeDeps({ showSaveDialog: async (opts) => { seenDialogOptions = opts; return { canceled: true }; } });
  await saveTextToFile(null, { content: "x", defaultFileName: "f.csv", defaultFolder: "/some/other/folder" }, deps);
  assert.equal(seenDialogOptions.defaultPath, require("node:path").join("/some/other/folder", "f.csv"));
});

test("saveTextToFile: caller-provided filters are passed straight through to the real dialog (JSON vs CSV vs anything else)", async () => {
  let seenDialogOptions = null;
  const { deps } = fakeDeps({ showSaveDialog: async (opts) => { seenDialogOptions = opts; return { canceled: true }; } });
  await saveTextToFile(null, { content: "x", defaultFileName: "f.json", filters: [{ name: "JSON", extensions: ["json"] }] }, deps);
  assert.deepEqual(seenDialogOptions.filters, [{ name: "JSON", extensions: ["json"] }]);
});
