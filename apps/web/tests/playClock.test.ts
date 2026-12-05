import { test } from "node:test";
import assert from "node:assert/strict";
import { runPlaySeconds, passPlaySeconds, sackPlaySeconds, scramblePlaySeconds, elapsedPlaySeconds } from "../src/components/league/gameplay/engine/playClock.ts";
import { logPlayToDB } from "../src/components/league/gameplay/engine/playLogger.ts";
import type { LeagueGame } from "../src/components/league/types.ts";
test("play length uses game-clock seconds across normal plays, quarters, halftime and overtime", () => {
  const cases: [unknown, unknown, unknown, unknown, number | null][] = [
    [1, 900, 1, 892.5, 7.5],
    [1, "15:00", 1, "14:55", 5],
    [1, 3, 2, 900, 3],
    [2, 1.5, 3, 900, 1.5],
    [4, 2, 5, 900, 2],
    [5, 4, 6, 900, 4],
    [4, 5, "FINAL", 0, 5],
    [5, 855, "FINAL", 850, 5],
    ["OT", 20, "2OT", 900, 20],
    [2, 900, 2, 900, 0],
    [1, 900, 1, null, null],
    [1, 900, 1, 901, null],
    [1, 10, 1, 20, null],
    [1, 10, 3, 900, null],
    ["PREGAME", 900, 1, 900, null],
  ];
  for (const [period, seconds, nextPeriod, nextSeconds, expected] of cases)
    assert.equal(
      elapsedPlaySeconds(
        { period, seconds },
        { period: nextPeriod, seconds: nextSeconds },
      ),
      expected,
    );
});
test("every logged play has its actual clock length and explicit non-pass defaults", () => {
  const before = {
    GameId: 1,
    Home: "H",
    Away: "A",
    Qtr: 2,
    Time: 2,
    Possession: "Home",
    Down: 1,
    Distance: 10,
    BallOn: 25,
    HomeScore: 0,
    AwayScore: 0,
  } as LeagueGame;
  const play = logPlayToDB(
    before,
    { ...before, Qtr: 3, Time: 900 },
    "Run",
    "Runner",
    "",
    4,
    "Tackler",
    "Normal",
    0,
  );
  assert.equal(play.playLength, 2);
  assert.equal(play.blitz, false);
  assert.equal(play.qbHits, 0);
  assert.equal(play.qbPressures, 0);
  assert.equal(play.coveringDefender, null);
  assert.equal(play.timeUntilThrow, null);
});

// These checks use independent, hand-calculated examples rather than simulation RNG.
test("active play formulas account for movement, moves, flight and decision time", () => {
  assert.equal(runPlaySeconds(12, 60, 2, 1, () => 0), 7);
  assert.equal(runPlaySeconds(-12, 120, 0, 0, () => .999), 5);
  assert.equal(passPlaySeconds(2.5, 30, 12, 60), 6.5);
  assert.equal(passPlaySeconds(1.5, 15, 0, 90), 2.5);
  assert.equal(passPlaySeconds(1, -3, 0, 60), .8);
  assert.equal(sackPlaySeconds(2.5, () => 0), 5.5);
  assert.equal(sackPlaySeconds(2.5, () => .999), 8.5);
  assert.equal(scramblePlaySeconds(2.5, 12, 60, 1, 1), 7.5);
  assert.equal(runPlaySeconds(6, 0, 0, 0, () => 0), 3.2);
});

test("fractional time survives subsequent snaps and runoff consumes the final fraction", async () => {
  const { advanceQuarter } = await import("../src/components/league/gameplay/engine/utils.ts");
  const { preparePlayClock } = await import("../src/components/league/gameplay/engine/clockManagement.ts");
  const initial = { GameId: 1, Home: "H", Away: "A", Qtr: 1, Time: 100.75,
    Possession: "Home", HomeScore: 7, AwayScore: 0, ClockRunning: true } as LeagueGame;
  const first = advanceQuarter(initial, 2.25);
  assert.equal(first.time, 98.5);
  assert.equal(advanceQuarter({ ...initial, Time: first.time }, 1.25).time, 97.25);
  const prepared = preparePlayClock({ ...initial, Time: .5 }, "Chew Clock", "pass", { historyLength: 0 }, () => 0);
  assert.equal(prepared.seconds, .5);
  assert.equal(prepared.play?.playLength, .5);
  assert.equal(prepared.game.Qtr, 2);
  assert.equal(prepared.game.Time, 900);
});
