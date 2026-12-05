import type { LeagueGame } from "../../types";
import type { ClockMode, EngineContext } from "./types";

export type OffenseResetContext = {
  game: LeagueGame;
  clockMode: ClockMode;
  nextPlayType: string;
  players?: EngineContext["players"];
};

/** Game-clock seconds needed for the offense to reset at the line of scrimmage.
 * Placeholder until the reset algorithm is supplied; do not invent a duration
 * or consume RNG while it is pending. This is separate from animation timing.
 */
export function timeToGetToLos(_context: OffenseResetContext): number {
  void _context;
  return 0;
}
