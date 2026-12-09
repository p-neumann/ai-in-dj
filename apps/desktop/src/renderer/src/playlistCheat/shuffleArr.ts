// Ported verbatim from reference/CheatCodeDJ_v_1_0_22016.sanitized.jsx
// (source line 1929) - same Fisher-Yates shuffle apps/server/src/engine/
// shuffleArr.js already has server-side (used there by typeLock.js and
// crateMatching.js). Duplicated client-side rather than imported from
// the server, same cross-boundary convention as fuzzyEq/typeLock.ts
// elsewhere in this screen (CLAUDE.md Section 5.4) - this is explicitly
// client-side, unprotected logic.

export function shuffleArr<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}
