// Error Report popup (CLAUDE2.md "Still open" item). The in-memory,
// per-session diagnostic buffer every real catch point feeds, and the
// one place the whitelist is actually enforced.
//
// Mike's own version (reference source, lines 1358-1423) wraps
// console.error/warn and forwards raw error.stack straight into the
// downloadable report. That's a blacklist in disguise: he excludes three
// CATEGORIES (library, keys, personal files) but never restricts the
// FIELDS - a stack trace or a stringified console.error argument can
// carry a local file path by accident (confirmed real in this port:
// openDatabase.ts's BackupFailedError/MigrationFailedError already wrap
// raw fs error messages, which can read e.g. "ENOENT: ... open
// 'C:\Users\<name>\AppData\Roaming\ccdj-desktop\ccdj.sqlite'").
//
// This buffer is a real whitelist instead: every entry is built by
// PICKING named fields (never spreading a caught Error object), and the
// one free-text field (`message`) is additionally capped and scrubbed
// for path-shaped substrings as a second layer - CLAUDE.md 5.4/7.5, no
// file path ever leaves the machine.
//
// In-memory only, same as his consoleBufferRef - this is "what happened
// this run," not a persisted log. Cap is 50, matching his own cap.

const MAX_ENTRIES = 50;
const MAX_MESSAGE_LENGTH = 200;

export type DiagnosticSource =
  | "renderer.windowError"
  | "renderer.unhandledRejection"
  | "main.uncaughtException"
  | "main.unhandledRejection"
  | "main.renderProcessGone"
  | "database"
  | "backend.call";

export interface DiagnosticEntry {
  t: number;
  source: DiagnosticSource;
  message: string;
  // Only set for source:"backend.call" - a label THIS CODE chooses
  // (never a raw URL), e.g. "recommendTrackCheat".
  route?: string;
  // Only set for source:"backend.call" - the server's own short error
  // code (e.g. "LIBRARY_OUT_OF_SYNC"), already a safe enum-shaped string.
  errorCode?: string;
}

export interface RawDiagnosticInput {
  source: DiagnosticSource;
  message: string;
  route?: string;
  errorCode?: string;
  t?: number; // overridable only for tests; omit in real code (no Date.now() at import time concerns here, this is runtime)
}

// Strips the one real leak pattern a free-text message field can carry:
// an absolute path, which on Windows embeds the OS username
// (C:\Users\<name>\...) and on macOS/Linux the home directory
// (/Users/<name>/..., /home/<name>/..., /Volumes/<name>/...). This is a
// defensive second layer on top of the field whitelist above, not a
// replacement for it - a known-safe fixed string never needs this, but a
// message field sourced from a real Error (window.onerror,
// uncaughtException) might.
const WINDOWS_PATH = /[A-Za-z]:\\(?:[^\s"'<>]+\\)*[^\s"'<>]*/g;
const UNIX_HOME_PATH = /\/(?:Users|home|Volumes)\/[^\s"'<>]*/g;

export function scrubPaths(message: string): string {
  return message.replace(WINDOWS_PATH, "[path removed]").replace(UNIX_HOME_PATH, "[path removed]");
}

// The one place a raw caught-error-shaped object gets narrowed down to
// the whitelisted field set. Deliberately takes named parameters, not an
// Error/object, so there's nothing to accidentally spread.
export function buildEntry(input: RawDiagnosticInput): DiagnosticEntry {
  const capped = input.message.slice(0, MAX_MESSAGE_LENGTH);
  const entry: DiagnosticEntry = {
    t: input.t ?? Date.now(),
    source: input.source,
    message: scrubPaths(capped)
  };
  if (input.route !== undefined) entry.route = input.route;
  if (input.errorCode !== undefined) entry.errorCode = input.errorCode;
  return entry;
}

export interface ErrorBuffer {
  push: (input: RawDiagnosticInput) => DiagnosticEntry;
  list: () => DiagnosticEntry[];
  clear: () => void;
}

// Factory, not a module-level singleton - keeps this testable (a fresh
// buffer per test) while main/index.ts still only ever creates one real
// instance for the app's lifetime, same reasoning as ipc.ts's own
// cachedLibraryRevision comment about module-level app-lifetime state.
export function createErrorBuffer(maxEntries: number = MAX_ENTRIES): ErrorBuffer {
  let entries: DiagnosticEntry[] = [];

  return {
    push(input: RawDiagnosticInput): DiagnosticEntry {
      const entry = buildEntry(input);
      entries.push(entry);
      if (entries.length > maxEntries) entries = entries.slice(entries.length - maxEntries);
      return entry;
    },
    list(): DiagnosticEntry[] {
      return entries.slice();
    },
    clear(): void {
      entries = [];
    }
  };
}
