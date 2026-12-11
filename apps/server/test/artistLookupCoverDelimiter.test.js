// "cover" added to the delimiter list, 2026-12-11 (Ranjish): "X cover Y"
// means X is performing Y's song - the performer is always the first
// name, a billing convention like ft/feat/vs/x, not a coin flip. Before
// this, "Billie Eilish cover Michael Jackson" resolved to r&b (Michael
// Jackson, the longer matching key) instead of pop (Billie Eilish, the
// one actually singing).
//
// Verified against the real library first (247 real "cover" credits):
// 98 change when "cover" is added as a delimiter. 97 of those go from
// leaking the COVERED artist's genre (wrong - the performer, not the
// original artist, is who's on this file) to honest silence, because
// the performer isn't in ARTIST_GENRE_MAP at all. Exactly one changes
// VALUE: Billie Eilish cover Michael Jackson, r&b -> pop. Zero
// right-to-wrong found in the full before/after diff.
//
// One real collision found and guarded: "Cover Girls" (a real 1980s
// act, 1 track, no second artist) would otherwise split into an empty
// first segment ("") and "girls" - a delimiter word being the very
// first word of the string is not a real separator between two names.

import { test } from "node:test";
import assert from "node:assert/strict";
import { inferGenreLocal } from "../src/engine/artistLookup.js";

test("cover credit resolves to the PERFORMER (first-billed), not the covered artist", () => {
  const result = inferGenreLocal("Billie Eilish cover Michael Jackson - Bad (Acoustic)");
  assert.equal(result, "pop", "Billie Eilish is singing; the old code returned r&b from Michael Jackson, the longer matching key");
});

test("cover credit: performer already correct by coincidence (longest-match), now correct by rule instead", () => {
  const result = inferGenreLocal("Demi Lovato cover Lil Wayne - How To Love");
  assert.equal(result, "pop", "Demi Lovato's name happened to out-length Lil Wayne's before; now it resolves because she's first-billed, not because her name is longer");
});

test("cover credit: performer not in the map at all - honest silence, not the covered artist's genre", () => {
  const result = inferGenreLocal("Boyce Avenue cover Adele - Rolling In The Deep");
  assert.equal(result, "", "Boyce Avenue isn't a mapped artist; the old code leaked Adele's pop genre onto Boyce Avenue's own performance");
});

test("multi-artist cover credits still resolve to the first-billed performer, never a later name", () => {
  assert.equal(inferGenreLocal("Postmodern Jukebox & Ariana Savalas cover Blackstreet - No Diggity"), "", "Postmodern Jukebox is first-billed and isn't in the map - must not fall through to Blackstreet");
  assert.equal(inferGenreLocal("Cold War Kids & Bishop Briggs cover Rihanna - Love On The Brain"), "", "Cold War Kids is first-billed and isn't in the map - must not fall through to Rihanna");
  assert.equal(inferGenreLocal("Danielle Bradbery cover Great Big World - Say Something (Acoustic)"), "", "Danielle Bradbery is first-billed and isn't in the map - must not fall through to Great Big World");
});

test("collateral damage guarded: a real act whose own name starts with the word 'cover' is not shattered", () => {
  const result = inferGenreLocal("Cover Girls - Show Me (Extended)");
  assert.equal(result, "", "Cover Girls is a real single act (no second artist at all) - splitting on 'cover' here would produce an empty first segment and 'girls', which is wrong");
});

test("collateral damage guarded: 'Cover Drive' as a real second artist's band name still splits correctly on the earlier '&'/'ft' delimiter, not on 'cover' inside its own name", () => {
  const result = inferGenreLocal("Far East Movement ft Cover Drive - Turn Up The Love (Clean) (John Cha Extend)");
  assert.equal(result, "", "Far East Movement is first-billed and isn't in the map - the word 'cover' inside the second artist's own name ('Cover Drive') must never be reached");
});
