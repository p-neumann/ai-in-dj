// Fastify app (Phase 3 slice, now running the Phase 4 recommend pipeline
// plus the Section 6.4 session-event system). Stack per CLAUDE.md Section
// 5.2's decision, docs/decisions/0001-stack.md. Cross-platform Node/Fastify
// code - nothing here is macOS- or Windows-specific, so this runs
// identically on both.

import Fastify from "fastify";
import { checkDevToken } from "./auth/devToken.js";
import { recommendTrackCheat, ValidationError, LibraryOutOfSyncError } from "./routes/trackCheat.js";
import { registerSessionRoutes } from "./routes/sessions.js";
import { registerCrateRoutes } from "./routes/crates.js";
import { registerPreferencesRoutes } from "./routes/preferences.js";
import { registerLibraryRoutes } from "./routes/library.js";
import { registerResolverJobRoutes } from "./routes/resolverJobs.js";
import { ownerIdFromDevToken } from "./jobs/jobStore.js";
import { createMockProvider } from "./providers/mockProvider.js";
import { mapProviderError } from "./providers/providerErrors.js";

// config: { devTokens: string[], provider: {call},
//           resolverJobs?: { store, scheduler } }
// resolverJobs (Phase 7): an open jobStore and its resolverScheduler. When
// it's absent the resolver-job routes are not registered (most tests
// don't need them); index.js always passes it.
// Defaults to the mock provider - callers must explicitly pass a real
// provider (created only when a real key exists AND live calls were
// authorized) to ever make a paid API call.
export function buildApp(config = {}) {
  const devTokens = config.devTokens || [];
  const provider = config.provider || createMockProvider();

  const app = Fastify({ logger: false });

  // Who is calling: until Phase 6 "per user" = per dev token (decision
  // 0023 point 7). Only the token's SHA-256 hash is kept, never the token.
  app.decorateRequest("ownerId", null);

  app.addHook("onRequest", async (request, reply) => {
    if (request.url === "/healthz") return;
    const header = request.headers["authorization"];
    const auth = checkDevToken(header, devTokens);
    if (!auth.ok) {
      reply.code(401).send({ ok: false, error: { code: "UNAUTHENTICATED" } });
      return;
    }
    request.ownerId = ownerIdFromDevToken(header.slice("Bearer ".length));
  });

  registerSessionRoutes(app);
  registerCrateRoutes(app, provider);
  registerPreferencesRoutes(app, provider);
  registerLibraryRoutes(app);
  if (config.resolverJobs) registerResolverJobRoutes(app, config.resolverJobs);

  app.post("/v1/track-cheat/recommend", async (request, reply) => {
    try {
      const data = await recommendTrackCheat(request.body || {}, provider);
      return { ok: true, data };
    } catch (err) {
      if (err instanceof ValidationError) {
        reply.code(400);
        return { ok: false, error: { code: "VALIDATION", message: err.message } };
      }
      if (err instanceof LibraryOutOfSyncError) {
        reply.code(409);
        return { ok: false, error: { code: "LIBRARY_OUT_OF_SYNC", message: err.message } };
      }
      request.log?.error?.(err);
      const mapped = mapProviderError(err);
      reply.code(mapped.httpStatus);
      return { ok: false, error: { code: mapped.code, message: String(err.message || err), retryAfterMs: mapped.retryAfterMs } };
    }
  });

  app.get("/healthz", async () => ({ ok: true }));

  return app;
}
