import type { LeagueGame } from "../../types.js";
import { overtimeState, resolveOvertime } from "../../overtime.js";

/** An untimed try matters when the scorer is tied, one behind, or two behind. */
export function touchdownTryCanChangeOutcome(game: Pick<LeagueGame, "HomeScore" | "AwayScore">, side: "Home" | "Away") {
  const deficit = Number(game[side === "Home" ? "AwayScore" : "HomeScore"]) - Number(game[`${side}Score`]);
  return Number.isFinite(deficit) && deficit >= 0 && deficit <= 2;
}

export function queueTouchdownTry(
  previous: LeagueGame,
  updated: LeagueGame,
): LeagueGame {
  const resolved = overtimeState(previous)
    ? resolveOvertime(previous, updated, "Touchdown")
    : updated;
  const side = Number(updated.HomeScore) > Number(previous.HomeScore) ? "Home" : "Away";
  if (/^(FINAL|F)$/i.test(String(resolved.Qtr)) && !touchdownTryCanChangeOutcome(updated, side)) return resolved;
  const { PendingConversion: _pending, ...resume } = resolved;
  void _pending;
  return {
    ...resolved,
    Qtr: /^(FINAL|F)$/i.test(String(resolved.Qtr))
      ? previous.Qtr
      : resolved.Qtr,
    Overtime: resolved.Overtime && overtimeState(resolved)?.phase === "final"
      ? { ...overtimeState(resolved)!, phase: "playing" } : resolved.Overtime,
    Possession: side,
    BallOn: side === "Home" ? 100 : 0,
    Down: 1,
    Distance: 2,
    PendingConversion: {
      team: side,
      quarter: previous.Qtr,
      choice: "choose",
      resume,
    },
  };
}
export function finishConversion(
  previous: LeagueGame,
  good: boolean,
): LeagueGame {
  const pending = previous.PendingConversion;
  if (!pending) throw new Error("There is no pending conversion.");
  const updated: LeagueGame = {
    ...pending.resume,
    HomeScore:
      Number(previous.HomeScore) +
      (good && pending.team === "Home"
        ? pending.choice === "two"
          ? 2
          : 1
        : 0),
    AwayScore:
      Number(previous.AwayScore) +
      (good && pending.team === "Away"
        ? pending.choice === "two"
          ? 2
          : 1
        : 0),
    PendingConversion: null,
    ClockRunning: false,
    ClockMode: "Normal",
    PreparedPlay: null,
  };
  return resolveOvertime(previous, updated, "Conversion");
}
