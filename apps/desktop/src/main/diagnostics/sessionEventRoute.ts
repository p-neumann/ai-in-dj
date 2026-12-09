// Error Report popup follow-up (Ranjish's real-window finding,
// 2026-12-09): a failed sendSessionEvent call recorded the same flat
// "sendSessionEvent" label regardless of which DJ action triggered it -
// a seed drop, a vote, a retry, and a slider change were all
// indistinguishable in the report. This labels each one by its real
// event type instead (e.g. "sendSessionEvent:seedDropped"), the one
// piece of the event CLAUDE.md 6.4 already documents as a small fixed
// vocabulary (seedDropped/resultDragged/vote/sliderChanged/tryAgain/
// sessionPrefs) - never anything else on the event object.
//
// Kept as its own pure, testable function rather than an inline string
// in ipc.ts, same reasoning as captureGate.ts.

// The pre-fix logic. Kept ONLY so the test can run it directly and show
// the actual before/after - never imported by real app code.
export function oldSessionEventRoute(_event: Record<string, unknown>): string {
  return "sendSessionEvent";
}

// The fixed vocabulary (CLAUDE.md 6.4). A real Set, not a type union
// checked structurally, so an unexpected value at runtime (a future
// event type this file hasn't been told about yet, or a malformed
// caller) falls through to the "unknown" branch below rather than
// silently matching.
const KNOWN_EVENT_TYPES = new Set(["seedDropped", "resultDragged", "vote", "sliderChanged", "tryAgain", "sessionPrefs"]);

// Reads ONLY event.type - never any other field. A sessionPrefs event's
// doPlay/doNotPlay arrays (free text a DJ typed into Style Profile) sit
// right next to `type` on the same object; this function must never
// reach for them, and doesn't - there is no code path here that touches
// anything but the one property this signature names.
//
// An event.type outside the known set (or not a string at all) becomes
// the fixed string "unknown", never the raw value - the same whitelist
// discipline every other route label already has (CLAUDE.md 5.4/7.5).
// Nothing today stops a caller from putting arbitrary text in `type`,
// so "it's just a type field" is not on its own a safety argument -
// this treats it the same as any other field that could carry
// something unexpected.
export function sessionEventRoute(event: Record<string, unknown>): string {
  const type = typeof event.type === "string" && KNOWN_EVENT_TYPES.has(event.type) ? event.type : "unknown";
  return `sendSessionEvent:${type}`;
}
