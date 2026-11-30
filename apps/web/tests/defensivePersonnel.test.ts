import test from 'node:test';
import assert from 'node:assert/strict';
import { determineTackler } from '../src/components/league/gameplay/engine/runEngine.ts';
import { handleSack } from '../src/components/league/gameplay/engine/passEngine.ts';
import { defendersOnField } from '../src/components/league/gameplay/engine/defensivePersonnel.ts';
import type { EngineContext } from '../src/components/league/gameplay/engine/types.ts';
import type { LeagueGame } from '../src/components/league/types.ts';

const context: EngineContext = { historyLength: 0, settings: {}, players: [
  { name: 'QB', team: 'A', juke: 50, ballsecurity: 100 },
  { name: 'Active DL', team: 'B', defPos: 'DL', tackleChance: 1, sackChance: 1 },
  { name: 'Active DB', team: 'B', defPos: 'DB', tackleChance: 1, sackChance: 1 },
  { name: 'Bench Star', team: 'B', defPos: 'DL', tackleChance: 1e12, sackChance: 1e12, strip: 100 },
] };
const assignments = [{ player: 'Active DL', position: 'DL1' }, { player: 'Active DB', position: 'DB1' }];
const game: LeagueGame = { GameId: 1, Home: 'A', Away: 'B', Possession: 'Home', BallOn: 50, Down: 1, Distance: 10, Qtr: 1, Time: 900, HomeScore: 0, AwayScore: 0 };

test('fallback tackle pools exclude reserves for every distance and random draw', t => {
  for (const value of [0, .25, .5, .999999]) {
    t.mock.method(Math, 'random', () => value);
    for (const yards of [-5, 0, 5, 20, 70]) assert.ok(['Active DL', 'Active DB'].includes(determineTackler(context, 'B', yards, assignments)));
  }
});

test('no eligible position falls back to another on-field defender, never a benched specialist', t => {
  t.mock.method(Math, 'random', () => .99);
  const onlyCorner = [{ player: 'Active DB', position: 'DB1' }];
  assert.equal(determineTackler(context, 'B', -3, onlyCorner), 'Active DB');
  assert.throws(() => determineTackler(context, 'B', 5, []), /No on-field defenders/);
  assert.deepEqual(defendersOnField(context, 'B', [{ player: 'QB', position: 'DB1' }, { player: 'Missing', position: 'DB2' }]), []);
});

test('fallback sacks cannot select reserves, and explicit off-field sack credit is rejected', t => {
  t.mock.method(console, 'log', () => {});
  t.mock.method(Math, 'random', () => .5);
  const result = handleSack(game, context, 'QB', { defense: assignments });
  assert.equal(result.play.tackler, 'Active DL');
  assert.throws(() => handleSack(game, context, 'QB', { defense: assignments }, 'Bench Star'), /not on the field/);
  assert.throws(() => handleSack(game, context, 'QB', {}), /not on the field/);
});

test('a defender can make plays only after substitution into the defensive assignments', t => {
  t.mock.method(Math, 'random', () => .999);
  const substituted = [{ player: 'Bench Star', position: 'DL1' }];
  assert.equal(determineTackler(context, 'B', 2, substituted), 'Bench Star');
  assert.equal(determineTackler(context, 'B', 2, assignments), 'Active DL');
});
