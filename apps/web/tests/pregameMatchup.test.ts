import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previousMatchups, recentTeamGames, matchupEstimate } from '../src/components/league/pregameMatchup';
import type { LeagueGame } from '../src/components/league/types';
const game = (id: number, week: number, qtr = 'FINAL', home = 'A', away = 'B', score = 24, against = 14) => ({ GameId:id, Week:week, Qtr:qtr, Home:home, Away:away, HomeScore:score, AwayScore:against } as LeagueGame);
test('pregame history excludes live, current and future games, including later same-week games', () => {
  const current = game(4, 2, 'PREGAME');
  const games = [game(1,1),game(2,1,'2'),game(3,2),current,game(5,2),game(6,3)];
  assert.deepEqual(previousMatchups(games,current).map(g => g.GameId),[1,3]);
  assert.deepEqual(previousMatchups(games, game(9, 2, 'PREGAME')).map(g => g.GameId),[1]);
});
test('recent games show the most recent five involving the team in reverse order', () => {
  assert.deepEqual(recentTeamGames([game(1,1),game(2,2),game(3,3),game(4,4),game(5,5),game(6,6),game(7,7,'FINAL','C','D')],'A').map(g => g.GameId),[6,5,4,3,2]);
});
test('predictor needs results for both teams, sums to 100 and favors better margins', () => {
  assert.equal(matchupEstimate([],'A','B'),null);
  assert.equal(matchupEstimate([game(1,1,'FINAL','A','C')],'A','B'),null);
  const estimate = matchupEstimate([game(1,1)],'A','B')!;
  assert.equal(estimate.home+estimate.away,100);
  assert.ok(estimate.home>50);
  assert.deepEqual(matchupEstimate([game(1,1,'FINAL','A','B',20,20)],'A','B'),{home:50,away:50});
});
