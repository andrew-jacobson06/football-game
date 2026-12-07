import type { LeagueGame } from "./types";
import type { ClockMode } from "./gameplay/engine/types";

export const CLOCK_MODES: ClockMode[] = ["Normal", "No Huddle", "Hurry Up", "Chew Clock"];
/** Inclusive tempo ranges; Normal retains its provisional range. */
export function betweenPlaySeconds(mode: ClockMode = "Normal", random: () => number = Math.random) {
  const [min, max] = mode === "Hurry Up" ? [5, 10] : mode === "No Huddle" ? [10, 24] : mode === "Chew Clock" ? [38, 40] : [24, 38];
  return min + Math.floor(random() * (max - min + 1));
}
/** The next preparation uses the user's latest choice, including changes during animation. */
export function clockModeForNextPlay(previous: LeagueGame, updated: LeagueGame, selected: ClockMode = "Normal"): ClockMode {
  return previous.Possession !== updated.Possession || String(previous.Qtr) !== String(updated.Qtr)
    ? updated.ClockMode ?? "Normal" : selected;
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
