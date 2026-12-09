// Error Report popup. Ports the fix from reference source lines 1373-
// 1382 (Mike's own dated comment, v1.0.22016, 9/12/26): before this fix,
// every incoming error/rejection unconditionally replaced capturedError
// with a fresh object (new timestamp), tearing the modal down and
// rebuilding it on every single one. A burst of several rejections
// landing close together (his example: the Artist Era Resolver hitting
// a rate limit) could land a click mid-teardown, making Download/Copy/
// Close all look broken even though their own logic was fine.
//
// Pulled into its own pure function (not inline in App.tsx's setState
// call) specifically so the before/after can be proven directly - see
// captureGate.test.js, which runs BOTH reducers against the same burst
// and shows the naive one failing before asserting the real one passes.

export interface CapturedDiagnostic {
  message: string;
  t: number;
}

// The bug: unconditionally replaces whatever was captured. Kept here,
// named, ONLY so the test file can run it and show the failure for
// real - never imported or used by real app code.
export function naiveCaptureReducer(
  _prev: CapturedDiagnostic | null,
  next: CapturedDiagnostic
): CapturedDiagnostic | null {
  return next;
}

// The fix: once something is captured, every later arrival in the same
// burst is dropped until the gate is reset (the DJ closes the modal -
// see resetCapture below). This is the ONLY change from the naive
// version above - same signature, same call sites, one line different.
export function captureIfNone(
  prev: CapturedDiagnostic | null,
  next: CapturedDiagnostic
): CapturedDiagnostic | null {
  return prev ?? next;
}

// Closing the modal resets the gate so a genuinely new, later error is
// still caught normally (source line 1381: "closing resets it").
export function resetCapture(): null {
  return null;
}
