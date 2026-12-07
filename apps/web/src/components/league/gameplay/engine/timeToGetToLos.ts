import type { LeagueGame } from "../../types";
import type { ClockMode, EngineContext, PlayCallOptions } from "./types";
import { playerName, trait } from "./utils";

export type OffenseResetContext = {
  game: LeagueGame;
  clockMode: ClockMode;
  nextPlayType: string;
  players?: EngineContext["players"];
  lastPlay?: Record<string, unknown>;
  formation?: PlayCallOptions["formation"];
};

/** Game-clock seconds for the previous snap's offense to reset at the LOS.
 * Never use the entire roster: bench players must not affect reset time.
 */
export function timeToGetToLos(context: OffenseResetContext, random: () => number = Math.random): number {
  const { lastPlay, game } = context;
  if (!lastPlay || (lastPlay.possession != null && lastPlay.possession !== game.Possession)) return 0;
  const yards = Math.abs(Number(lastPlay.yards ?? lastPlay.Yards));
  if (!Number.isFinite(yards) || yards === 0) return 0;
  const animation = lastPlay.animation as { players?: { name?: string; unit?: string }[] } | undefined;
  const recordedNames = Array.isArray(lastPlay.offensivePlayers) ? lastPlay.offensivePlayers
    : animation?.players?.filter(player => player.unit === "offense").map(player => player.name);
  const names = new Set(recordedNames?.length ? recordedNames : Object.values(context.formation ?? {}));
  const speeds = (context.players ?? []).filter(player => names.has(playerName(player)))
    .map(player => trait(player, "speed")).filter(speed => Number.isFinite(speed) && speed > 0);
  // Old plays without personnel data cannot safely infer who was on the field.
  if (!speeds.length) return 0;
  return (4 + Math.floor(random() * 4)) / Math.min(...speeds) * yards;
}
