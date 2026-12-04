import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReplayFrames, savedAnimation } from '../src/components/league/replayFrames.ts';
import type { LeagueGame } from '../src/components/league/types.ts';
const game: LeagueGame = { GameId: 1, Home: 'POR', Away: 'TAL', Qtr: 'FINAL', Time: 0, HomeScore: 7, AwayScore: 0,
  BallOn: 40, Down: 1, Distance: 10, Possession: 'Away', HomeTimeouts: 1, AwayTimeouts: 2 };
const animation = { players: [{ id: 'runner' }], lines: [], phases: [{ id: 'run', durationMs: 400 }] };
const play = { playid: 'p1', playtype: 'Run', qtr: 1, time: 900, periodAfter: 1, secondsAfter: 895, possession: 'Home',
  down: 1, distance: 10, ballon: 80, newballon: 100, newdown: 1, newdist: 10, homescore: 6, awayscore: 0, animation };

test('replay preserves recorded animation plans and uses chronological scores/situations instead of the final game', () => {
  const plays = [play, { ...play, playid: 'p2', playtype: 'Extra Point', time: 'xp', secondsBefore: 895, secondsAfter: 895,
    ballon: 98, homescore: 7, animation: null }, { ...play, playid: 'p3', possession: 'Away', homescore: 7, ballon: 75 }];
  const original = JSON.stringify({ game, plays });
  const frames = buildReplayFrames(game, plays);
  assert.equal(frames[0].animation, animation);
  assert.equal(frames[0].before.HomeScore, 0);
  assert.equal(frames[0].before.Qtr, 1);
  assert.equal(frames[0].before.Time, 900);
  assert.equal(frames[0].after.HomeScore, 6);
  assert.equal(frames[0].after.Time, 895);
  assert.equal(frames[1].before.HomeScore, 6);
  assert.equal(frames[1].before.Time, 895);
  assert.equal(frames[1].after.Possession, 'Away');
  assert.equal(frames[1].animation, null);
  assert.deepEqual(frames.at(-1)!.after, game);
  assert.equal(JSON.stringify({ game, plays }), original);
});

test('timeout counts follow the recorded caller and reset at halftime and each overtime', () => {
  const frames = buildReplayFrames(game, [
    { ...play, playtype: 'Timeout', player: 'Home', qtr: 2, periodAfter: 2 },
    { ...play, playtype: 'Timeout', player: 'Away', qtr: 2, periodAfter: 2 },
    { ...play, qtr: 2, periodAfter: 3 },
    { ...play, qtr: 3, periodAfter: 3 },
    { ...play, playtype: 'Timeout', player: 'Home', qtr: 5, periodAfter: 5 },
    { ...play, qtr: 6, periodAfter: 6 }, play,
  ]);
  assert.equal(frames[0].after.HomeTimeouts, 2);
  assert.equal(frames[1].after.AwayTimeouts, 2);
  assert.deepEqual([frames[2].after.HomeTimeouts, frames[2].after.AwayTimeouts], [3, 3]);
  assert.deepEqual([frames[3].before.HomeTimeouts, frames[3].before.AwayTimeouts], [3, 3]);
  assert.deepEqual([frames[4].before.HomeTimeouts, frames[4].after.HomeTimeouts], [1, 0]);
  assert.deepEqual([frames[5].before.HomeTimeouts, frames[5].before.AwayTimeouts], [1, 1]);
});

test('missing or structurally invalid animations fall back to recorded play descriptions', () => {
  for (const value of [null, undefined, '', {}, { players: [], phases: [] }, { players: [], lines: [], phases: [] }])
    assert.equal(savedAnimation(value), null);
  assert.deepEqual(buildReplayFrames(game, []), []);
  assert.deepEqual(savedAnimation({ players: [], phases: [{ id: 'legacy' }] })?.lines, []);
});

test('drive navigation always jumps to the start of another drive', async () => {
  const { replayDriveTarget } = await import('../src/components/league/replayFrames.ts');
  const starts = [0, 5, 12, 20];
  assert.equal(replayDriveTarget(starts, 0, 'previous'), null);
  assert.equal(replayDriveTarget(starts, 3, 'previous'), null);
  assert.equal(replayDriveTarget(starts, 3, 'next'), 5);
  assert.equal(replayDriveTarget(starts, 8, 'previous'), 0);
  assert.equal(replayDriveTarget(starts, 12, 'previous'), 5);
  assert.equal(replayDriveTarget(starts, 24, 'next'), null);
});

test('rows without footage show a still at the recorded spot, without inventing players or plays', async () => {
  const { recordedSituationPlan } = await import('../src/components/league/replayFrames.ts');
  const frame = buildReplayFrames(game, [{ ...play, animation: null }])[0];
  const still = recordedSituationPlan(frame);
  assert.deepEqual(still.players, []);
  assert.equal(still.lines[0].yard, 80);
  assert.equal(still.lines[1].yard, 90);
  assert.equal(still.phases[0].football!.yard, 80);
  assert.equal(still.meta!.retainBallAfterPlay, true);
});

test('mini field mirrors first-down direction and keeps both lines on the field', async () => {
  const { miniFieldGeometry } = await import('../src/components/league/fieldPosition.ts');
  assert.deepEqual(miniFieldGeometry({ ...game, Possession: 'Home', BallOn: 40, DriveStart: 25, Distance: 10 }), { ball: 40, start: 25, direction: 1, firstDown: 50 });
  assert.deepEqual(miniFieldGeometry({ ...game, Possession: 'Away', BallOn: 60, DriveStart: 75, Distance: 10 }), { ball: 60, start: 75, direction: -1, firstDown: 50 });
  assert.equal(miniFieldGeometry({ ...game, Possession: 'Home', BallOn: 96, Distance: 10 }).firstDown, 100);
  assert.equal(miniFieldGeometry({ ...game, Possession: 'Away', BallOn: 4, Distance: 10 }).firstDown, 0);
});

test('runoff never becomes a replay frame, while recorded clocks and the final situation are preserved', () => {
  const runoff = { ...play, playid: 'clock', playtype: 'Clock Runoff', result: 'Clock Runoff', time: 895,
    secondsBefore: 895, secondsAfter: 865, homescore: 6, animation: null };
  const next = { ...play, playid: 'next', time: 865, secondsBefore: 865, homescore: 6 };
  const frames = buildReplayFrames(game, [play, runoff, next, { ...runoff, playid: 'last-clock' }]);
  assert.deepEqual(frames.map(frame => frame.id), ['p1', 'next']);
  assert.equal(frames[1].before.Time, 865);
  assert.equal(frames[1].before.HomeScore, 6);
  assert.deepEqual(frames[1].after, game);
  assert.deepEqual(buildReplayFrames(game, [runoff]), []);
});
