// Error Report popup. Assembles the final downloadable/copyable report
// from the whitelisted buffer (errorBuffer.ts) - the only place a report
// object is built, so Download and Copy (ErrorReportPopup.tsx) always
// produce byte-identical content.
//
// Deliberately NOT a port of Mike's buildErrorReport (reference source
// lines 1411-1423) field-for-field - his includes error.stack and a raw
// console-call dump; this includes neither (see errorBuffer.ts's header
// comment for why). What IS kept, because it's genuinely safe and
// genuinely useful: appVersion, timestamp, platform (process.platform -
// "win32"/"darwin", never a username or path), the user's own typed
// description (capped), and the whitelisted diagnostic entries.
//
// recentActivity (his recentSessionActivity equivalent) is deliberately
// NARROWER than his: trigger + resultStatus + timestamp only - no seed
// name, no vibe offset. Track/seed names aren't a security leak the way
// a file path is, but they're the DJ's own listening data, not needed to
// diagnose "did calls succeed," and CLAUDE.md 5.4's privacy posture reads
// as "don't include what isn't needed," not just "don't include what's
// dangerous."

import type { DiagnosticEntry } from "./errorBuffer.ts";

const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_RECENT_ACTIVITY = 10;

export interface RecentActivityEntry {
  t: number;
  trigger: string | null;
  resultStatus: string | null;
}

export interface ErrorReport {
  appVersion: string;
  platform: string;
  timestamp: string;
  userDescription: string;
  capturedError: { message: string } | null;
  recentDiagnostics: DiagnosticEntry[];
  recentActivity: RecentActivityEntry[];
}

export interface BuildErrorReportInput {
  appVersion: string;
  platform: string;
  userDescription: string;
  capturedErrorMessage: string | null;
  diagnostics: DiagnosticEntry[];
  recentActivity: RecentActivityEntry[];
  // Overridable only for tests - real callers never pass this (there is
  // no Date.now() restriction here the way Workflow scripts have; this
  // param exists purely so a test can assert an exact timestamp).
  now?: () => Date;
}

export function buildErrorReport(input: BuildErrorReportInput): ErrorReport {
  const now = (input.now ?? (() => new Date()))();
  return {
    appVersion: input.appVersion,
    platform: input.platform,
    timestamp: now.toISOString(),
    userDescription: input.userDescription.slice(0, MAX_DESCRIPTION_LENGTH),
    capturedError: input.capturedErrorMessage ? { message: input.capturedErrorMessage } : null,
    recentDiagnostics: input.diagnostics.slice(-50),
    recentActivity: input.recentActivity.slice(-MAX_RECENT_ACTIVITY).map((e) => ({
      t: e.t,
      trigger: e.trigger,
      resultStatus: e.resultStatus
    }))
  };
}

export function errorReportToJson(report: ErrorReport): string {
  return JSON.stringify(report, null, 2);
}

// Reads db/history.ts's listHistory() rows (entry is `unknown` - whatever
// JSON blob was stored) and pulls out only trigger/resultStatus/
// timestamp, defensively (a row from before Piece A's richer shape, or
// any future shape change, must never throw here). This is the one
// place history rows are narrowed down before buildErrorReport ever
// sees them - track/seed names in the full entry blob never reach this
// function's return value.
export function extractRecentActivity(rows: Array<{ timestamp: number; entry: unknown }>): RecentActivityEntry[] {
  return rows.map((row) => {
    const entry = row.entry as Record<string, unknown> | null | undefined;
    const trigger = entry && typeof entry.trigger === "string" ? entry.trigger : null;
    const resultStatus = entry && typeof entry.resultStatus === "string" ? entry.resultStatus : null;
    return { t: row.timestamp, trigger, resultStatus };
  });
}
