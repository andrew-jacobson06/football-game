import { calculateHurryUpRunoff, sampleReadInterval } from "../src/components/league/gameplay/engine/qbReadTiming.ts";
import { kickingSettings, testKicker } from "./helpers/kicking.js";
import test from "node:test";
import assert from "node:assert/strict";
import { betweenPlaySeconds, clockStateAfterPlay, personnelRestrictions } from "../src/components/league/clockRules.ts";
import { preparePlayClock } from "../src/components/league/gameplay/engine/clockManagement.ts";
import { clockRunoff, applyHalftimeRules } from "../src/components/league/gameplay/engine/utils.ts";
import { handleTimeout, kneel, kickFG, punt } from "../src/components/league/gameplay/engine/specialTeamsEngine.ts";
import { gameAfterToss } from "../src/components/league/gameStart.ts";
import { prepareOvertime } from "../src/components/league/overtime.ts";
import { groupPlaysByDrive } from "../src/components/league/driveSummary.ts";
import type { LeagueGame } from "../src/components/league/types.ts";
import type { ClockMode, EngineContext } from "../src/components/league/gameplay/engine/types.ts";
const game: LeagueGame = { GameId: 1, Home: "POR", Away: "CLT", Qtr: 1, Time: 100, HomeScore: 7, AwayScore: 0,
  Possession: "Home", OpeningPossession: "Home", Down: 1, Distance: 10, BallOn: 40, ClockRunning: true, ClockMode: "Normal", HomeTimeouts: 3, AwayTimeouts: 1 };
const ctx = { historyLength: 1, players: [testKicker("POR"),testKicker("CLT")], settings: {kicking:kickingSettings} } as unknown as EngineContext;

test("four tempo runoff ranges are separate from active snap time", () => {
  for (const [mode, min, max] of [["Normal", 24, 38], ["No Huddle", 10, 24], ["Chew Clock", 38, 40]] as const) {
    assert.equal(betweenPlaySeconds(mode, () => 0), min);
    assert.equal(betweenPlaySeconds(mode, () => .999), max);
    assert.equal(clockRunoff(mode, 5), 5);
  }
});
test("Hurry Up replaces its old fixed range with the QB Poise curve",()=>{
  assert.equal(betweenPlaySeconds("Hurry Up",()=>0,80),calculateHurryUpRunoff(80).min);
  assert.equal(betweenPlaySeconds("Hurry Up",()=>1,80),calculateHurryUpRunoff(80).max);
  assert.equal(betweenPlaySeconds("Hurry Up",()=>.5),sampleReadInterval(calculateHurryUpRunoff(50),()=>.5));
});
test("first selection charges once; changing plays or reloading never rolls again", () => {
  const prepared = preparePlayClock(game, "Normal", "pass", ctx, () => 0);
  assert.equal(prepared.game.Time, 76);
  assert.equal(prepared.play!.playLength, 24);
  assert.equal(prepared.timeToGetToLos + prepared.betweenPlayRunoff, prepared.seconds);
  assert.equal(prepared.play!.timeToGetToLos, prepared.timeToGetToLos);
  assert.equal(prepared.play!.betweenPlayRunoff, prepared.betweenPlayRunoff);
  assert.equal(prepared.play!.playtype, "Clock Runoff");
  assert.equal(prepared.game.PreparedPlay, "pass");
  const changed = preparePlayClock(JSON.parse(JSON.stringify(prepared.game)), "Normal", "field-goal", ctx, () => { throw new Error("Extra runoff"); });
  assert.equal(changed.game.Time, 76);
  assert.equal(changed.game.PreparedPlay, "field-goal");
  assert.equal(changed.play, undefined);
});
test("stopped clocks and conversions do not roll or deduct between-play time", () => {
  const stopped = preparePlayClock({ ...game, ClockRunning: false }, "Chew Clock", "run", ctx, () => { throw new Error("Stopped clock rolled"); });
  assert.equal(stopped.game.Time, 100);
  assert.equal(stopped.play, undefined);
  const pending = { team: "Home", choice: "two", resume: game } as const;
  assert.equal(preparePlayClock({ ...game, PendingConversion: pending }, "Normal", "pass", ctx).game.Time, 100);
});
test("runoff can end quarters, halftime or regulation without a snap", () => {
  for (const qtr of [1, 2, 4]) {
    const prepared = preparePlayClock({ ...game, Qtr: qtr, Time: 3, HomeTimeouts: 0, AwayTimeouts: 0 }, "Chew Clock", "pass", ctx, () => .999);
    assert.equal(prepared.seconds, 3);
    assert.equal(prepared.play!.playLength, 3);
    assert.equal(prepared.game.PreparedPlay, null);
    assert.equal(prepared.game.ClockRunning, false);
    assert.equal(prepared.game.ClockMode, qtr === 2 ? "Normal" : "Chew Clock");
    assert.equal(prepared.game.Qtr, qtr === 4 ? "FINAL" : qtr + 1);
    if (qtr === 2) {
      assert.equal(prepared.game.Possession, "Away");
      assert.deepEqual([prepared.game.HomeTimeouts, prepared.game.AwayTimeouts], [3, 3]);
    }
  }
  const overtime = preparePlayClock({ ...game, Qtr: 4, Time: 3, AwayScore: 7 }, "Normal", "run", ctx, () => 0).game;
  assert.equal(overtime.Qtr, 5);
  assert.deepEqual([overtime.HomeTimeouts, overtime.AwayTimeouts], [1, 1]);
});
test("dead-ball results stop the clock, inbounds plays restart it, and possession changes reset tempo", () => {
  for (const result of ["Incomplete", "Interception", "Touchdown", "Safety", "TO on Downs", "Fumble"])
    assert.equal(clockStateAfterPlay(game, game, "Pass", result).ClockRunning, false);
  for (const type of ["Run", "Pass", "Kneel"])
    assert.equal(clockStateAfterPlay(game, { ...game, PreparedPlay: "run" }, type, "Normal").ClockRunning, true);
  const changed = clockStateAfterPlay({ ...game, ClockMode: "Hurry Up" }, { ...game, Possession: "Away", ClockMode: "Hurry Up" }, "Pass", "Interception");
  assert.equal(changed.ClockMode, "Normal");
  assert.equal(changed.PreparedPlay, null);
});
test("either team can call an untimed timeout, preventing runoff without allowing negative counts", () => {
  const called = handleTimeout({ ...game, PreparedPlay: "pass" }, ctx, "Away");
  assert.deepEqual([called.game.HomeTimeouts, called.game.AwayTimeouts, called.game.Time], [3, 0, 100]);
  assert.equal(called.game.ClockRunning, false);
  assert.equal(called.game.PreparedPlay, "pass");
  assert.equal(called.play.playLength, 0);
  assert.equal(called.play.player, "Away");
  assert.throws(() => handleTimeout(called.game, ctx, "Away"), /No timeouts/);
  assert.equal(preparePlayClock(called.game, "Normal", "run", ctx, () => { throw new Error("Timeout runoff"); }).game.Time, 100);
});
test("halftime gives three timeouts and each overtime and toss gives one", () => {
  const half = applyHalftimeRules({ ...game, Qtr: 2 }, { ...game, Qtr: 3, HomeTimeouts: 0, AwayTimeouts: 0 });
  assert.deepEqual([half.HomeTimeouts, half.AwayTimeouts], [3, 3]);
  for (const period of [1, 2, 3]) {
    const overtime = prepareOvertime({ ...game, HomeScore: 7, AwayScore: 7 }, period);
    assert.deepEqual([overtime.HomeTimeouts, overtime.AwayTimeouts], [1, 1]);
    const tossed = gameAfterToss(overtime, "Heads", "Heads", "receive");
    assert.deepEqual([tossed.HomeTimeouts, tossed.AwayTimeouts], [1, 1]);
  }
});
test("Hurry Up freezes personnel, No Huddle permits positioning, and timeout/snap unlocks both", () => {
  assert.deepEqual(personnelRestrictions("Hurry Up", true), { positioningLocked: true, substitutionsLocked: true });
  assert.deepEqual(personnelRestrictions("No Huddle", true), { positioningLocked: false, substitutionsLocked: true });
  for (const mode of ["Normal", "No Huddle", "Hurry Up", "Chew Clock"] as ClockMode[])
    assert.deepEqual(personnelRestrictions(mode, false), { positioningLocked: false, substitutionsLocked: false });
});
test("runoff contributes to possession time but not drive snap count or yards", () => {
  const prior = { playid: "snap", playtype: "Run", result: "Normal", possession: "Home", qtr: 1, time: 105, ballon: 30, newballon: 40, yards: 10 };
  const prepared = preparePlayClock(game, "Normal", "pass", ctx, () => 0);
  const [drive] = groupPlaysByDrive([prior, prepared.play!], prepared.game);
  assert.equal(drive.playsCount, 1);
  assert.equal(drive.yards, 10);
  assert.equal(drive.duration, 29);
  assert.equal(kneel(game, ctx, { clockMode: "Chew Clock" }).game.Time, 98);
});


test("punt and field-goal selections consume exactly the same pre-snap runoff as run/pass selections", () => {
  for (const mode of ["Normal", "No Huddle", "Hurry Up", "Chew Clock"] as ClockMode[]) {
    const prepared = ["run", "pass", "punt", "field-goal"].map(type => preparePlayClock(
      { ...game, Down: 4, Distance: 6 }, mode, type, ctx, () => .5));
    for (const result of prepared) {
      assert.equal(result.game.Time, prepared[0].game.Time);
      assert.equal(result.play!.playtype, "Clock Runoff");
      assert.ok(Math.abs(Number(result.play!.playLength)-betweenPlaySeconds(mode, () => .5))<1e-8);
      assert.equal(result.game.ClockRunning, true);
    }
  }
});

test("kicks apply runoff before the snap and then consume only kick time", t => {
  t.mock.method(Math, "random", () => .5);
  for (const [type, execute] of [["punt", punt], ["field-goal", kickFG]] as const) {
    const prepared = preparePlayClock({ ...game, Down: 4, BallOn: 70 }, "Normal", type, ctx, () => 0);
    assert.equal(prepared.game.Time, 76);
    assert.equal(prepared.game.PreparedPlay, type);
    assert.equal(prepared.game.Possession, "Home");
    assert.equal(prepared.game.HomeScore, 7);
    const kicked = execute(prepared.game, ctx);
    assert.equal(kicked.game.Time, 76 - (type === "punt" ? 7 : 6));
    assert.equal(kicked.play.playLength, type === "punt" ? 7 : 6);
    assert.equal(kicked.game.Possession, "Away");
    assert.equal(kicked.game.PreparedPlay, null);
  }
});

test("kick selection preserves clock-stopping rules and cannot kick after pre-snap time expires", () => {
  for (const type of ["punt", "field-goal"]) {
    const stopped = preparePlayClock({ ...game, ClockRunning: false }, "Normal", type, ctx, () => { throw new Error("Stopped clock must not roll"); });
    assert.equal(stopped.game.Time, 100);
    const expired = preparePlayClock({ ...game, Qtr: 4, Time: 1 }, "Normal", type, ctx, () => 0);
    assert.equal(expired.game.Qtr, "FINAL");
    assert.equal(expired.game.PreparedPlay, null);
    assert.equal(expired.game.HomeScore, game.HomeScore);
    assert.equal(expired.game.Possession, "Home");
  }
});

test("next runoff uses the newly selected mode after a Normal snap, including animation-time changes", async () => {
  const { clockModeForNextPlay } = await import("../src/components/league/clockRules.ts");
  const completed = { ...game, ClockMode: "Normal" as const, Time: 95, ClockRunning: true };
  const mode = clockModeForNextPlay(game, completed, "Hurry Up");
  assert.equal(mode, "Hurry Up");
  const prepared = preparePlayClock(completed, mode, "pass", ctx, () => 0);
  assert.equal(prepared.betweenPlayRunoff, calculateHurryUpRunoff(50).min);
  assert.equal(prepared.game.Time,95-calculateHurryUpRunoff(50).min);
  assert.equal(prepared.play?.clockMode, "Hurry Up");
  assert.equal(clockModeForNextPlay(game, { ...completed, Possession: "Away", ClockMode: "Normal" }, "Hurry Up"), "Normal");
});
