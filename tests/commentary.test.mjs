import test from "node:test";
import assert from "node:assert/strict";
import { standardPlan } from "../src/lib/arcade/arcade.ts";
import { createGame } from "../src/lib/arcade/arcade-runtime.ts";
import { detectMoment, progressOf } from "../src/lib/arcade/commentary.ts";

const lotus = () => createGame("lotus", "normal", standardPlan("lotus"), false, 7);
const with_ = (state, change) => ({ ...state, ...change });

test("moments are derived from what changed in the engine, most important first", () => {
  const s = lotus();
  assert.equal(detectMoment(s, s), null);
  assert.equal(detectMoment(s, with_(s, { hits: 1 })).kind, "hit");
  assert.equal(detectMoment(s, with_(s, { hits: 1 })).speaker, "rival");
  assert.equal(detectMoment(s, with_(s, { misses: 1 })).kind, "miss");
  assert.equal(detectMoment(s, with_(s, { done: true, won: true, hits: 1 })).kind, "win");
  assert.equal(detectMoment(s, with_(s, { done: true, won: false })).kind, "loss");
  assert.equal(detectMoment(with_(s, { combo: 2 }), with_(s, { combo: 3 })).kind, "streak");
  assert.equal(detectMoment(with_(s, { combo: 3 }), with_(s, { combo: 4 })), null);
  assert.equal(detectMoment(s, with_(s, { score: 125 })).kind, "score");
  assert.equal(detectMoment(s, with_(s, { score: 125 })).speaker, "bard");
  // Rescuing the first of three sailors crosses the quarter mark.
  assert.equal(detectMoment(s, with_(s, { rescued: 1 })).kind, "progress");
});

test("progress is the engine's own share of the goal, capped at whole", () => {
  assert.equal(progressOf(lotus()), 0);
  assert.equal(progressOf(with_(lotus(), { rescued: 2 })), 2 / 3);
  assert.equal(progressOf(with_(lotus(), { rescued: 9 })), 1);
});
