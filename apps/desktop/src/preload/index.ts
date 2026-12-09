// CCDJ desktop - preload.
//
// The only channel the renderer has into the main process (CLAUDE.md
// Section 7.5): expose ONLY named, validated functions - never generic
// file access, never raw paths from the renderer.

import { contextBridge, ipcRenderer } from "electron";

export interface SampleTrack {
  id: number;
  displayName: string;
}

export interface LibraryImportResult {
  cancelled: boolean;
  imported?: number;
  blankLinesSkipped?: number;
  rowsNeedingAttention?: number;
  totalRows?: number;
  sampleTracks?: SampleTrack[];
}

// Step 5, piece 16 - the drag-and-drop import path. Never "cancelled"
// the way the dialog path can be: by the time this is called, the
// renderer already has the dropped file's text in hand.
export interface ImportSummary {
  imported: number;
  blankLinesSkipped: number;
  rowsNeedingAttention: number;
  totalRows: number;
  sampleTracks: SampleTrack[];
}

export interface LibraryStatus {
  count: number;
  sampleTracks: SampleTrack[];
}

export interface HistoryRow {
  id: number;
  timestamp: number;
  entry: unknown;
  note: string | null;
  sessionTag: string | null;
}

export interface HistoryDateCount {
  dateKey: string;
  count: number;
}

export interface ShowInFinderResult {
  ok: boolean;
  reason?: string;
}

export interface BackendHealthResult {
  reachable: boolean;
  error?: string;
}

export interface BackendSessionResult {
  ok: boolean;
  sessionId?: string;
  chainId?: string;
  stateVersion?: number;
  error?: string;
}

export interface LibraryRow {
  id: number;
  displayName: string;
  artist: string;
  title: string;
  bpm: number;
  key: string;
  genre: string;
  year: number;
  playcount: number | null;
}

// Step 5, piece 9 (Duplicate Finder).
export interface DuplicateScanRow {
  id: number;
  displayName: string;
  bpm: number;
  key: string;
  playcount: number | null;
  durationSec: number | null;
  location: string;
}

export interface PermanentlyDeleteResult {
  deleted: number;
}

export interface TrackCheatResult {
  ok: boolean;
  results?: Array<{ trackId: number; name: string; bpm: number; key: string; camp: string | null; lane: string | null }>;
  candidatePoolSize?: number;
  requested?: number;
  returned?: number;
  fallbackDepth?: number;
  // R13 (CLAUDE2.md, 2026-12-10, item 1): the server has computed this
  // since Phase 4 - it just never reached the desktop until now.
  cached?: boolean;
  simulated?: boolean;
  error?: string;
  // R13 item 1: already real at the main-process level (BackendTrackCheatResult,
  // same STALE_EVENT-style plumbing) - exposed here too, since item 2's
  // banner needs to tell CACHED_FALLBACK_EXHAUSTED apart from a plain error.
  errorCode?: string;
  chain?: { chainId: string; depth: number } | null;
  trigger?: string | null;
  mode?: string;
  stateVersion?: number | null;
  superseded?: boolean;
  // docs/decisions/0017 - the effort testing control's own diagnostics.
  effortUsed?: string | null;
  retried?: boolean;
  retryReason?: string | null;
}

// Step 5, piece 4: one session event per DJ action (seedDropped, vote,
// ...). The renderer owns clientSeq/stateVersion itself (plain numbers,
// not secrets) and sends them here; the server derives all chain/bridge/
// drift/exclusion state from the sequence of events, not from this result.
export interface SessionEventResult {
  ok: boolean;
  accepted?: boolean;
  stateVersion?: number;
  duplicate?: boolean;
  error?: string;
  // docs/decisions/0020
  errorCode?: string;
  serverLastClientSeq?: number;
  serverStateVersion?: number;
}

// Step 5, piece 5 (Crate Cheat).
export interface CrateResult {
  ok: boolean;
  results?: Array<{ trackId: number; name: string; bpm: number; key: string }>;
  requested?: number;
  returned?: number;
  candidatePoolSize?: number;
  shortfallReason?: string | null;
  knowledgeCallMade?: string | null;
  simulated?: boolean;
  error?: string;
  // docs/decisions/0017 - the effort testing control's own diagnostics.
  effortUsed?: string | null;
  retried?: boolean;
  retryReason?: string | null;
}

export interface PreferencesResult {
  ok: boolean;
  enrichmentStatus?: string;
  error?: string;
}

// Step 5, piece 8 (Export).
export type ExportFormat = "csv" | "m3u" | "json" | "txt";

export interface ExportTrackInput {
  name: string;
  artist: string;
  bpm: number | string;
  key: string;
  location?: string;
}

export interface ExportJsonTrackInput {
  name: string;
  artist: string;
  bpm: number | string;
  key: string;
  isSource?: boolean;
  isMatch?: boolean;
  noMatch?: boolean;
}

export interface ExportResult {
  cancelled: boolean;
  filePath?: string;
}

// B2 (CLAUDE2.md, 2026-12-09): general save-text-to-file capability -
// deliberately separate from ExportResult/export above, which is
// track-export-specific. The renderer never dictates where the file
// actually lands - only content and a suggested default name/folder;
// the user picks the real destination in the native save dialog.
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

// Error Report popup. recordRendererError's input type IS the
// whitelist - there is no field on this type for a raw Error object or
// a stack trace, so a caller can't accidentally send one even by
// mistake (CLAUDE.md 5.4/7.5).
export type DiagnosticSource = "renderer.windowError" | "renderer.unhandledRejection";

export interface RecordRendererErrorInput {
  source: DiagnosticSource;
  message: string;
}

export interface BuildReportInput {
  userDescription: string;
  capturedErrorMessage: string | null;
}

export interface BuildReportResult {
  reportJson: string;
}

export interface DiagnosticCapturedEvent {
  message: string;
  t: number;
}

const api = {
  library: {
    importFromFile: (): Promise<LibraryImportResult> => ipcRenderer.invoke("library:importFromFile"),
    // Real drag-and-drop (piece 16): the renderer reads the dropped
    // file's own text (File.text()) and sends that - never a path.
    importFromText: (text: string): Promise<ImportSummary> => ipcRenderer.invoke("library:importFromText", text),
    getStatus: (): Promise<LibraryStatus> => ipcRenderer.invoke("library:getStatus"),
    getAllTracks: (): Promise<LibraryRow[]> => ipcRenderer.invoke("library:getAllTracks"),
    // Step 5, piece 9 (Duplicate Finder).
    getTracksForDuplicateScan: (): Promise<DuplicateScanRow[]> => ipcRenderer.invoke("library:getTracksForDuplicateScan"),
    // The deliberate "Apply Permanently" action only - never called by
    // the default, session-only "Send to Recycle Bin" path.
    permanentlyDeleteTracks: (trackIds: number[]): Promise<PermanentlyDeleteResult> =>
      ipcRenderer.invoke("library:permanentlyDeleteTracks", trackIds),
    // Piece 16 - source's Clear Library, ported literally (no
    // confirmation prompt here; App.tsx's onClearLibrary callback is
    // what also clears the crate, matching his setLibrary([])+setPlaylist([])).
    clear: (): Promise<PermanentlyDeleteResult> => ipcRenderer.invoke("library:clear")
  },
  prefs: {
    get: (key: string): Promise<string | null> => ipcRenderer.invoke("prefs:get", key),
    set: (key: string, value: string): Promise<boolean> => ipcRenderer.invoke("prefs:set", key, value)
  },
  history: {
    // Piece 20 - returns the new row's real id now, not just `true`.
    append: (entry: unknown, sessionTag: string | null = null): Promise<number> => ipcRenderer.invoke("history:append", entry, sessionTag),
    update: (id: number, patch: Record<string, unknown>): Promise<boolean> => ipcRenderer.invoke("history:update", id, patch),
    list: (limit: number): Promise<HistoryRow[]> => ipcRenderer.invoke("history:list", limit),
    // History panel, Piece B (CLAUDE2.md, 2026-12-09) - replaces the
    // load-everything-up-to-200 panel. Neither of these has a cap.
    listDateCounts: (): Promise<HistoryDateCount[]> => ipcRenderer.invoke("history:listDateCounts"),
    listByDate: (dateKey: string): Promise<HistoryRow[]> => ipcRenderer.invoke("history:listByDate", dateKey),
    // B6 (CLAUDE2.md, 2026-12-09) - listAll has no limit parameter at all.
    listAll: (): Promise<HistoryRow[]> => ipcRenderer.invoke("history:listAll"),
    clearAll: (): Promise<number> => ipcRenderer.invoke("history:clearAll")
  },
  // R18 - keeps the prototype's own function names.
  showInFinder: (trackId: number): Promise<ShowInFinderResult> =>
    ipcRenderer.invoke("files:showInFinder", trackId),
  setAlwaysOnTop: (flag: boolean): Promise<boolean> => ipcRenderer.invoke("window:setAlwaysOnTop", flag),
  getAppVersion: (): Promise<string> => ipcRenderer.invoke("app:getVersion"),
  // Step 5, piece 1 - the pipe to the real backend. The renderer never
  // calls the backend itself; it only ever asks main to do it.
  backend: {
    checkHealth: (): Promise<BackendHealthResult> => ipcRenderer.invoke("backend:checkHealth"),
    createSession: (): Promise<BackendSessionResult> => ipcRenderer.invoke("backend:createSession"),
    sendSessionEvent: (sessionId: string, event: Record<string, unknown>): Promise<SessionEventResult> =>
      ipcRenderer.invoke("backend:sendSessionEvent", sessionId, event),
    recommendTrackCheat: (params: {
      seedTrackId: number;
      vibe: number;
      energy: number;
      playCountMode: string;
      vibePromptText?: string;
      sessionId?: string;
      clientSeq?: number;
      expectedStateVersion?: number;
      debugOverride?: { effort?: string };
    }): Promise<TrackCheatResult> => ipcRenderer.invoke("backend:recommendTrackCheat", params),
    buildCrate: (params: {
      prompt: string;
      size: number;
      crateVibePrompt?: string;
      playCountMode: string;
      debugOverride?: { effort?: string };
      sessionId?: string;
    }): Promise<CrateResult> => ipcRenderer.invoke("backend:buildCrate", params),
    savePreferences: (params: {
      sessionId: string;
      styleProfile: string;
      doPlay: Array<{ type: string; value: string; persistent: boolean }>;
      doNotPlay: Array<{ type: string; value: string; persistent: boolean }>;
    }): Promise<PreferencesResult> => ipcRenderer.invoke("backend:savePreferences", params)
  },
  // Step 5, piece 8 (Export). Two shapes, not one, because the two
  // screens resolve their track data differently (see ipc.ts's
  // registerExportIpc) - Crate Cheat sends only trackIds and lets main
  // resolve real location data; Playlist Cheat sends already-built
  // track objects straight through, with no location ever (a real
  // asymmetry in the source, not something invented here).
  export: {
    exportCrateTracks: (params: { format: ExportFormat; trackIds: number[]; prompt: string; reasons?: Record<number, string> }): Promise<ExportResult> =>
      ipcRenderer.invoke("files:exportCrateTracks", params),
    exportPlaylistTracks: (params: {
      format: ExportFormat;
      tracks: ExportTrackInput[];
      allTracksForJson: ExportJsonTrackInput[];
      extraJson: Record<string, unknown>;
    }): Promise<ExportResult> => ipcRenderer.invoke("files:exportPlaylistTracks", params)
  },
  // B2 - general, not export-specific. B6 and anything later call this
  // directly rather than growing their own Blob-and-anchor equivalent.
  saveTextToFile: (options: SaveTextFileOptions): Promise<SaveTextFileResult> =>
    ipcRenderer.invoke("files:saveTextToFile", options),
  // Error Report popup. recordRendererError is fire-and-forget from the
  // renderer's own perspective (App.tsx never awaits it before opening
  // its own modal - the whole point of the dedup-burst fix is that the
  // renderer's local gate reacts immediately, not after a round trip).
  // onCaptured subscribes to main's own uncaught-exception/rejection
  // push (main/index.ts's notifyRenderer) and returns an unsubscribe
  // function, same shape every other one-shot DOM-style subscription
  // uses - never leaves a dangling ipcRenderer.on listener behind.
  diagnostics: {
    recordRendererError: (input: RecordRendererErrorInput): Promise<boolean> =>
      ipcRenderer.invoke("diagnostics:recordRendererError", input),
    buildReport: (input: BuildReportInput): Promise<BuildReportResult> =>
      ipcRenderer.invoke("diagnostics:buildReport", input),
    onCaptured: (callback: (event: DiagnosticCapturedEvent) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: DiagnosticCapturedEvent): void => callback(payload);
      ipcRenderer.on("ccdj:diagnosticCaptured", listener);
      return () => ipcRenderer.removeListener("ccdj:diagnosticCaptured", listener);
    }
  }
};

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld("ccdj", api);
  } catch (error) {
    console.error("Failed to expose the ccdj bridge:", error);
  }
} else {
  // Should be unreachable - main/index.ts always forces contextIsolation on.
  throw new Error("contextIsolation is off - refusing to expose the bridge.");
}

export type CcdjApi = typeof api;
