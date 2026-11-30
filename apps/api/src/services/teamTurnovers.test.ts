import test from 'node:test';
import assert from 'node:assert/strict';
import { teamTurnoverFacts } from './teamTurnovers.js';

test('team takeaways follow recorded outcomes despite stale flags', () => {
  assert.deepEqual(teamTurnoverFacts({ play_type: 'Pass', result: 'Interception', turnover_type: null }), { interception: true, fumbleLost: false });
  assert.deepEqual(teamTurnoverFacts({ play_type: 'Pass', result: 'Fumble', is_fumble: 1, fumble_lost: 0,
    actor: 'QB', receiver: 'WR', is_complete: 1, recoverer: 'DB' }), { interception: false, fumbleLost: true });
  assert.deepEqual(teamTurnoverFacts({ play_type: 'Run', result: 'Fumble', actor: 'RB', recoverer: 'LB' }), { interception: false, fumbleLost: true });
  assert.deepEqual(teamTurnoverFacts({ play_type: 'Pass', result: 'Fumble', actor: 'QB', receiver: 'WR', is_complete: 0, recoverer: 'QB' }), { interception: false, fumbleLost: false });
});

test('own recoveries, downs, deflections and conversion plays are not team takeaways', () => {
  for (const play of [
    { play_type: 'Pass', result: 'Fumble', actor: 'QB', receiver: 'WR', is_complete: 1, recoverer: ' wr ', fumble_lost: 1, turnover_type: 'downs' },
    { play_type: 'Run', result: 'Fumble', actor: 'RB', recoverer: 'rb', turnover_type: 'downs' },
    { play_type: 'Pass', result: 'TO on Downs' },
    { play_type: 'Pass', result: 'Incomplete', defense_result: 'Deflection' },
    { play_type: 'Pass', result: 'Interception', is_conversion: 1 },
  ]) assert.deepEqual(teamTurnoverFacts(play), { interception: false, fumbleLost: false });
});

test('unknown historical recoverers retain explicit lost-fumble evidence without inventing turnovers', () => {
  assert.equal(teamTurnoverFacts({ play_type: 'Run', result: 'Fumble', fumble_lost: 1 }).fumbleLost, true);
  assert.equal(teamTurnoverFacts({ play_type: 'Run', result: 'Fumble', actor: 'RB', recoverer: 'NA' }).fumbleLost, false);
});
