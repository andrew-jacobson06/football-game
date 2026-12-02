import type { LeagueGame } from "./types";
import type { ClockMode } from "./gameplay/engine/types";

export const CLOCK_MODES: ClockMode[] = ["Normal", "No Huddle", "Hurry Up", "Chew Clock"];
/** Temporary ranges until the coaching/time algorithm is supplied. */
export function betweenPlaySeconds(mode: ClockMode = "Normal", random: () => number = Math.random) {
  const [min, max] = mode === "Hurry Up" ? [4, 8] : mode === "No Huddle" ? [8, 12] : mode === "Chew Clock" ? [37, 40] : [24, 38];
  return min + Math.floor(random() * (max - min + 1));
}
export function clockStateAfterPlay(previous: LeagueGame, updated: LeagueGame, type: string, result: string): LeagueGame {
  const changedPossession = previous.Possession !== updated.Possession;
  const changedPeriod = String(previous.Qtr) !== String(updated.Qtr);
  if (type === "Clock Runoff") return { ...updated,
    ClockRunning: !changedPossession && !changedPeriod && Boolean(previous.ClockRunning),
    ClockMode: changedPossession ? "Normal" : updated.ClockMode ?? "Normal" };
  const stopped = changedPossession || changedPeriod || Boolean(updated.PendingConversion) ||
    /^(FINAL|F|PREGAME)$/i.test(String(updated.Qtr)) ||
    /^(Timeout|Spike|Punt|Field Goal|Extra Point|Two Point)$/i.test(type) ||
    /^(Incomplete|Interception|Touchdown|Safety|Fumble|TO on Downs)$/i.test(result);
  return { ...updated, ClockRunning: !stopped,
    ClockMode: changedPossession ? "Normal" : updated.ClockMode ?? previous.ClockMode ?? "Normal",
    PreparedPlay: type === "Timeout" ? previous.PreparedPlay ?? null : null };
}
export function personnelRestrictions(mode: ClockMode, locked: boolean) {
  return { positioningLocked: locked && mode === "Hurry Up",
    substitutionsLocked: locked && (mode === "Hurry Up" || mode === "No Huddle") };
}
