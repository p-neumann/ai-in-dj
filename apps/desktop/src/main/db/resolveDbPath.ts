// Dev-only database path override. Reuses CCDJ_DB_PATH - the same env
// var name scripts/dumpHistory.js and scripts/resetPrefsReminder.js
// already use for the same purpose ("point at a different file... instead
// of the live one under %APPDATA%") - just never wired into the real app
// until now (Ranjish's real-window need: verify the empty-library card
// without touching his real library).
//
// Gated to !isPackaged on purpose (Ranjish's call, 2026-12-09): an env
// var already requires someone deliberately setting it to launch the
// process, but restricting the override to dev builds means a stray
// CCDJ_DB_PATH left set in a shell can never redirect a SHIPPED build's
// real data at a live gig - the one thing this flag must never risk.
// Pulled into its own pure function, not inlined in main/index.ts, so it
// can be tested directly without a real Electron `app` object - same
// reasoning as errorBuffer.ts/sessionEventRoute.ts.

import { join } from "node:path";

export function resolveDbPath(isPackaged: boolean, env: NodeJS.ProcessEnv, userDataDir: string): string {
  const override = env.CCDJ_DB_PATH;
  if (!isPackaged && override) return override;
  return join(userDataDir, "ccdj.sqlite");
}
