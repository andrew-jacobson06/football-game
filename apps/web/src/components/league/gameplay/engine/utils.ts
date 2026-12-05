import type { LeagueGame } from "../../types";
import { parseGameClockSeconds } from "./playClock";
import type { ClockMode, EngineContext, PlayerTrait } from "./types";
import { applyFatigueToTrait } from "./fatigueEngine";

export const n = (v: unknown) => Number(v) || 0;
export const str = (v: unknown) => String(v ?? "");
export function randomInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
export function choose<T>(items: T[]) {
  return items[Math.max(0, randomInt(0, items.length - 1))];
}
export function weightedChoose<T>(items: T[], weight: (item: T) => number, random: () => number = Math.random) {
  const total = items.reduce((sum, item) => sum + Math.max(0, weight(item)), 0);
  if (!items.length) return undefined;
  if (total <= 0) return items[Math.max(0, Math.floor(random() * items.length))];
  let roll = random() * total;
  return (
    items.find((item) => {
      roll -= Math.max(0, weight(item));
      return roll <= 0;
    }) ?? items[items.length - 1]
  );
}
export function playerName(p: PlayerTrait | undefined, fallback = "") {
  return str(p?.name ?? p?.Name ?? fallback);
}
export function trait(p: PlayerTrait | undefined, key: string, fallback = 50) {
  const value =
    Number(p?.[key] ?? p?.[key[0].toUpperCase() + key.slice(1)]) || fallback;
  return applyFatigueToTrait(p, key, value);
}
export function teamPlayers(ctx: EngineContext, team: string) {
  return ctx.players.filter((p) => str(p.team ?? p.Team) === team);
}
export function byName(ctx: EngineContext, name?: string) {
  return ctx.players.find((p) => playerName(p) === name);
}
export function byPosition(ctx: EngineContext, team: string, pos: string) {
  return teamPlayers(ctx, team).filter((p) =>
    str(p.position ?? p.Pos)
      .toUpperCase()
      .includes(pos),
  );
}
export function offenseTeam(game: LeagueGame) {
  return game.Possession === "Home" ? game.Home : game.Away;
}
export function defenseTeam(game: LeagueGame) {
  return game.Possession === "Home" ? game.Away : game.Home;
}
export function switchPoss(game: LeagueGame) {
  return game.Possession === "Home" ? "Away" : "Home";
}
export function direction(game: LeagueGame) {
  return game.Possession === "Home" ? 1 : -1;
}
export function advanceBall(game: LeagueGame, yards: number) {
  return clamp(n(game.BallOn) + direction(game) * yards, 0, 100);
}
export function isTouchdown(game: LeagueGame, ballOn: number) {
  return game.Possession === "Home" ? ballOn >= 100 : ballOn <= 0;
}
export function isSafety(game: LeagueGame, ballOn: number) {
  return game.Possession === "Home" ? ballOn <= 0 : ballOn >= 100;
}
export function kickoffSpot(possession: string) {
  return possession === "Home" ? 25 : 75;
}
export function advanceQuarter(game: LeagueGame, secondsUsed: number) {
  const left = Math.max(0, (parseGameClockSeconds(game.Time) ?? 0) - secondsUsed);
  let qtr: string | number = game.Qtr;
  let time: string | number = left;
  if (left === 0 && Number(game.Qtr) < 4) {
    qtr = Number(game.Qtr) + 1;
    time = 15 * 60;
  } else if (left === 0 && Number(game.Qtr) >= 4) qtr = "FINAL";
  return { qtr, time };
}

/**
 * Ends the first-half drive and awards the second-half opening possession to
 * the team that kicked off to begin the game. This is intentionally applied
 * after the play outcome so a score/turnover on the final play is still
 * recorded before the halftime reset wins.
 */
export function applyHalftimeRules<T extends LeagueGame>(
  previous: LeagueGame,
  updated: T,
): T {
  // These describe one transition, not persistent game state. Spreading the
  // previous snapshot must not mark every later play as an end-of-half play.
  updated = { ...updated };
  delete (updated as unknown as Record<string, unknown>).EndOfHalf;
  delete (updated as unknown as Record<string, unknown>).HalfEndBallOn;
  // Possession changes start a new series, regardless of the previous down,
  // distance or final result (including interceptions and lost fumbles).
  if (updated.Possession !== previous.Possession) {
    updated = { ...updated, Down: 1, Distance: 10, DriveStart: updated.BallOn, ClockMode: "Normal", ClockRunning: false, PreparedPlay: null };
  } else if ((previous as unknown as Record<string, unknown>).DriveStart == null) {
    updated = { ...updated, DriveStart: previous.BallOn };
  }
  if (Number(previous.Qtr) !== 2 || Number(updated.Qtr) !== 3) return updated;

  const openingPossession = previous.OpeningPossession;
  if (openingPossession !== "Home" && openingPossession !== "Away") {
    return { ...updated, HomeTimeouts: 3, AwayTimeouts: 3, ClockRunning: false, ClockMode: "Normal", PreparedPlay: null };
  }

  const possession = openingPossession === "Home" ? "Away" : "Home";
  const ballOn = kickoffSpot(possession);
  return {
    ...updated,
    EndOfHalf: true,
    HalfEndBallOn: updated.BallOn,
    Possession: possession,
    BallOn: ballOn,
    Previous: ballOn,
    DriveStart: ballOn,
    Down: 1,
    Distance: 10,
    HomeTimeouts: 3,
    AwayTimeouts: 3,
    ClockRunning: false,
    ClockMode: "Normal",
    PreparedPlay: null,
  };
}
export function clockRunoff(
  mode: ClockMode = "Normal",
  base = randomInt(4, 12),
  clockStops = false,
) {
  // Active play time only. Between-play runoff is charged when a play is selected.
  void mode;
  void clockStops;
  return base;
}
export function nextDownDistance(
  game: LeagueGame,
  yards: number,
  newBallOn = advanceBall(game, yards),
) {
  const down = n(game.Down);
  const distance = n(game.Distance);
  if (isTouchdown(game, newBallOn))
    return {
      down: 1,
      distance: 10,
      ballOn: kickoffSpot(switchPoss(game)),
      touchdown: true,
      turnover: false,
    };
  if (isSafety(game, newBallOn))
    return {
      down: 1,
      distance: 10,
      ballOn: kickoffSpot(switchPoss(game)),
      touchdown: false,
      turnover: true,
      safety: true,
    };
  if (yards >= distance)
    return {
      down: 1,
      distance: Math.min(
        10,
        game.Possession === "Home" ? 100 - newBallOn : newBallOn,
      ),
      ballOn: newBallOn,
      touchdown: false,
      turnover: false,
    };
  if (down >= 4)
    return {
      down: 1,
      distance: 10,
      ballOn: newBallOn,
      touchdown: false,
      turnover: true,
    };
  return {
    down: down + 1,
    distance: distance - yards,
    ballOn: newBallOn,
    touchdown: false,
    turnover: false,
  };
}
