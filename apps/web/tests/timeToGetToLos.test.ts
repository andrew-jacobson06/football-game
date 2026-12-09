import { calculateHurryUpRunoff } from "../src/components/league/gameplay/engine/qbReadTiming.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { timeToGetToLos, type OffenseResetContext } from "../src/components/league/gameplay/engine/timeToGetToLos.ts";
import { preparePlayClock } from "../src/components/league/gameplay/engine/clockManagement.ts";
import type { LeagueGame } from "../src/components/league/types.ts";

const game = { GameId: 1, Home: "H", Away: "A", Possession: "Home", Qtr: 1, Time: 100,
  ClockRunning: true, HomeScore: 0, AwayScore: 0 } as LeagueGame;
const players = [{ name: "QB", speed: 80 }, { name: "OL", speed: 40 }, { name: "Bench", speed: 1 }];
const lastPlay = { yards: 20, possession: "Home", offensivePlayers: ["QB", "OL"] };
const context: OffenseResetContext = { game, players, lastPlay, clockMode: "Normal", nextPlayType: "pass" };

test("LOS reset uses inclusive 4–7 roll, absolute yards, and slowest on-field speed only", () => {
  assert.equal(timeToGetToLos(context, () => 0), 2);
  assert.equal(timeToGetToLos(context, () => .999), 3.5);
  assert.equal(timeToGetToLos({ ...context, lastPlay: { ...lastPlay, yards: -20 } }, () => .5), 3);
  // Current personnel changes must not replace the offense that just ran the snap.
  assert.equal(timeToGetToLos({ ...context, formation: { C: "Bench" } }, () => 0), 2);
});

test("legacy saved animations and current formation supply on-field names without using the roster", () => {
  const animation = { players: [{ name: "OL", unit: "offense" }, { name: "Bench", unit: "defense" }] };
  assert.equal(timeToGetToLos({ ...context, lastPlay: { yards: 20, animation } }, () => 0), 2);
  assert.equal(timeToGetToLos({ ...context, lastPlay: { yards: 20 }, formation: { QB: "QB", C: "OL" } }, () => 0), 2);
  const noRoll = () => { throw new Error("No reset roll expected"); };
  assert.equal(timeToGetToLos({ ...context, lastPlay: { yards: 20 } }, noRoll), 0);
  assert.equal(timeToGetToLos({ ...context, lastPlay: { ...lastPlay, yards: 0 } }, noRoll), 0);
  assert.equal(timeToGetToLos({ ...context, lastPlay: { ...lastPlay, possession: "Away" } }, noRoll), 0);
});

test("LOS reset and tempo charge once, obey stopped clock and share the period cap", () => {
  const ctx = { players, historyLength: 1 };
  for (const [mode, tempo] of [["Normal", 24], ["No Huddle", 10], ["Hurry Up", calculateHurryUpRunoff(50).min], ["Chew Clock", 38]] as const) {
    const result = preparePlayClock(game, mode, "field-goal", ctx, () => 0, { lastPlay });
    assert.equal(result.timeToGetToLos, 2);
    assert.equal(result.betweenPlayRunoff, tempo);
    assert.equal(result.game.Time, 100 - tempo - 2);
    assert.ok(Math.abs(Number(result.play?.playLength)-(tempo+2))<1e-8);
    assert.equal(result.play?.timeToGetToLos, 2);
    const noRoll = () => { throw new Error("Repeated or stopped runoff"); };
    assert.equal(preparePlayClock(result.game, mode, "punt", ctx, noRoll, { lastPlay }).seconds, 0);
    assert.equal(preparePlayClock({ ...game, ClockRunning: false }, mode, "pass", ctx, noRoll, { lastPlay }).seconds, 0);
    assert.equal(preparePlayClock({ ...game, PendingConversion: {} as any }, mode, "run", ctx, noRoll, { lastPlay }).seconds, 0);
  }
  const capped = preparePlayClock({ ...game, Time: 1.5 }, "Chew Clock", "pass", ctx, () => 0, { lastPlay });
  assert.equal(capped.seconds, 1.5);
  assert.equal(capped.timeToGetToLos, 1.5);
  assert.equal(capped.betweenPlayRunoff, 0);
  assert.equal(capped.game.Qtr, 2);
  assert.equal(capped.game.Time, 900);
});
