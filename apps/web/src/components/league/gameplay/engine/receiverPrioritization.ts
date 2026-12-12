import type { LeagueGame } from '../../types';
import { parseGameClockSeconds } from './playClock';
import { calculateHurryUpRunoff } from './qbReadTiming';

export type ReceiverSituation = Pick<LeagueGame, 'Down' | 'Distance' | 'Qtr' | 'Time' | 'BallOn' | 'Possession' | 'HomeScore' | 'AwayScore' | 'HomeTimeouts' | 'AwayTimeouts'>;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export function prioritizationActive(game: ReceiverSituation) {
  const down = Number(game.Down);
  const text = String(game.Qtr).trim().toUpperCase();
  const quarter = Number(text);
  const timedPeriod = quarter === 2 || quarter >= 4 || /^(?:\d+)?OT$/.test(text);
  const seconds = parseGameClockSeconds(game.Time);
  return down === 3 || down === 4 || (timedPeriod && seconds !== null && seconds <= 240);
}

/** This scores a target only AFTER the existing openness notice roll succeeds. */
export function assessNoticedReceiver(game: ReceiverSituation, poise: number,
  receiver: { player: string; perceivedOpenness: number; airYards?: number },
  currentTime: number, pocketTime: number, random: () => number = Math.random) {
  const openness = clamp(receiver.perceivedOpenness, 0, 100);
  const depth = receiver.airYards ?? 0;
  // A conservative opportunity estimate, never the future YAC/completion outcome.
  const estimatedYac = clamp((openness - 60) / 10, 0, 4);
  const expectedGain = depth + estimatedYac;
  const yardsToGoal = game.Possession === 'Home' ? 100 - Number(game.BallOn) : Number(game.BallOn);
  const distance = Number(game.Distance);
  const down = Number(game.Down);
  const seconds = parseGameClockSeconds(game.Time) ?? 900;
  const ownScore = Number(game.Possession === 'Home' ? game.HomeScore : game.AwayScore);
  const otherScore = Number(game.Possession === 'Home' ? game.AwayScore : game.HomeScore);
  const deficit = otherScore - ownScore;
  const timeouts = Number((game.Possession === 'Home' ? game.HomeTimeouts : game.AwayTimeouts) ?? 3);
  const danger = clamp((50 - openness) * .6, 0, 30);
  const base = .6 * openness + Math.min(15, Math.max(0, expectedGain) / 2) - danger;
  const adjustments: Array<{ reason: string; points: number }> = [];
  const add = (reason: string, points: number) => adjustments.push({ reason, points });
  if (down === 3 || down === 4) {
    if (depth >= distance) add('reaches-sticks', 60);
    else if (expectedGain >= distance) add('conversion-with-estimated-yac', 20);
    else add('short-of-sticks', -60);
  }
  const lateWindow = prioritizationActive({ ...game, Down: 1 });
  const lastChanceTouchdown = lateWindow && seconds <= 30 && deficit >= 4;
  const scoringTarget = depth >= yardsToGoal;
  if (distance >= yardsToGoal && scoringTarget) add('goal-to-go', down >= 3 || lastChanceTouchdown ? 55 : 20);
  if (lastChanceTouchdown && !scoringTarget) add('last-chance-needs-touchdown', -60);
  // Completed passes currently stay inbounds. Do not invent sideline clock stops.
  if (lateWindow && deficit < 0 && !scoringTarget) add('keep-clock-running', 30);
  const minimumReset = calculateHurryUpRunoff(poise).min;
  if (lateWindow && deficit >= 0 && timeouts === 0 && !scoringTarget && seconds <= currentTime + minimumReset + 3) add('inbounds-catch-uses-remaining-clock', -40);
  const rawThrowScore = base + adjustments.reduce((total, item) => total + item.points, 0);
  const rawContinueScore = 45 * clamp((pocketTime - currentTime) / 1.5, 0, 1);
  const errorMargin = 40 * (1 - clamp(poise, 0, 100) / 100);
  const noise = () => errorMargin ? (random() * 2 - 1) * errorMargin : 0;
  const throwError = noise(), continueError = noise();
  const throwScore = rawThrowScore + throwError, continueScore = rawContinueScore + continueError;
  return { player: receiver.player, currentTime, perceivedOpenness: receiver.perceivedOpenness, airYards: depth,
    expectedGain, estimatedYac, base, adjustments, rawThrowScore, rawContinueScore, poise,
    errorMargin, throwError, continueError, throwScore, continueScore, accepted: throwScore >= continueScore };
}
