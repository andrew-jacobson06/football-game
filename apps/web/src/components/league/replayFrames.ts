import type { AnimationPlan } from './GameField';
import type { LeagueGame } from './types';
import { isClockRunoff } from './driveSummary';

export type ReplayFrame = {
  id: string;
  play: Record<string, unknown>;
  before: LeagueGame;
  after: LeagueGame;
  animation: AnimationPlan | null;
};

export function savedAnimation(value: unknown): AnimationPlan | null {
  if (!value || typeof value !== 'object') return null;
  const plan = value as AnimationPlan;
  return Array.isArray(plan.players) && Array.isArray(plan.phases) && plan.phases.length > 0
    ? Array.isArray(plan.lines) ? plan : { ...plan, lines: [] } : null;
}

/** Uses recorded situations and animation plans; never re-simulates a play. */
export function buildReplayFrames(game: LeagueGame, plays: Record<string, unknown>[]): ReplayFrame[] {
  let homeTimeouts = 3, awayTimeouts = 3, period = 1;
  const resetTimeouts = (next: number) => {
    if ((period < 3 && next >= 3) || (next >= 5 && next !== period)) {
      homeTimeouts = awayTimeouts = next >= 5 ? 1 : 3;
    }
    period = next;
  };
  const frames: ReplayFrame[] = [];
  plays.forEach((play, index) => {
    const previous = plays[index - 1];
    resetTimeouts(Number(play.qtr) || 1);
    const before: LeagueGame = { ...game, Qtr: Number(play.qtr) || 1, Time: Number(play.secondsBefore ?? play.time) || 0,
      HomeScore: Number(previous?.homescore) || 0, AwayScore: Number(previous?.awayscore) || 0,
      BallOn: Number(play.ballon) || 0, Down: Number(play.down) || 1, Distance: Number(play.distance) || 0,
      Possession: String(play.possession ?? 'Home'), HomeTimeouts: homeTimeouts, AwayTimeouts: awayTimeouts,
      PendingConversion: null, Overtime: undefined, ClockRunning: false, PreparedPlay: null };
    if (play.playtype === 'Timeout') {
      if (play.player === 'Home') homeTimeouts = Math.max(0, homeTimeouts - 1);
      if (play.player === 'Away') awayTimeouts = Math.max(0, awayTimeouts - 1);
    }
    resetTimeouts(Number(play.periodAfter ?? play.qtr) || 1);
    const next = plays[index + 1];
    const after: LeagueGame = index === plays.length - 1 ? { ...game } : { ...before,
      Qtr: Number(play.periodAfter ?? play.qtr) || 1,
      Time: Number(play.secondsAfter ?? next?.time ?? play.time) || 0,
      HomeScore: Number(play.homescore) || 0, AwayScore: Number(play.awayscore) || 0,
      BallOn: Number(play.newballon ?? next?.ballon ?? play.ballon) || 0,
      Down: Number(play.newdown ?? next?.down) || 1, Distance: Number(play.newdist ?? next?.distance) || 0,
      Possession: String(next?.possession ?? before.Possession), HomeTimeouts: homeTimeouts, AwayTimeouts: awayTimeouts };
    frames.push({ id: String(play.playid ?? index), play, before, after, animation: savedAnimation(play.animation) });
  });
  // Build situations from the complete clock history before removing runoff.
  const visible = frames.filter(frame => !isClockRunoff(frame.play));
  const last = visible.at(-1);
  if (last) last.after = frames.at(-1)!.after;
  return visible;
}

/** Replay navigation uses the same possession/half boundaries as play-by-play. */
export function replayDriveTarget(starts: number[], current: number, direction: 'next' | 'previous'): number | null {
  const drive = starts.findLastIndex(start => start <= current);
  return starts[drive + (direction === 'next' ? 1 : -1)] ?? null;
}

/** A still field for rows without footage, not an invented play animation. */
export function recordedSituationPlan(frame: ReplayFrame): AnimationPlan {
  const ball = Number(frame.before.BallOn), direction = frame.before.Possession === 'Home' ? 1 : -1;
  const firstDown = Math.max(0, Math.min(100, ball + direction * Number(frame.before.Distance)));
  return { meta: { playType: 'Recorded situation', startYard: ball, retainBallAfterPlay: true },
    players: [], lines: [{ id: 'los', label: 'LOS', yard: ball, type: 'los' },
      { id: 'firstDown', label: '1ST', yard: firstDown, type: 'firstDown' }],
    phases: [{ id: 'recorded-situation', durationMs: 1500, caption: 'Recorded result — no saved field animation',
      football: { mode: 'free', x: 50, yard: ball, durationMs: 1 } }] };
}
