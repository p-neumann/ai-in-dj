// Tests for the resolver provider wrapper (decision 0023 point 3).
// Fake provider only, no network; sleeps are recorded, not waited.

import { test } from "node:test";
import assert from "node:assert/strict";
import { wrapProviderForResolver, backoffDelayMs } from "../src/jobs/resolverProvider.js";
import { createFakeResolverProvider } from "../src/providers/fakeResolverProvider.js";
import { resolveArtistEraBatch } from "../src/engine/eraResolverBatch.js";

function recorder() {
  const waits = [];
  return { waits, sleep: async (ms) => { waits.push(ms); } };
}

const everyone = { knows: () => true, yearFor: () => 2001 };

test("backoff: 2s, 4s, ... plus at most 50% jitter; retry-after wins when longer", () => {
  assert.equal(backoffDelayMs(1, { random: () => 0 }), 2000);
  assert.equal(backoffDelayMs(2, { random: () => 0 }), 4000);
  assert.equal(backoffDelayMs(1, { random: () => 0.999 }), 2999);
  assert.equal(backoffDelayMs(1, { random: () => 0, retryAfterMs: 30000 }), 30000);
  assert.equal(backoffDelayMs(2, { random: () => 0, retryAfterMs: 1000 }), 4000);
});

test("success first time: no failure, no waits", async () => {
  const { waits, sleep } = recorder();
  const w = wrapProviderForResolver(createFakeResolverProvider(everyone), { sleep, random: () => 0 });
  const out = await resolveArtistEraBatch(["Rihanna"], w);
  assert.deepEqual(out, [{ name: "Rihanna", year: 2001, aliases: [] }]);
  assert.equal(w.failure, null);
  assert.equal(w.attempts, 1);
  assert.deepEqual(waits, []);
});

test("429 then success: retried after backoff, batch succeeds", async () => {
  const { waits, sleep } = recorder();
  const fake = createFakeResolverProvider({ ...everyone, fault: (n) => (n === 1 ? { code: "RATE_LIMITED" } : null) });
  const w = wrapProviderForResolver(fake, { sleep, random: () => 0 });
  const out = await resolveArtistEraBatch(["Rihanna"], w);
  assert.equal(out.length, 1);
  assert.equal(w.failure, null);
  assert.equal(fake.calls, 2);
  assert.deepEqual(waits, [2000]);
});

test("529 is retried too (the prototype never retried it)", async () => {
  const { waits, sleep } = recorder();
  const fake = createFakeResolverProvider({ ...everyone, fault: (n) => (n <= 2 ? { code: "PROVIDER_OVERLOADED" } : null) });
  const w = wrapProviderForResolver(fake, { sleep, random: () => 0 });
  const out = await resolveArtistEraBatch(["Rihanna"], w);
  assert.equal(out.length, 1);
  assert.equal(fake.calls, 3);
  assert.deepEqual(waits, [2000, 4000]);
});

test("retry-after from the provider is honored", async () => {
  const { waits, sleep } = recorder();
  const fake = createFakeResolverProvider({ ...everyone, fault: (n) => (n === 1 ? { code: "RATE_LIMITED", retryAfterMs: 20000 } : null) });
  const w = wrapProviderForResolver(fake, { sleep, random: () => 0 });
  await resolveArtistEraBatch(["Rihanna"], w);
  assert.deepEqual(waits, [20000]);
});

test("still 429 after 3 attempts: recorded as a failed batch; batch function returns []", async () => {
  const { waits, sleep } = recorder();
  const fake = createFakeResolverProvider({ ...everyone, fault: () => ({ code: "RATE_LIMITED" }) });
  const w = wrapProviderForResolver(fake, { sleep, random: () => 0 });
  const out = await resolveArtistEraBatch(["Rihanna"], w);
  assert.deepEqual(out, []);
  assert.deepEqual(w.failure, { code: "RATE_LIMITED", attempts: 3 });
  assert.equal(fake.calls, 3);
  assert.deepEqual(waits, [2000, 4000]);
});

test("PROVIDER_ERROR (e.g. network down, HTTP 500) is not retried", async () => {
  const { waits, sleep } = recorder();
  const fake = createFakeResolverProvider({ ...everyone, fault: () => ({ code: "PROVIDER_ERROR" }) });
  const w = wrapProviderForResolver(fake, { sleep });
  const out = await resolveArtistEraBatch(["Rihanna"], w);
  assert.deepEqual(out, []);
  assert.deepEqual(w.failure, { code: "PROVIDER_ERROR", attempts: 1 });
  assert.deepEqual(waits, []);
});

test("cut-off reply (max_tokens): failed batch MODEL_OUTPUT_INVALID, not retried, not parsed", async () => {
  const { waits, sleep } = recorder();
  const fake = createFakeResolverProvider({ ...everyone, fault: () => "max_tokens" });
  const w = wrapProviderForResolver(fake, { sleep });
  const out = await resolveArtistEraBatch(["Rihanna"], w);
  assert.deepEqual(out, []); // the fake's text is valid JSON - proves the wrapper stopped it, not the parser
  assert.deepEqual(w.failure, { code: "MODEL_OUTPUT_INVALID", attempts: 1 });
  assert.equal(fake.calls, 1);
  assert.deepEqual(waits, []);
});

test("a hung call times out, is retried, and the job can't stall", async () => {
  const { waits, sleep } = recorder();
  const fake = createFakeResolverProvider({ ...everyone, fault: (n) => (n === 1 ? "hang" : null) });
  const w = wrapProviderForResolver(fake, { sleep, random: () => 0, timeoutMs: 30 });
  const out = await resolveArtistEraBatch(["Rihanna"], w);
  assert.equal(out.length, 1);
  assert.equal(w.failure, null);
  assert.deepEqual(w.retries.map((r) => r.code), ["TIMEOUT"]);
  assert.deepEqual(waits, [2000]);
});

test("a provider that ignores the abort signal still times out", async () => {
  const { sleep } = recorder();
  const stubborn = { kind: "stubborn", async call() { return new Promise(() => {}); } };
  const w = wrapProviderForResolver(stubborn, { sleep, timeoutMs: 20, maxAttempts: 2 });
  const out = await resolveArtistEraBatch(["Rihanna"], w);
  assert.deepEqual(out, []);
  assert.deepEqual(w.failure, { code: "TIMEOUT", attempts: 2 });
});

test("a plain (untyped) error counts as PROVIDER_ERROR and is not retried", async () => {
  const { sleep } = recorder();
  const broken = { kind: "broken", async call() { throw new Error("boom"); } };
  const w = wrapProviderForResolver(broken, { sleep });
  await resolveArtistEraBatch(["Rihanna"], w);
  assert.deepEqual(w.failure, { code: "PROVIDER_ERROR", attempts: 1 });
});
