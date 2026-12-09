// Phase 5, step 5 piece 13 (Settings split, Stage 3). Moves the
// existing History recording/filter/tally content (piece 20-22, real
// and unchanged) into its real popup chrome.
//
// Panel chrome (source 5377-5379): backdrop 0.5, zIndex 100, click-
// outside closes plainly, width 680, maxWidth 94vw, maxHeight 84vh,
// padding 1.25rem, flexDirection column (header fixed, body scrolls).
//
// B3 (period-grouped date sidebar, source 5400-5431 + 1778-1813), B4
// (outcome-colored chips, source 5440/5453), B5 (per-entry notes, source
// setEntryNote 1772-1777 + UI 5456-5467; session tagging, source
// 1319/1628/5384-5388), and B6 (real save-to-file exports + Clear All
// History) are all built - Piece B is done. B5 note: `currentSessionTag`/
// `setCurrentSessionTag` are lifted to App.tsx, not local here - see
// App.tsx's own comment for why (it's read by TrackCheatScreen, a
// different component, at the moment a new entry is created).
// `noteEntryId`/`noteDraft` (which note editor is open, what's being
// typed) stay local - pure UI-interaction state, same as
// historyFilter/expandedHistoryIds, nothing outside this popup ever
// needs to read them.
//
// B6 (CLAUDE2.md, 2026-12-09): Export JSON/CSV use selectedDateRows
// (that one date's real rows, via saveTextToFile/B2) - matches source's
// own `disabled={!selectedDateEntries.length}` scoping. Export All
// History deliberately does NOT go through selectedDateRows or any
// date-scoped path - it calls history:listAll, which has no limit
// parameter at all (history.ts's own guarantee), so nothing capped or
// date-filtered sits between the database and the file. Clear All
// History adds a real confirmation (window.confirm, the exact pattern
// already proven in DuplicateFinderScreen.tsx's handleApplyPermanently)
// that source's own clearHistory (1667) does NOT have at all - a
// deliberate deviation per Ranjish's explicit instruction, not a port.
//
// CLAUDE2.md (2026-12-09): the sidebar used to load every row up to a
// hardcoded 200 (window.ccdj.history.list(200)) to build itself. Found
// to be actively hiding real data once the table passed 200 rows (a
// date's shown count silently shrinking as newer rows pushed it past
// the cutoff). Replaced with the shape the date sidebar actually needs:
// a cheap {dateKey,count} list on open (history:listDateCounts, no
// entry blobs touched), then one date's real, uncapped rows fetched
// only when that date is clicked (history:listByDate). Neither has a
// cap - this scales with how many DAYS the DJ has used the app, not how
// many entries exist. The two Export buttons below now export
// selectedDateRows (that one date's real rows) instead of the old
// capped flat list - this also brings them in line with source's own
// design (his Export JSON/CSV are already `disabled={!
// selectedDateEntries.length}`, scoped to the selected date; only his
// separate "Export All History" button is the everything-button).

import { useEffect, useMemo, useState } from "react";
import { formatHistoryAsJson, formatHistoryAsCsv } from "./historyExport";
import { summarizeHistoryEntry, filterHistoryRows, extractResultChips } from "./historySummary";
import { groupDateCountsByPeriod, formatDateKeyLabel, type PeriodKey } from "./historyPeriods";
import type { DerivedTheme } from "../theme/deriveTheme";
import PopupOverlay from "../shared/PopupOverlay";
import { WHITE, GRAY } from "../shared/controlStyles";

const PERIOD_LABELS: Array<[PeriodKey, string]> = [
  ["last7", "Last 7 Days"],
  ["thisYear", "This Year"],
  ["previous", "Previous Years"]
];

interface HistoryPopupProps {
  theme: DerivedTheme;
  onClose: () => void;
  // B5 - lifted to App.tsx, see this file's own header comment.
  currentSessionTag: string;
  setCurrentSessionTag: (next: string) => void;
}

export default function HistoryPopup({ theme, onClose, currentSessionTag, setCurrentSessionTag }: HistoryPopupProps): React.JSX.Element {
  const [dateCounts, setDateCounts] = useState<CcdjHistoryDateCount[]>([]);
  const [datesLoaded, setDatesLoaded] = useState(false);
  const [selectedDateRows, setSelectedDateRows] = useState<CcdjHistoryRow[]>([]);
  const [dateRowsLoading, setDateRowsLoading] = useState(false);
  // B6 (CLAUDE2.md, 2026-12-09): replaces exportedText/copyToClipboard -
  // real saves now, not a textarea. exportMessageIsError controls color
  // (red for a failure, normal for success) so a failed export doesn't
  // read the same as a successful one at a glance.
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportMessageIsError, setExportMessageIsError] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const [historyFilter, setHistoryFilter] = useState("");
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Set<number>>(new Set());
  // B5 - local, pure UI-interaction state (source 1290-1291): which
  // entry's note editor is open, and the draft text before Save.
  const [noteEntryId, setNoteEntryId] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  // source 1310: no auto-select on open (openHistoryPanel explicitly
  // sets this to null every time) - the detail pane starts empty until
  // the DJ picks a date, matching his real behavior, not an oversight.
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  // source 1814: last7 starts open, the other two start collapsed.
  const [expandedPeriods, setExpandedPeriods] = useState<Record<PeriodKey, boolean>>({
    last7: true,
    thisYear: false,
    previous: false
  });

  function togglePeriod(key: PeriodKey): void {
    setExpandedPeriods((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const buckets = useMemo(() => groupDateCountsByPeriod(dateCounts), [dateCounts]);

  useEffect(() => {
    window.ccdj.history.listDateCounts().then((counts) => {
      setDateCounts(counts);
      setDatesLoaded(true);
    });
  }, []);

  async function selectDate(dateKey: string): Promise<void> {
    setSelectedDateKey(dateKey);
    setDateRowsLoading(true);
    const rows = await window.ccdj.history.listByDate(dateKey);
    setSelectedDateRows(rows);
    setDateRowsLoading(false);
  }

  function toggleHistoryExpanded(id: number): void {
    setExpandedHistoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function refreshHistory(): Promise<void> {
    setDateCounts(await window.ccdj.history.listDateCounts());
    if (selectedDateKey) {
      setDateRowsLoading(true);
      setSelectedDateRows(await window.ccdj.history.listByDate(selectedDateKey));
      setDateRowsLoading(false);
    }
  }

  // B6 (CLAUDE2.md, 2026-12-09): replaces the textarea+Copy fallback
  // with real saves via saveTextToFile (B2). Same try/catch/finally
  // shape already proven in CrateCheatScreen.tsx's handleExportFile -
  // a write failure throws (B2's own design, never swallowed), caught
  // here and shown in red; a cancel shows nothing, same as his own
  // `disabled={!selectedDateEntries.length}` buttons imply success or
  // silence, never a false "failed" message for a deliberate cancel.
  async function runExport(run: () => Promise<CcdjSaveTextFileResult>): Promise<void> {
    setExportBusy(true);
    try {
      const outcome = await run();
      if (!outcome.cancelled) {
        setExportMessage(`Saved: ${outcome.filePath}`);
        setExportMessageIsError(false);
      }
    } catch (error) {
      setExportMessage(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
      setExportMessageIsError(true);
    } finally {
      setExportBusy(false);
    }
  }

  function handleExportJson(): void {
    void runExport(() =>
      window.ccdj.saveTextToFile({
        content: formatHistoryAsJson(selectedDateRows),
        defaultFileName: `ccdj_history_${selectedDateKey}.json`,
        filters: [{ name: "JSON", extensions: ["json"] }]
      })
    );
  }

  function handleExportCsv(): void {
    void runExport(() =>
      window.ccdj.saveTextToFile({
        content: formatHistoryAsCsv(selectedDateRows),
        defaultFileName: `ccdj_history_${selectedDateKey}.csv`,
        filters: [{ name: "CSV", extensions: ["csv"] }]
      })
    );
  }

  // B6, point 1: Export All History must mean ALL. window.ccdj.history
  // .listAll() has no limit parameter at all (history.ts's own
  // guarantee, tested against 500 rows) - this is the one button that
  // deliberately does NOT go through selectedDateRows/the date sidebar,
  // on purpose, so nothing date-scoped or capped sits between the
  // database and this file. Source's own exportAllHistoryJSON (1861) is
  // JSON only - matched exactly, no CSV equivalent invented.
  function handleExportAll(): void {
    void runExport(async () => {
      const all = await window.ccdj.history.listAll();
      return window.ccdj.saveTextToFile({
        content: formatHistoryAsJson(all),
        defaultFileName: "ccdj_history_ALL.json",
        filters: [{ name: "JSON", extensions: ["json"] }]
      });
    });
  }

  // B6, point 3: source's clearHistory (1667) has NO confirmation at
  // all - this is a deliberate deviation per Ranjish's explicit
  // instruction, not a port, reusing the exact window.confirm shape
  // already proven in DuplicateFinderScreen.tsx's handleApplyPermanently
  // for a comparably real, irreversible action. The real count is baked
  // into the message, read fresh at click time, not assumed.
  async function handleClearAll(): Promise<void> {
    const totalCount = dateCounts.reduce((sum, c) => sum + c.count, 0);
    const ok = window.confirm(
      `Permanently delete all ${totalCount} history entr${totalCount === 1 ? "y" : "ies"}?\n\n` +
        "This cannot be undone from within CCDJ - there is no restore. Export a backup first if you want to keep a copy."
    );
    if (!ok) return;
    setClearBusy(true);
    try {
      const deleted = await window.ccdj.history.clearAll();
      setDateCounts([]);
      setSelectedDateKey(null);
      setSelectedDateRows([]);
      setExportMessage(`Deleted ${deleted} history entr${deleted === 1 ? "y" : "ies"}.`);
      setExportMessageIsError(false);
    } catch (error) {
      setExportMessage(`Clear failed: ${error instanceof Error ? error.message : String(error)}`);
      setExportMessageIsError(true);
    } finally {
      setClearBusy(false);
    }
  }

  // B5 (source setEntryNote, 1772-1777): his version patches local
  // state then persists the whole array; our write is already durable
  // the instant history:update's IPC call resolves (same reasoning
  // Piece A's header comment gives for not porting Force Save Now), so
  // there's nothing further to "persist" after this - the local
  // optimistic update below is purely for instant UI feedback.
  async function saveNote(entryId: number, note: string): Promise<void> {
    await window.ccdj.history.update(entryId, { note });
    setSelectedDateRows((prev) => prev.map((r) => (r.id === entryId ? { ...r, note } : r)));
    setNoteEntryId(null);
  }

  // source 5440: outcomeColor={dragged:accent,up:accent,down:"#e03c3c",
  // prepared:"#facc15",shown:"#555"} - dragged/prepared omitted, those
  // outcomes can never occur in our data (historyEntry.ts's own
  // HistoryOutcome type is "shown"|"up"|"down" only). "up" uses the
  // live theme accent, same as his `accent` variable; the other two are
  // his literal hex values, unchanged.
  const outcomeColor: Record<string, string> = { up: theme.accent, down: "#e03c3c", shown: "#555" };
  const outcomeBorder = (outcome: string | null): string =>
    outcome === "up" ? theme.accentAlpha(0.27) : (outcomeColor[outcome ?? ""] ?? "#333") + "44";

  // Filter is scoped to whichever date is selected - a pre-existing
  // feature (piece 22) layered onto the new grouping, not something
  // source has at all. Narrows within the current pane, doesn't change
  // which dates/counts show in the sidebar.
  const filtered = filterHistoryRows(selectedDateRows, historyFilter);

  return (
    <PopupOverlay
      backdropOpacity={0.5}
      zIndex={100}
      onBackdropClick={onClose}
      panelStyle={{ border: "1px solid " + theme.accentAlpha(0.3), padding: "1.25rem", width: 680, maxWidth: "94vw", maxHeight: "84vh", display: "flex", flexDirection: "column" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", flexShrink: 0 }}>
        <span style={{ fontSize: 14, fontWeight: 700, color: WHITE, letterSpacing: "0.06em" }}>Session History</span>
        <button onClick={onClose} style={{ background: "none", border: "none", color: GRAY, fontSize: 20, cursor: "pointer" }}>
          ×
        </button>
      </div>

      {/* source 5384-5388, v1.0.16076 (per Mike, 8/26/26): "optional tag for the CURRENT session only —
          labels travel with every entry logged from here on, so exports can later be compared across
          venue/event types instead of one undifferentiated pile." Not retroactive - only applies to
          entries created after this is set (TrackCheatScreen reads it fresh at creation time). */}
      <div style={{ marginBottom: "0.75rem", flexShrink: 0 }}>
        <input
          value={currentSessionTag}
          onChange={(e) => setCurrentSessionTag(e.target.value)}
          placeholder="Tag this session (optional) — e.g. wedding, club night, private event"
          style={{ width: "100%", fontSize: 11, padding: "7px 10px", borderRadius: 8, border: "1px solid " + theme.accentAlpha(0.25), background: "rgba(0,0,0,0.4)", color: WHITE, outline: "none", boxSizing: "border-box" }}
        />
      </div>

      {/* CLAUDE2.md (2026-12-09): this dev-only note stays until Piece B's own row says to remove it
          entirely before any build reaches Mike - kept accurate in the meantime, not deleted yet. */}
      <p style={{ fontSize: 11, color: "#c62828", flexShrink: 0, marginTop: 0 }}>
        Piece B is fully built: recording (A), the date sidebar (B3), outcome chips (B4), per-entry
        notes/session tagging (B5), and real save-to-file exports + Clear All History (B6). Each entry records
        the seed's bpm/key/genre/year, vibe/energy, an honest trigger, chain/mode, and a real per-result outcome
        that updates live when you vote.
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: "0.75rem", flexShrink: 0, flexWrap: "wrap" }}>
        <button onClick={refreshHistory} style={smBtn(theme)}>
          Refresh
        </button>
        <button
          onClick={handleExportJson}
          disabled={!selectedDateRows.length || exportBusy}
          style={{ ...smBtn(theme), opacity: selectedDateRows.length && !exportBusy ? 1 : 0.4, cursor: selectedDateRows.length && !exportBusy ? "pointer" : "not-allowed" }}
        >
          Export JSON
        </button>
        <button
          onClick={handleExportCsv}
          disabled={!selectedDateRows.length || exportBusy}
          style={{ ...smBtn(theme), opacity: selectedDateRows.length && !exportBusy ? 1 : 0.4, cursor: selectedDateRows.length && !exportBusy ? "pointer" : "not-allowed" }}
        >
          Export CSV
        </button>
        {/* source 5396: title="Every session ever logged, not just the selected date" */}
        <button
          onClick={handleExportAll}
          disabled={!dateCounts.length || exportBusy}
          title="Every session ever logged, not just the selected date"
          style={{ ...smBtn(theme), opacity: dateCounts.length && !exportBusy ? 1 : 0.4, cursor: dateCounts.length && !exportBusy ? "pointer" : "not-allowed" }}
        >
          Export All History
        </button>
        <button
          onClick={handleClearAll}
          disabled={!dateCounts.length || clearBusy}
          style={{
            ...smBtn(theme),
            marginLeft: "auto",
            color: "#e03c3c",
            borderColor: "rgba(224,60,60,0.3)",
            opacity: dateCounts.length && !clearBusy ? 1 : 0.4,
            cursor: dateCounts.length && !clearBusy ? "pointer" : "not-allowed"
          }}
        >
          {clearBusy ? "Deleting..." : "Clear All History"}
        </button>
      </div>
      {exportMessage && (
        <p style={{ fontSize: 11, color: exportMessageIsError ? "#e03c3c" : GRAY, flexShrink: 0, marginTop: 0, marginBottom: "0.5rem" }}>
          {exportMessage}
        </p>
      )}

      <input
        value={historyFilter}
        onChange={(e) => setHistoryFilter(e.target.value)}
        placeholder="Filter by seed name or trigger..."
        style={{ width: "100%", fontSize: 11, padding: "7px 10px", borderRadius: 8, border: "1px solid " + theme.accentAlpha(0.25), background: "rgba(0,0,0,0.4)", color: WHITE, outline: "none", boxSizing: "border-box", marginBottom: "0.75rem", flexShrink: 0 }}
      />

      {/* source 5399-5431: a fixed-width date sidebar (130px, period-grouped) beside the entry list. */}
      <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0, overflow: "hidden" }}>
        <div style={{ width: 130, flexShrink: 0, borderRight: "1px solid " + theme.accentAlpha(0.15), overflowY: "auto", paddingRight: 8 }}>
          {!datesLoaded ? (
            <p style={{ fontSize: 11, color: GRAY, fontStyle: "italic", padding: "4px" }}>Loading...</p>
          ) : dateCounts.length === 0 ? (
            <p style={{ fontSize: 11, color: GRAY, fontStyle: "italic", padding: "4px" }}>No sessions yet</p>
          ) : (
            PERIOD_LABELS.map(([key, label]) => {
              const groups = buckets[key];
              if (!groups.length) return null;
              const isOpen = expandedPeriods[key];
              return (
                <div key={key} style={{ marginBottom: 6 }}>
                  <div
                    onClick={() => togglePeriod(key)}
                    style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 4px", cursor: "pointer" }}
                  >
                    <span
                      style={{
                        fontSize: 9,
                        color: GRAY,
                        transform: isOpen ? "rotate(90deg)" : "rotate(0deg)",
                        transition: "transform 0.15s",
                        display: "inline-block"
                      }}
                    >
                      ▶
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: GRAY, letterSpacing: "0.04em" }}>{label}</span>
                  </div>
                  {isOpen &&
                    groups.map(({ dateKey, count }) => {
                      const isSelected = selectedDateKey === dateKey;
                      return (
                        <div
                          key={dateKey}
                          onClick={() => selectDate(dateKey)}
                          style={{
                            padding: "7px 10px",
                            paddingLeft: 18,
                            borderRadius: 8,
                            cursor: "pointer",
                            marginBottom: 2,
                            background: isSelected ? theme.accentAlpha(0.12) : "transparent",
                            border: "1px solid " + (isSelected ? theme.accent : "transparent")
                          }}
                        >
                          <p style={{ margin: 0, fontSize: 12, fontWeight: isSelected ? 700 : 400, color: isSelected ? theme.accent : WHITE }}>
                            {formatDateKeyLabel(dateKey)}
                          </p>
                          <p style={{ margin: 0, fontSize: 10, color: GRAY }}>
                            {count} seed{count === 1 ? "" : "s"}
                          </p>
                        </div>
                      );
                    })}
                </div>
              );
            })
          )}
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
          <div style={{ overflowY: "auto", flex: 1, border: "1px solid " + theme.accentAlpha(0.15), borderRadius: 10 }}>
            {!datesLoaded ? (
              <div style={{ padding: "2rem", textAlign: "center", fontSize: 12, color: GRAY }}>Loading history...</div>
            ) : !selectedDateKey ? (
              <div style={{ padding: "2rem", textAlign: "center", fontSize: 12, color: GRAY }}>
                {dateCounts.length === 0 ? "Nothing recorded yet." : "Pick a date on the left to see its sessions."}
              </div>
            ) : dateRowsLoading ? (
              <div style={{ padding: "2rem", textAlign: "center", fontSize: 12, color: GRAY }}>Loading...</div>
            ) : filtered.length === 0 ? (
              <div style={{ padding: "2rem", textAlign: "center", fontSize: 12, color: GRAY }}>
                {selectedDateRows.length === 0 ? "No history for this date." : "No entries match that filter."}
              </div>
            ) : (
              filtered.map((r, i) => {
                const summary = summarizeHistoryEntry(r.entry);
                const isExpanded = expandedHistoryIds.has(r.id);
                return (
                  <div key={r.id} style={{ padding: "8px 12px", borderBottom: i === filtered.length - 1 ? "none" : "1px solid " + theme.borderCol }}>
                    <div onClick={() => toggleHistoryExpanded(r.id)} style={{ cursor: "pointer", display: "flex", flexWrap: "wrap", gap: 6, alignItems: "baseline", fontSize: 12 }}>
                      <span style={{ color: GRAY }}>{isExpanded ? "▾" : "▸"}</span>
                      <span style={{ color: GRAY }}>{new Date(r.timestamp).toLocaleString()}</span>
                      <span style={{ color: GRAY }}>&middot;</span>
                      <span>{summary.trigger}</span>
                      <span style={{ color: GRAY }}>&middot;</span>
                      <span style={{ fontWeight: 700, color: theme.accent }}>{summary.seedName}</span>
                      <span style={{ color: GRAY }}>&middot;</span>
                      <span>{summary.resultStatus}</span>
                      {summary.resultCount > 0 && (
                        <span style={{ color: GRAY }}>
                          ({summary.resultCount} results &middot; {summary.upCount} up &middot; {summary.downCount} down)
                        </span>
                      )}
                    </div>
                    {isExpanded && (
                      <>
                        {/* source 5450: Vibe {sign}{value} · Energy {sign}{value}{optional genre} */}
                        <div style={{ fontSize: 10, color: GRAY, marginTop: 4 }}>
                          Vibe {summary.vibeOffset > 0 ? "+" : ""}
                          {summary.vibeOffset || 0} &middot; Energy {summary.energyOffset > 0 ? "+" : ""}
                          {summary.energyOffset || 0}
                          {summary.seedGenre ? " · " + summary.seedGenre : ""}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 6 }}>
                          {extractResultChips(r.entry).map((chip, ci) => (
                            <span
                              key={ci}
                              style={{
                                fontSize: 10,
                                padding: "2px 8px",
                                borderRadius: 5,
                                background: "rgba(255,255,255,0.06)",
                                color: outcomeColor[chip.outcome ?? ""] ?? "#777",
                                border: "1px solid " + outcomeBorder(chip.outcome)
                              }}
                            >
                              {chip.name} {chip.outcome && chip.outcome !== "shown" ? "· " + chip.outcome : ""}
                            </span>
                          ))}
                          {extractResultChips(r.entry).length === 0 && (
                            <span style={{ fontSize: 11, color: GRAY, fontStyle: "italic" }}>No results logged for this fetch.</span>
                          )}
                        </div>
                        {/* source 5456-5467: setEntryNote (1772-1777) - click to open a textarea + Save/Cancel. */}
                        {noteEntryId === r.id ? (
                          <div style={{ display: "flex", gap: 6, alignItems: "flex-start", marginTop: 6 }}>
                            <textarea
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              placeholder="Crowd reaction, combo notes, anything worth remembering..."
                              autoFocus
                              style={{ flex: 1, minHeight: 50, fontSize: 11, padding: "6px 8px", borderRadius: 6, border: "1px solid " + theme.accentAlpha(0.3), background: "rgba(0,0,0,0.5)", color: WHITE, resize: "vertical", boxSizing: "border-box", outline: "none" }}
                            />
                            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                              <button
                                onClick={() => saveNote(r.id, noteDraft)}
                                style={{ fontSize: 10, padding: "5px 10px", borderRadius: 6, border: "none", background: theme.accent, color: "#000", cursor: "pointer", fontWeight: 700 }}
                              >
                                Save
                              </button>
                              <button
                                onClick={() => setNoteEntryId(null)}
                                style={{ fontSize: 10, padding: "5px 10px", borderRadius: 6, border: "1px solid #444", background: "transparent", color: GRAY, cursor: "pointer" }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div
                            onClick={() => {
                              setNoteEntryId(r.id);
                              setNoteDraft(r.note || "");
                            }}
                            style={{ fontSize: 11, color: r.note ? WHITE : GRAY, fontStyle: r.note ? "normal" : "italic", cursor: "pointer", padding: "4px 0" }}
                          >
                            {r.note ? "📝 " + r.note : "📝 Add a note..."}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </PopupOverlay>
  );
}

function smBtn(theme: DerivedTheme): React.CSSProperties {
  return { fontSize: 12, padding: "6px 14px", background: "transparent", border: "1px solid " + theme.accentAlpha(0.3), borderRadius: 8, color: theme.accent, cursor: "pointer", letterSpacing: "0.04em" };
}
