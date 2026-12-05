import type { LeagueGame } from "../../types";
import { betweenPlaySeconds, clockStateAfterPlay } from "../../clockRules";
import { resolveOvertime } from "../../overtime";
import { logPlayToDB } from "./playLogger";
import { parseGameClockSeconds } from "./playClock";
import { advanceQuarter, applyHalftimeRules } from "./utils";
import type { ClockMode, EngineContext } from "./types";

export function preparePlayClock(game: LeagueGame, mode: ClockMode, playType: string, ctx: Pick<EngineContext, "historyLength">, random: () => number = Math.random) {
  const seconds = game.ClockRunning && !game.PreparedPlay && !game.PendingConversion ? Math.min(parseGameClockSeconds(game.Time) ?? 0, betweenPlaySeconds(mode, random)) : 0;
  const clock = seconds ? advanceQuarter(game, seconds) : { qtr: game.Qtr, time: game.Time };
  let updated: LeagueGame = applyHalftimeRules(game, { ...game, Qtr: clock.qtr, Time: clock.time, ClockMode: mode });
  updated = resolveOvertime(game, updated, "Clock Runoff");
  const samePeriod = String(updated.Qtr) === String(game.Qtr);
  updated = clockStateAfterPlay(game, updated, "Clock Runoff", "Clock Runoff");
  updated.PreparedPlay = samePeriod && updated.Possession === game.Possession && !/^(FINAL|F)$/i.test(String(updated.Qtr)) ? playType : null;
  const play = seconds ? logPlayToDB(game, updated, "Clock Runoff", game.Possession, "", 0, "", "Clock Runoff", ctx.historyLength ?? 0,
    { clockMode: mode, description: `${mode}: between-play clock runoff`, isClockRunoff: true }) : undefined;
  return { game: updated, play, seconds };
}
