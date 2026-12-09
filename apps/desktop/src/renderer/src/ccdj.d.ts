// Declares the shape of window.ccdj for the renderer. Kept as its own
// small file, independent of the preload project's tsconfig, so the
// renderer doesn't need a cross-project type import to know this shape.

interface CcdjSampleTrack {
  id: number;
  displayName: string;
}

interface CcdjLibraryImportResult {
  cancelled: boolean;
  imported?: number;
  blankLinesSkipped?: number;
  rowsNeedingAttention?: number;
  totalRows?: number;
  sampleTracks?: CcdjSampleTrack[];
}

interface CcdjImportSummary {
  imported: number;
  blankLinesSkipped: number;
  rowsNeedingAttention: number;
  totalRows: number;
  sampleTracks: CcdjSampleTrack[];
}

interface CcdjLibraryStatus {
  count: number;
  sampleTracks: CcdjSampleTrack[];
}

interface CcdjHistoryRow {
  id: number;
  timestamp: number;
  entry: unknown;
  note: string | null;
  sessionTag: string | null;
}

interface CcdjHistoryDateCount {
  dateKey: string;
  count: number;
}

interface CcdjShowInFinderResult {
  ok: boolean;
  reason?: string;
}

interface CcdjBackendHealthResult {
  reachable: boolean;
  error?: string;
}

interface CcdjBackendSessionResult {
  ok: boolean;
  sessionId?: string;
  chainId?: string;
  stateVersion?: number;
  error?: string;
}

interface CcdjLibraryRow {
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
interface CcdjDuplicateScanRow {
  id: number;
  displayName: string;
  bpm: number;
  key: string;
  playcount: number | null;
  durationSec: number | null;
  location: string;
}

interface CcdjPermanentlyDeleteResult {
  deleted: number;
}

interface CcdjTrackCheatResult {
  ok: boolean;
  results?: Array<{ trackId: number; name: string; bpm: number; key: string; camp: string | null; lane: string | null }>;
  candidatePoolSize?: number;
  requested?: number;
  returned?: number;
  fallbackDepth?: number;
  // R13 (CLAUDE2.md, 2026-12-10, item 1): the server has computed this
  // since Phase 4 (trackCheat.js:501) - it just never reached the
  // renderer. True when this batch came from a live-call failure
  // falling back to an earlier successful fetch for this exact
  // seed/vibe/energy, re-validated against current library membership
  // and exclusions (and, since item 3, the current preference filters)
  // rather than shown as-is.
  cached?: boolean;
  simulated?: boolean;
  error?: string;
  // R13 item 1: lets the renderer tell CACHED_FALLBACK_EXHAUSTED (item
  // A+C - the live call failed AND the cache had nothing usable left
  // after filtering) apart from a plain error, same STALE_EVENT-style
  // plumbing already used for session events.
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

interface CcdjSessionEventResult {
  ok: boolean;
  accepted?: boolean;
  stateVersion?: number;
  duplicate?: boolean;
  error?: string;
  // docs/decisions/0020: a STALE_EVENT now tells the client exactly
  // where the server actually is, instead of just a bare code - lets
  // the UI say what's out of sync instead of just "Error: HTTP 409".
  errorCode?: string;
  serverLastClientSeq?: number;
  serverStateVersion?: number;
}

interface CcdjCrateResult {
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

interface CcdjPrefsEntry {
  type: "artist" | "track" | "genre" | "era" | "content";
  value: string;
  persistent: boolean;
}

interface CcdjPreferencesResult {
  ok: boolean;
  enrichmentStatus?: string;
  error?: string;
}

// Step 5, piece 8 (Export).
type CcdjExportFormat = "csv" | "m3u" | "json" | "txt";

interface CcdjExportTrackInput {
  name: string;
  artist: string;
  bpm: number | string;
  key: string;
  location?: string;
}

interface CcdjExportJsonTrackInput {
  name: string;
  artist: string;
  bpm: number | string;
  key: string;
  isSource?: boolean;
  isMatch?: boolean;
  noMatch?: boolean;
}

interface CcdjExportResult {
  cancelled: boolean;
  filePath?: string;
}

// B2 (CLAUDE2.md, 2026-12-09) - general, not export-specific.
interface CcdjSaveTextFileOptions {
  content: string;
  defaultFileName: string;
  defaultFolder?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
  title?: string;
}

interface CcdjSaveTextFileResult {
  cancelled: boolean;
  filePath?: string;
}

// Error Report popup. The input type itself IS the whitelist (CLAUDE.md
// 5.4/7.5) - no field exists here for a raw Error object or a stack
// trace, so nothing upstream of main/ipc.ts's own buildEntry() can send
// one even by mistake.
type CcdjDiagnosticSource = "renderer.windowError" | "renderer.unhandledRejection";

interface CcdjRecordRendererErrorInput {
  source: CcdjDiagnosticSource;
  message: string;
}

interface CcdjBuildReportInput {
  userDescription: string;
  capturedErrorMessage: string | null;
}

interface CcdjBuildReportResult {
  reportJson: string;
}

interface CcdjDiagnosticCapturedEvent {
  message: string;
  t: number;
}

interface Window {
  ccdj: {
    library: {
      importFromFile: () => Promise<CcdjLibraryImportResult>;
      importFromText: (text: string) => Promise<CcdjImportSummary>;
      getStatus: () => Promise<CcdjLibraryStatus>;
      getAllTracks: () => Promise<CcdjLibraryRow[]>;
      getTracksForDuplicateScan: () => Promise<CcdjDuplicateScanRow[]>;
      permanentlyDeleteTracks: (trackIds: number[]) => Promise<CcdjPermanentlyDeleteResult>;
      clear: () => Promise<CcdjPermanentlyDeleteResult>;
    };
    prefs: {
      get: (key: string) => Promise<string | null>;
      set: (key: string, value: string) => Promise<boolean>;
    };
    history: {
      append: (entry: unknown, sessionTag?: string | null) => Promise<number>;
      update: (id: number, patch: Record<string, unknown>) => Promise<boolean>;
      list: (limit: number) => Promise<CcdjHistoryRow[]>;
      listDateCounts: () => Promise<CcdjHistoryDateCount[]>;
      listByDate: (dateKey: string) => Promise<CcdjHistoryRow[]>;
      listAll: () => Promise<CcdjHistoryRow[]>;
      clearAll: () => Promise<number>;
    };
    showInFinder: (trackId: number) => Promise<CcdjShowInFinderResult>;
    setAlwaysOnTop: (flag: boolean) => Promise<boolean>;
    getAppVersion: () => Promise<string>;
    backend: {
      checkHealth: () => Promise<CcdjBackendHealthResult>;
      createSession: () => Promise<CcdjBackendSessionResult>;
      sendSessionEvent: (sessionId: string, event: Record<string, unknown>) => Promise<CcdjSessionEventResult>;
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
      }) => Promise<CcdjTrackCheatResult>;
      buildCrate: (params: {
        debugOverride?: { effort?: string };
        prompt: string;
        size: number;
        crateVibePrompt?: string;
        playCountMode: string;
        sessionId?: string;
      }) => Promise<CcdjCrateResult>;
      savePreferences: (params: {
        sessionId: string;
        styleProfile: string;
        doPlay: CcdjPrefsEntry[];
        doNotPlay: CcdjPrefsEntry[];
      }) => Promise<CcdjPreferencesResult>;
    };
    export: {
      exportCrateTracks: (params: {
        format: CcdjExportFormat;
        trackIds: number[];
        prompt: string;
        reasons?: Record<number, string>;
      }) => Promise<CcdjExportResult>;
      exportPlaylistTracks: (params: {
        format: CcdjExportFormat;
        tracks: CcdjExportTrackInput[];
        allTracksForJson: CcdjExportJsonTrackInput[];
        extraJson: Record<string, unknown>;
      }) => Promise<CcdjExportResult>;
    };
    // B2 - general, not export-specific. B6 and anything later call
    // this directly.
    saveTextToFile: (options: CcdjSaveTextFileOptions) => Promise<CcdjSaveTextFileResult>;
    // Error Report popup.
    diagnostics: {
      recordRendererError: (input: CcdjRecordRendererErrorInput) => Promise<boolean>;
      buildReport: (input: CcdjBuildReportInput) => Promise<CcdjBuildReportResult>;
      onCaptured: (callback: (event: CcdjDiagnosticCapturedEvent) => void) => () => void;
    };
  };
}
