// Simulated provider for the Artist Era Resolver - tests and the demo
// only (CLAUDE.md 11.2: deterministic, mocked provider; never reported as
// a live/integration result). Makes NO network call and reads no real
// data. Answers the two resolver prompts from engine/eraResolverBatch.js
// with made-up years, in the exact JSON shapes those prompts ask for.
//
// options:
//   knows(name)    -> boolean   which names it "recognizes" (default: a
//                               stable hash, ~85% recognized)
//   yearFor(name)  -> number    made-up year (default: stable hash, 1970-2024)
//   aliasesFor(name) -> string[] (default: none)
//   fault(callNumber, names) -> null | { code, retryAfterMs } | "max_tokens" | "hang"
//                  inject trouble on a given call (1-based, counts every
//                  attempt including retries)

import { ProviderError } from "./providerErrors.js";

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createFakeResolverProvider({
  knows = (name) => hash(name) % 100 < 85,
  yearFor = (name) => 1970 + (hash(name + "#year") % 55),
  aliasesFor = () => [],
  fault = () => null
} = {}) {
  const fake = {
    kind: "fake-resolver",
    calls: 0,
    async call(requestBody, options = {}) {
      fake.calls += 1;
      const names = JSON.parse((requestBody.messages && requestBody.messages[0] && requestBody.messages[0].content) || "[]");
      const trouble = fault(fake.calls, names);
      if (trouble === "hang") {
        // Never answers; resolves only when the caller aborts.
        await new Promise((resolve) => {
          if (options.signal) options.signal.addEventListener("abort", resolve, { once: true });
        });
        const abortErr = new Error("aborted");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      if (trouble && typeof trouble === "object") {
        throw new ProviderError("Simulated " + trouble.code, trouble.code, { retryAfterMs: trouble.retryAfterMs || null });
      }
      const isTitles = /"titles"/.test(requestBody.system || "");
      const known = names.filter((n) => knows(n));
      const body = isTitles
        ? { titles: known.map((t) => ({ title: t, realArtist: "Simulated Artist", year: yearFor(t) })) }
        : { artists: known.map((n) => ({ name: n, year: yearFor(n), aliases: aliasesFor(n) })) };
      return {
        id: "msg_simulated_resolver_" + fake.calls,
        type: "message",
        role: "assistant",
        content: [{ type: "text", text: JSON.stringify(body) }],
        stop_reason: trouble === "max_tokens" ? "max_tokens" : "end_turn",
        usage: { input_tokens: 0, output_tokens: 0 },
        simulated: true
      };
    }
  };
  return fake;
}
