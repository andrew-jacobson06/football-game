import { buildKickAnimation, resolveKick } from "./kickAnimation";
import { kickChance, kickingName, selectKicker } from "./kicking";
import { finishConversion } from "./conversions";
import { logPlayToDB } from "./playLogger";
import type { LeagueGame } from "../../types";
import type { EngineContext, PlayCallOptions } from "./types";
import {
  advanceQuarter,
  applyHalftimeRules,
  kickoffSpot,
  n,
  nextDownDistance,
  randomInt,
  switchPoss,
} from "./utils";
import { buildResult } from "./playLogger";

/** These simplified plays do not currently run either turnover check. */
function logSkippedTurnoverChecks(game: LeagueGame, reason: string) {
  for (const check of ["Interception", "Fumble"])
    console.log(`[${check}] Checks skipped`, {
      gameId: game.GameId,
      checked: false,
      roll: null,
      reason,
    });
}

export function punt(game: LeagueGame, ctx: EngineContext) {
  logSkippedTurnoverChecks(game, "punt");
  const yards = 40;
  const ball = Math.max(
    1,
    Math.min(
      99,
      game.Possession === "Home"
        ? n(game.BallOn) + yards
        : n(game.BallOn) - yards,
    ),
  );
  const possession = switchPoss(game);
  const clock = advanceQuarter(game, randomInt(5, 8));
  const updated = applyHalftimeRules(game, {
    ...game,
    Qtr: clock.qtr,
    Time: clock.time,
    Down: 1,
    Distance: 10,
    BallOn: ball,
    Previous: game.BallOn,
    DriveStart: ball,
    Possession: possession,
  });
  return buildResult(
    game,
    updated,
    "Punt",
    game.Possession,
    "",
    yards,
    "",
    "Punt",
    ctx.historyLength,
  );
}
export function kickFG(game: LeagueGame, ctx: EngineContext, rng = Math.random) {
  if (game.PendingConversion) return kickExtraPoint(game, ctx, rng);
  logSkippedTurnoverChecks(game, "field-goal");
  const kicker = selectKicker(game,ctx.players);
  const attempt = kickChance(game,kicker,ctx.settings.kicking);
  const roll = rng(), resolved = resolveKick(roll,attempt.makeChance,rng()), {good} = resolved;
  const scoring = game.Possession;
  const possession = switchPoss(game), clock = advanceQuarter(game,randomInt(3,8));
  const spot = kickoffSpot(possession);
  const updated = applyHalftimeRules(game, {
    ...game,
    HomeScore: n(game.HomeScore)+(good && scoring === "Home" ? 3 : 0),
    AwayScore: n(game.AwayScore)+(good && scoring === "Away" ? 3 : 0),
    Qtr: clock.qtr, Time: clock.time, Down: 1, Distance: 10,
    BallOn: spot, Previous: game.BallOn, DriveStart: spot, Possession: possession,
  });
  return buildResult(game,updated,"Field Goal",kickingName(kicker),"",0,"",good ? "Kick FG" : "Missed FG",ctx.historyLength,
    { kicking: {...attempt,roll,...resolved}, animation:buildKickAnimation(game,ctx,{...attempt,roll,...resolved}) });
}
/** An untimed PAT uses the same kicking model as a 27-yard field goal, without clutch. */
export function kickExtraPoint(game: LeagueGame, ctx: EngineContext, rng = Math.random) {
  if (!game.PendingConversion) throw new Error("No touchdown is awaiting a try.");
  const kicker = selectKicker(game,ctx.players), name = kickingName(kicker);
  const attempt = kickChance(game,kicker,ctx.settings.kicking,true);
  const roll = rng(), resolved = resolveKick(roll,attempt.makeChance,rng()), {good} = resolved;
  const updated = finishConversion({...game, PendingConversion: {...game.PendingConversion,choice:"choose"}},good);
  const play = logPlayToDB(game,updated,"Extra Point",name,"",0,"",good ? "Kick XP" : "Missed XP",ctx.historyLength,{
    isConversion:true, conversionType:"xp", touchdownPlayId:game.PendingConversion.touchdownPlayId,
    time:"xp", qtr:game.PendingConversion.quarter ?? game.Qtr, playLength:0, down:null, distance:null, isComplete:false,
    kicking:{...attempt,roll,...resolved}, animation:buildKickAnimation(game,ctx,{...attempt,roll,...resolved},true),
  });
  return {game:updated,play,text:`${name || "Team"} PAT is ${good ? "GOOD" : "NO GOOD"}`};
}
/** Selecting a two-point try enables the normal single-snap run/pass controls. */
export function goForTwo(game: LeagueGame, _ctx: EngineContext) {
  void _ctx;
  if (!game.PendingConversion)
    throw new Error("No touchdown is awaiting a try.");
  return {
    ...game,
    BallOn: game.PendingConversion.team === "Home" ? 98 : 2,
    Down: 1,
    Distance: 2,
    PendingConversion: { ...game.PendingConversion, choice: "two" as const },
  };
}
export function handleTimeout(game: LeagueGame, ctx: EngineContext, side: "Home" | "Away" = game.Possession === "Home" ? "Home" : "Away") {
  logSkippedTurnoverChecks(game, "timeout");
  const key = side === "Home" ? "HomeTimeouts" : "AwayTimeouts";
  const current = Number(
    (game as unknown as Record<string, unknown>)[key] ?? 3,
  );
  if (current <= 0) throw new Error("No timeouts remaining.");
  const updated = { ...game, [key]: current - 1, ClockRunning: false };
  return buildResult(
    game,
    updated,
    "Timeout",
    side,
    "",
    0,
    "",
    "Timeout",
    ctx.historyLength,
  );
}
export function spikeBall(game: LeagueGame, ctx: EngineContext) {
  logSkippedTurnoverChecks(game, "spike");
  const clock = advanceQuarter(game, 1);
  const next = nextDownDistance(game, 0);
  const updated = applyHalftimeRules(game, {
    ...game,
    Qtr: clock.qtr,
    Time: clock.time,
    Down: next.down,
    Distance: next.distance,
    Possession: next.turnover ? switchPoss(game) : game.Possession,
  });
  return buildResult(
    game,
    updated,
    "Spike",
    game.Possession,
    "",
    0,
    "",
    next.turnover ? "TO on Downs" : "Incomplete",
    ctx.historyLength,
  );
}
export function kneel(
  game: LeagueGame,
  ctx: EngineContext,
  options: PlayCallOptions = {},
) {
  logSkippedTurnoverChecks(game, "kneel");
  void options;
  const clock = advanceQuarter(game, 2);
  const ball =
    game.Possession === "Home" ? n(game.BallOn) - 1 : n(game.BallOn) + 1;
  const next = nextDownDistance(game, -1, ball);
  const updated = applyHalftimeRules(game, {
    ...game,
    HomeScore:
      n(game.HomeScore) + (next.safety && game.Possession === "Away" ? 2 : 0),
    AwayScore:
      n(game.AwayScore) + (next.safety && game.Possession === "Home" ? 2 : 0),
    Qtr: clock.qtr,
    Time: clock.time,
    Down: next.down,
    Distance: next.distance,
    BallOn: next.ballOn,
    Possession: next.turnover ? switchPoss(game) : game.Possession,
  });
  return buildResult(
    game,
    updated,
    "Kneel",
    game.Possession,
    "",
    -1,
    "",
    next.safety ? "Safety" : next.turnover ? "TO on Downs" : "Kneel",
    ctx.historyLength,
  );
}
