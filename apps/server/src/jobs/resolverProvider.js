// Provider wrapper for resolver batches (decision 0023 point 3).
//
// engine/eraResolverBatch.js stays byte-for-byte unchanged: it catches
// every error and returns []. That makes "the call failed" look exactly
// like "nobody was recognized". This wrapper sits between the batch
// function and the real provider and RECORDS why it gave up, before the
// batch function swallows the error, so the runner can count a failed
// batch separately (CLAUDE.md 6.6, R14).
//
// Per call it:
//   - cancels an attempt after ~45 s (same soft timeout as decision 0017),
//   - retries RATE_LIMITED (429), PROVIDER_OVERLOADED (529) and TIMEOUT,
//     up to 3 attempts in total (the prototype's own number), waiting
//     2 s, 4 s, ... plus random jitter, or longer if the provider sent
//     retry-after,
//   - treats a cut-off reply (stop_reason "max_tokens") as a failed batch
//     with MODEL_OUTPUT_INVALID and does NOT retry it (same request, same
//     max_tokens, would most likely be cut off again),
//   - does not retry anything else (PROVIDER_ERROR: network down, HTTP 500).
//
// Make one wrapper per batch: `failure` describes that batch only.

import { ProviderError } from "../providers/providerErrors.js";

export const RESOLVER_TIMEOUT_MS = 45000;
export const RESOLVER_MAX_ATTEMPTS = 3;
export const RESOLVER_BASE_DELAY_MS = 2000;

const RETRYABLE = new Set(["RATE_LIMITED", "PROVIDER_OVERLOADED", "TIMEOUT"]);

export function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Wait before attempt n+1 (n = attempts already made, 1-based):
// base * 2^(n-1), plus up to 50% random jitter, never less than retry-after.
export function backoffDelayMs(attemptsMade, { baseDelayMs = RESOLVER_BASE_DELAY_MS, random = Math.random, retryAfterMs = null } = {}) {
  const backoff = baseDelayMs * Math.pow(2, attemptsMade - 1);
  const withJitter = Math.round(backoff + random() * backoff * 0.5);
  return retryAfterMs && retryAfterMs > withJitter ? retryAfterMs : withJitter;
}

export function wrapProviderForResolver(
  provider,
  {
    timeoutMs = RESOLVER_TIMEOUT_MS,
    maxAttempts = RESOLVER_MAX_ATTEMPTS,
    baseDelayMs = RESOLVER_BASE_DELAY_MS,
    sleep = defaultSleep,
    random = Math.random,
    onRetry = null // (info) => void, for logs/demo output
  } = {}
) {
  const wrapper = {
    kind: provider.kind,
    failure: null, // null | { code, attempts }
    attempts: 0,
    retries: [], // [{ attempt, code, delayMs }]
    async call(requestBody) {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        wrapper.attempts = attempt;
        let response;
        let code = null;
        let retryAfterMs = null;
        try {
          response = await callWithTimeout(provider, requestBody, timeoutMs);
        } catch (err) {
          if (err && err.__resolverTimeout) code = "TIMEOUT";
          else if (err instanceof ProviderError) {
            code = err.code;
            retryAfterMs = err.retryAfterMs;
          } else code = "PROVIDER_ERROR";
        }

        if (code === null) {
          // Got a reply. Cut off -> failed batch, not retried.
          if (response && response.stop_reason === "max_tokens") {
            wrapper.failure = { code: "MODEL_OUTPUT_INVALID", attempts: attempt };
            throw new ProviderError("Resolver reply was cut off (max_tokens)", "MODEL_OUTPUT_INVALID");
          }
          return response;
        }

        if (!RETRYABLE.has(code) || attempt === maxAttempts) {
          wrapper.failure = { code, attempts: attempt };
          throw new ProviderError("Resolver batch gave up: " + code, code, { retryAfterMs });
        }

        const delayMs = backoffDelayMs(attempt, { baseDelayMs, random, retryAfterMs });
        wrapper.retries.push({ attempt, code, delayMs });
        if (onRetry) onRetry({ attempt, code, delayMs });
        await sleep(delayMs);
      }
      // Unreachable: the loop always returns or throws.
      throw new ProviderError("Resolver batch gave up", "PROVIDER_ERROR");
    }
  };
  return wrapper;
}

// Races the call against a timer, and also aborts it through
// options.signal (the provider's existing hook, decision 0017), so a
// provider that ignores the signal still can't hang the job.
async function callWithTimeout(provider, requestBody, timeoutMs) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject({ __resolverTimeout: true });
    }, timeoutMs);
  });
  try {
    return await Promise.race([provider.call(requestBody, { signal: controller.signal }), timeout]);
  } catch (err) {
    if (controller.signal.aborted) throw { __resolverTimeout: true };
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
