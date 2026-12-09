// Step 1 of the Track Cheat genre/era work (CLAUDE2.md, 2026-12-04): pure
// measurement, no behaviour change. buildSmartCtx already sorts every
// library track into one of four tier buckets (genreEra/genreOnly/
// eraOnly/other) before slicing to 100 - it just never told anyone the
// bucket sizes. This proves the new tierCounts field exists and is
// internally consistent, so trackCheat.js has real numbers to log instead
// of guessing from candidatePoolSize alone.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSmartCtx } from "../src/engine/candidateSelection.js";
import { sampleLibrary } from "../fixtures/sampleLibrary.js";

test("buildSmartCtx exposes tier-bucket counts (genreEra/genreOnly/eraOnly/other) before slicing", () => {
  const ctx = buildSmartCtx(sampleLibrary, "reggaeton", false, null, 98, false, new Set(), 2022, false, false);

  assert.ok(ctx.tierCounts, "expected a tierCounts field on buildSmartCtx's return value");
  assert.equal(typeof ctx.tierCounts.genreEra, "number");
  assert.equal(typeof ctx.tierCounts.genreOnly, "number");
  assert.equal(typeof ctx.tierCounts.eraOnly, "number");
  assert.equal(typeof ctx.tierCounts.other, "number");

  // sampleLibrary: 7 reggaeton + 1 latin (both reggaeton-adjacent) = 8
  // genre-matched; eraHint is null so the eraOnly branch can never fire
  // (matches the real Track Cheat call path - it never passes an
  // eraHint); the remaining 4 (hip hop x2, edm x2) fall to "other".
  assert.equal(ctx.tierCounts.genreEra, 8);
  assert.equal(ctx.tierCounts.genreOnly, 0);
  assert.equal(ctx.tierCounts.eraOnly, 0);
  assert.equal(ctx.tierCounts.other, 4);

  const total = ctx.tierCounts.genreEra + ctx.tierCounts.genreOnly + ctx.tierCounts.eraOnly + ctx.tierCounts.other;
  assert.equal(total, sampleLibrary.length, "every track lands in exactly one tier bucket");
});

test("buildSmartCtx's existing behaviour (the 100-candidate cap, R1) is unchanged by adding tierCounts", () => {
  const ctx = buildSmartCtx(sampleLibrary, "reggaeton", false, null, 98, false, new Set(), 2022, false, false);
  assert.ok(ctx.indexed.length <= 100);
  assert.equal(ctx.indexed.length, sampleLibrary.length);
  assert.ok(typeof ctx.context === "string" && ctx.context.length > 0);
});
