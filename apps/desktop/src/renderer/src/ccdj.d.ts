// Declares the shape of window.ccdj for the renderer. Kept as its own
// small file, independent of the preload project's tsconfig, so the
// renderer doesn't need a cross-project type import to know this shape.

interface CcdjSampleTrack {
  id: string;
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
  id: string;
  displayName: string;
  artist: string;
  title: string;
  bpm: number | null;
  key: string;
  genre: string;
  year: number | null;
  playcount: number | null;
}

// Step 5, piece 9 (Duplicate Finder).
interface CcdjDuplicateScanRow {
  id: string;
  displayName: string;
  bpm: number | null;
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
  results?: Array<{ trackId: string; name: string; bpm: number | null; key: string; camp: string | null; lane: string | null }>;
  candidatePoolSize?: number;
  requested?: number;
  returned?: number;
  fallbackDepth?: number;
  simulated?: boolean;
  error?: string;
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
  results?: Array<{ trackId: string; name: string; bpm: number | null; key: string }>;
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

interface Window {
  ccdj: {
    library: {
      importFromFile: () => Promise<CcdjLibraryImportResult>;
      importFromText: (text: string) => Promise<CcdjImportSummary>;
      getStatus: () => Promise<CcdjLibraryStatus>;
      getAllTracks: () => Promise<CcdjLibraryRow[]>;
      getTracksForDuplicateScan: () => Promise<CcdjDuplicateScanRow[]>;
      permanentlyDeleteTracks: (trackIds: string[]) => Promise<CcdjPermanentlyDeleteResult>;
      clear: () => Promise<CcdjPermanentlyDeleteResult>;
    };
    prefs: {
      get: (key: string) => Promise<string | null>;
      set: (key: string, value: string) => Promise<boolean>;
    };
    history: {
      append: (entry: unknown) => Promise<number>;
      update: (id: number, patch: Record<string, unknown>) => Promise<boolean>;
      list: (limit: number) => Promise<CcdjHistoryRow[]>;
    };
    showInFinder: (trackId: string) => Promise<CcdjShowInFinderResult>;
    setAlwaysOnTop: (flag: boolean) => Promise<boolean>;
    getAppVersion: () => Promise<string>;
    backend: {
      checkHealth: () => Promise<CcdjBackendHealthResult>;
      createSession: () => Promise<CcdjBackendSessionResult>;
      sendSessionEvent: (sessionId: string, event: Record<string, unknown>) => Promise<CcdjSessionEventResult>;
      recommendTrackCheat: (params: {
        seedTrackId: string;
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
        trackIds: string[];
        prompt: string;
        reasons?: Record<string, string>;
      }) => Promise<CcdjExportResult>;
      exportPlaylistTracks: (params: {
        format: CcdjExportFormat;
        tracks: CcdjExportTrackInput[];
        allTracksForJson: CcdjExportJsonTrackInput[];
        extraJson: Record<string, unknown>;
      }) => Promise<CcdjExportResult>;
    };
  };
}
