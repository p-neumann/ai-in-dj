// Error Report popup (CLAUDE2.md "Still open" item). Ported from
// reference/CheatCodeDJ_v_1_0_22016.sanitized.jsx lines 5553-5590 -
// chrome spec already recorded in PopupOverlay.tsx's own header comment
// (backdrop 0.6, zIndex 210, no click-outside close, width 480, maxH
// 85vh), cross-checked against source directly, not guessed.
//
// Two real differences from his version, both security-driven (CLAUDE.md
// 5.4/7.5), not stylistic:
//   1. No raw stack trace, no console-call dump - see
//      main/diagnostics/errorBuffer.ts's own header comment for why
//      ("whitelist, not blacklist" - his version is a blacklist wearing
//      a whitelist's clothing).
//   2. The report is built in the MAIN process (diagnostics.buildReport)
//      and handed to this component as text - this screen never reads
//      any diagnostic data directly, only ever displays what main chose
//      to include.
//
// Content/copy kept as close to his wording as the field-set change
// allows: title, subtitle, textarea placeholder, and the "NOT included"
// closing line are his, unchanged. The middle of the transparency box
// lists OUR fields, not his, since that's the actual content now.

import { useEffect, useState } from "react";
import type { DerivedTheme } from "../theme/deriveTheme";
import PopupOverlay from "../shared/PopupOverlay";
import { WHITE, GRAY } from "../shared/controlStyles";

interface ErrorReportPopupProps {
  // null = manually opened from the Account tab ("Report a Problem").
  // Set = auto-opened by a real captured error (the dedup-burst gate in
  // App.tsx already made sure this is the FIRST one in a burst).
  capturedErrorMessage: string | null;
  theme: DerivedTheme;
  onClose: () => void;
}

interface ReportPreview {
  appVersion: string;
  platform: string;
  timestamp: string;
  diagnosticsCount: number;
  recentActivityCount: number;
}

function summarize(reportJson: string): ReportPreview {
  const parsed = JSON.parse(reportJson) as {
    appVersion: string;
    platform: string;
    timestamp: string;
    recentDiagnostics: unknown[];
    recentActivity: unknown[];
  };
  return {
    appVersion: parsed.appVersion,
    platform: parsed.platform,
    timestamp: parsed.timestamp,
    diagnosticsCount: parsed.recentDiagnostics.length,
    recentActivityCount: parsed.recentActivity.length
  };
}

export default function ErrorReportPopup({ capturedErrorMessage, theme, onClose }: ErrorReportPopupProps): React.JSX.Element {
  const [description, setDescription] = useState("");
  const [preview, setPreview] = useState<ReportPreview | null>(null);
  const [copied, setCopied] = useState(false);
  const [pressedBtn, setPressedBtn] = useState<"download" | "copy" | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [downloadError, setDownloadError] = useState("");

  // Builds the preview once on open (empty description - just to show
  // real counts in the transparency box) - NOT the final report. Download
  // and Copy each build a fresh one at click time, with whatever the DJ
  // has typed by then, same as his own buildErrorReport() being called
  // fresh inside each handler rather than memoized once.
  useEffect(() => {
    window.ccdj.diagnostics.buildReport({ userDescription: "", capturedErrorMessage }).then((result) => {
      setPreview(summarize(result.reportJson));
    });
  }, [capturedErrorMessage]);

  async function handleDownload(): Promise<void> {
    setDownloadStatus("saving");
    try {
      const { reportJson } = await window.ccdj.diagnostics.buildReport({ userDescription: description, capturedErrorMessage });
      const result = await window.ccdj.saveTextToFile({
        content: reportJson,
        defaultFileName: `ccdj_error_report_${Date.now()}.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
        title: "Save Error Report"
      });
      setDownloadStatus(result.cancelled ? "idle" : "saved");
    } catch (error) {
      setDownloadStatus("error");
      setDownloadError(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleCopy(): Promise<void> {
    const { reportJson } = await window.ccdj.diagnostics.buildReport({ userDescription: description, capturedErrorMessage });
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(reportJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  const isError = capturedErrorMessage !== null;

  return (
    <PopupOverlay
      backdropOpacity={0.6}
      zIndex={210}
      panelStyle={{
        border: "1px solid " + (isError ? "#e03c3c" : theme.accentAlpha(0.4)),
        padding: "1.5rem",
        width: 480,
        maxWidth: "90vw",
        maxHeight: "85vh",
        display: "flex",
        flexDirection: "column"
      }}
    >
      <p style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 700, color: isError ? "#e03c3c" : WHITE }}>
        {isError ? "Something Went Wrong" : "Report a Problem"}
      </p>
      <p style={{ margin: "0 0 12px", fontSize: 12, color: GRAY, lineHeight: 1.5 }}>
        {isError
          ? "The app hit an error. Sending a report helps get it fixed — nothing goes out unless you choose to download or copy it below."
          : "Describe what's going wrong and generate a report to send along."}
      </p>
      {isError && (
        <p style={{ fontSize: 11, fontFamily: "monospace", color: "#e03c3c", background: "rgba(224,60,60,0.08)", padding: "8px 10px", borderRadius: 8, margin: "0 0 12px", wordBreak: "break-word" }}>
          {capturedErrorMessage}
        </p>
      )}
      <label style={{ fontSize: 10, color: GRAY, letterSpacing: "0.12em", textTransform: "uppercase", fontWeight: 700, display: "block", marginBottom: 8 }}>
        What were you doing when this happened? (optional)
      </label>
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="e.g. I was building a Quiet Storm crate and it froze..."
        style={{ width: "100%", minHeight: 60, padding: "8px 10px", borderRadius: 8, border: "1px solid " + theme.accentAlpha(0.3), background: "rgba(0,0,0,0.5)", color: WHITE, fontSize: 12, outline: "none", resize: "vertical", marginBottom: 12, boxSizing: "border-box" }}
      />
      <p style={{ fontSize: 10, color: GRAY, margin: "0 0 6px", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}>
        What's actually in this report — nothing else
      </p>
      <div style={{ fontSize: 10, fontFamily: "monospace", color: GRAY, background: "rgba(255,255,255,0.03)", padding: "10px 12px", borderRadius: 8, marginBottom: 12, overflow: "auto", flex: 1, lineHeight: 1.6 }}>
        {preview ? (
          <>
            <div>appVersion: {preview.appVersion}</div>
            <div>platform: {preview.platform}</div>
            <div>timestamp: {preview.timestamp}</div>
            <div>error: {isError ? capturedErrorMessage : "(none — manual report)"}</div>
            <div>recentDiagnostics: last {preview.diagnosticsCount} catch-point entries (message text only — never a stack trace or raw console output)</div>
            <div>recentActivity: last {preview.recentActivityCount} local builds (trigger + result status only — no track or seed names)</div>
          </>
        ) : (
          <div>Building...</div>
        )}
        <div style={{ color: "#71e401", marginTop: 6 }}>NOT included, ever: your music library, API keys, file paths, any file outside the app</div>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          onClick={handleDownload}
          onMouseDown={() => setPressedBtn("download")}
          onMouseUp={() => setPressedBtn(null)}
          onMouseLeave={() => setPressedBtn((p) => (p === "download" ? null : p))}
          style={{
            flex: 1,
            padding: 11,
            borderRadius: 8,
            border: "1px solid " + (pressedBtn === "download" ? theme.accent : "#3a3a3a"),
            background: pressedBtn === "download" ? theme.accent : "transparent",
            color: pressedBtn === "download" ? "#000" : GRAY,
            fontWeight: 700,
            cursor: "pointer",
            fontSize: 12,
            transition: "background 0.1s, color 0.1s, border 0.1s"
          }}
        >
          {downloadStatus === "saved" ? "Saved!" : downloadStatus === "saving" ? "Saving..." : "Download Report"}
        </button>
        <button
          onClick={handleCopy}
          onMouseDown={() => setPressedBtn("copy")}
          onMouseUp={() => setPressedBtn(null)}
          onMouseLeave={() => setPressedBtn((p) => (p === "copy" ? null : p))}
          style={{
            flex: 1,
            padding: 11,
            borderRadius: 8,
            border: "1px solid #3a3a3a",
            background: pressedBtn === "copy" ? theme.accent : "transparent",
            color: pressedBtn === "copy" ? "#000" : GRAY,
            fontWeight: 700,
            cursor: "pointer",
            fontSize: 12,
            transition: "background 0.1s, color 0.1s, border 0.1s"
          }}
        >
          {copied ? "Copied!" : "Copy Report"}
        </button>
      </div>
      {downloadStatus === "error" && <p style={{ fontSize: 11, color: "#e03c3c", margin: "8px 0 0" }}>Download failed: {downloadError}</p>}
      <button onClick={onClose} style={{ width: "100%", padding: 9, marginTop: 8, borderRadius: 8, border: "none", background: "none", color: GRAY, cursor: "pointer", fontSize: 12 }}>
        Close
      </button>
    </PopupOverlay>
  );
}
