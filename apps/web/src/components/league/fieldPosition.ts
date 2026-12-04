import type { LeagueGame } from './types';

export function miniFieldGeometry(game: LeagueGame) {
  const ball = Math.max(0, Math.min(100, Number(game.BallOn) || 0));
  const direction = game.Possession === 'Away' ? -1 : 1;
  const start = Math.max(0, Math.min(100, Number(game.DriveStart ?? ball) || 0));
  return { ball, start, direction, firstDown: Math.max(0, Math.min(100, ball + direction * (Number(game.Distance) || 0))) };
}
