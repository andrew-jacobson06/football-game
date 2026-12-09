import type { LeagueGame } from "../../types";
import { betweenPlaySeconds, clockStateAfterPlay } from "../../clockRules";
import { resolveOvertime } from "../../overtime";
import { logPlayToDB } from "./playLogger";
import { parseGameClockSeconds } from "./playClock";
import { timeToGetToLos, type OffenseResetContext } from "./timeToGetToLos";
import { calculateHurryUpRunoff } from "./qbReadTiming";
import { applyFatigueToTrait } from "./fatigueEngine";
import { playerName } from "./utils";
import { advanceQuarter, applyHalftimeRules } from "./utils";
import type { ClockMode, EngineContext } from "./types";

export function preparePlayClock(game: LeagueGame, mode: ClockMode, playType: string, ctx: Pick<EngineContext, "historyLength"> & Partial<Pick<EngineContext, "players">>, random: () => number = Math.random, reset: Pick<OffenseResetContext, "lastPlay" | "formation"> = {}) {
  const shouldRunClock = game.ClockRunning && !game.PreparedPlay && !game.PendingConversion;
  // Reset and tempo are separate components of a single pre-snap charge.
  const resetSeconds = shouldRunClock ? timeToGetToLos({ game, clockMode: mode, nextPlayType: playType, players: ctx.players, ...reset }, random) : 0;
  let hurryUpTiming: {quarterback:string|null;poise:number;min:number;max:number;sampledSeconds?:number}|undefined;
  if (shouldRunClock && mode === "Hurry Up") {
    const team=game.Possession==="Home"?game.Home:game.Away;
    const offense=(ctx.players??[]).filter(player=>!String(player.team??player.Team??"")||String(player.team??player.Team)===String(team));
    const animation=reset.lastPlay?.animation as {players?:{name?:string;unit?:string;role?:string;position?:string}[]}|undefined;
    const recordedQB=animation?.players?.find(player=>player.unit==="offense"&&(player.role==="QB"||player.position==="QB"))?.name;
    const previousPasser=String(reset.lastPlay?.playtype??reset.lastPlay?.PlayType??"")==="Pass"?String(reset.lastPlay?.player??reset.lastPlay?.Player??""):undefined;
    const find=(name:string|undefined)=>name?offense.find(player=>playerName(player)===name):undefined;
    const quarterback=find(reset.formation?.QB)??find(recordedQB)??find(previousPasser)??offense.find(player=>String(player.position??player.Pos??"").toUpperCase()==="QB");
    const rawPoise=quarterback?.poise??quarterback?.Poise;
    const poise=applyFatigueToTrait(quarterback,"poise",rawPoise==null||rawPoise===""?50:Number(rawPoise));
    hurryUpTiming={quarterback:quarterback?playerName(quarterback):null,poise,...calculateHurryUpRunoff(poise)};
  }
  const tempoSeconds = shouldRunClock ? betweenPlaySeconds(mode, random, hurryUpTiming?.poise) : 0;
  if(hurryUpTiming) hurryUpTiming.sampledSeconds=tempoSeconds;
  const seconds = Math.min(parseGameClockSeconds(game.Time) ?? 0, resetSeconds + tempoSeconds);
  const chargedResetSeconds = Math.min(seconds, resetSeconds);
  const chargedTempoSeconds = seconds - chargedResetSeconds;
  const clock = seconds ? advanceQuarter(game, seconds) : { qtr: game.Qtr, time: game.Time };
  let updated: LeagueGame = applyHalftimeRules(game, { ...game, Qtr: clock.qtr, Time: clock.time, ClockMode: mode });
  updated = resolveOvertime(game, updated, "Clock Runoff");
  const samePeriod = String(updated.Qtr) === String(game.Qtr);
  updated = clockStateAfterPlay(game, updated, "Clock Runoff", "Clock Runoff");
  updated.PreparedPlay = samePeriod && updated.Possession === game.Possession && !/^(FINAL|F)$/i.test(String(updated.Qtr)) ? playType : null;
  const play = seconds ? logPlayToDB(game, updated, "Clock Runoff", game.Possession, "", 0, "", "Clock Runoff", ctx.historyLength ?? 0,
    { clockMode: mode, description: `${mode}: between-play clock runoff`, isClockRunoff: true, timeToGetToLos: chargedResetSeconds, betweenPlayRunoff: chargedTempoSeconds, ...(hurryUpTiming?{hurryUpTiming}:{} ) }) : undefined;
  return { game: updated, play, seconds, timeToGetToLos: chargedResetSeconds, betweenPlayRunoff: chargedTempoSeconds, hurryUpTiming };
}
