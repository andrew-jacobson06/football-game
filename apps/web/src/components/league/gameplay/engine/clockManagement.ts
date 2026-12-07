import type { LeagueGame } from "../../types";
import { betweenPlaySeconds, clockStateAfterPlay } from "../../clockRules";
import { resolveOvertime } from "../../overtime";
import { logPlayToDB } from "./playLogger";
import { parseGameClockSeconds } from "./playClock";
import { timeToGetToLos, type OffenseResetContext } from "./timeToGetToLos";
import { advanceQuarter, applyHalftimeRules } from "./utils";
import type { ClockMode, EngineContext } from "./types";

export function preparePlayClock(game: LeagueGame, mode: ClockMode, playType: string, ctx: Pick<EngineContext, "historyLength"> & Partial<Pick<EngineContext, "players">>, random: () => number = Math.random, reset: Pick<OffenseResetContext, "lastPlay" | "formation"> = {}) {
  const shouldRunClock = game.ClockRunning && !game.PreparedPlay && !game.PendingConversion;
  // Reset and tempo are separate components of a single pre-snap charge.
  const resetSeconds = shouldRunClock ? timeToGetToLos({ game, clockMode: mode, nextPlayType: playType, players: ctx.players, ...reset }, random) : 0;
  const tempoSeconds = shouldRunClock ? betweenPlaySeconds(mode, random) : 0;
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
    { clockMode: mode, description: `${mode}: between-play clock runoff`, isClockRunoff: true, timeToGetToLos: chargedResetSeconds, betweenPlayRunoff: chargedTempoSeconds }) : undefined;
  return { game: updated, play, seconds, timeToGetToLos: chargedResetSeconds, betweenPlayRunoff: chargedTempoSeconds };
}
