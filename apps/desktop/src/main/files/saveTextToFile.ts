// B2 (CLAUDE2.md, 2026-12-09): general save-text-to-file capability -
// deliberately NOT History-specific, so B6 (which needs this four
// different ways) and anything later can call it directly, the same
// way ipc.ts's existing showExportSaveDialog is already shared between
// Crate Cheat and Playlist Cheat.
//
// Mike's own exportHistoryJSON/exportHistoryCSV (reference source,
// 1850-1884) are a browser <a download> trick, not a real save dialog -
// there's no cancel signal, no write-failure signal, and no filename-
// collision handling anywhere in that code, because the browser
// download model never surfaces any of those to JS at all. This is a
// real native dialog + real fs write instead (same replacement
// CLAUDE.md 5.4 already calls for, same mechanism the existing
// Crate/Playlist export already proved), so those three cases are
// designed for real here, not inherited silently:
//   - cancel: dialog returns canceled/no filePath -> {cancelled:true},
//     no write attempted, no error.
//   - write failure (permission/disk full/path too long): NOT caught
//     here - propagates as a real error so the caller must surface it,
//     same proven pattern as the existing showExportSaveDialog (whose
//     own writeFileSync is likewise uncaught; CrateCheatScreen.tsx's
//     real try/catch/setExportMessage is what makes that honest today).
//   - filename collision: handled by the OS's own native save dialog
//     (both Windows and macOS prompt "replace existing file?" before
//     ever returning to this code) - nothing to build.
//
// `electron` cannot be imported at module load time outside a real
// Electron process (confirmed directly - a static top-level import
// throws here; this is exactly why nothing in ipc.ts has ever been
// unit-tested before this file). showSaveDialog/getDocumentsPath are
// lazy-loaded from the real `electron` module ONLY when the caller
// doesn't inject a replacement - production never injects anything, so
// it lazy-loads the real thing at call time (by then a real Electron
// main process); every test injects all three deps, so `electron` is
// never touched during tests at all.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserWindow, SaveDialogOptions, SaveDialogReturnValue } from "electron";

export interface SaveTextFileOptions {
  content: string;
  defaultFileName: string;
  defaultFolder?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
  title?: string;
}

export interface SaveTextFileResult {
  cancelled: boolean;
  filePath?: string;
}

type ShowSaveDialogFn = (
  windowOrOptions: BrowserWindow | SaveDialogOptions,
  maybeOptions?: SaveDialogOptions
) => Promise<SaveDialogReturnValue>;

export interface SaveTextFileDeps {
  showSaveDialog?: ShowSaveDialogFn;
  writeFile?: (path: string, content: string, encoding: string) => void;
  getDocumentsPath?: () => string;
}

export async function saveTextToFile(
  window: BrowserWindow | null,
  options: SaveTextFileOptions,
  deps: SaveTextFileDeps = {}
): Promise<SaveTextFileResult> {
  let showSaveDialog = deps.showSaveDialog;
  let getDocumentsPath = deps.getDocumentsPath;

  if (!showSaveDialog || !getDocumentsPath) {
    const electron = await import("electron");
    if (!showSaveDialog) showSaveDialog = electron.dialog.showSaveDialog;
    if (!getDocumentsPath) getDocumentsPath = () => electron.app.getPath("documents");
  }
  const writeFile = deps.writeFile ?? ((p, c, enc) => writeFileSync(p, c, enc as BufferEncoding));

  const defaultPath = join(options.defaultFolder ?? getDocumentsPath(), options.defaultFileName);
  const dialogOptions: SaveDialogOptions = {
    title: options.title ?? "Save",
    defaultPath,
    filters: options.filters ?? [{ name: "Text", extensions: ["txt"] }]
  };

  const picked = window ? await showSaveDialog(window, dialogOptions) : await showSaveDialog(dialogOptions);
  if (picked.canceled || !picked.filePath) return { cancelled: true };

  writeFile(picked.filePath, options.content, "utf8");
  return { cancelled: false, filePath: picked.filePath };
}
