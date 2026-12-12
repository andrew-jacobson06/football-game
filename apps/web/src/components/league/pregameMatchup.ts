import type { LeagueGame } from './types';

/** Only completed games preceding this matchup in the selected season. */
export function previousMatchups(games: LeagueGame[], current: LeagueGame) {
  const currentIndex = games.findIndex(game => String(game.GameId) === String(current.GameId));
  return games.filter((game, index) => {
    if (String(game.GameId) === String(current.GameId) || !/^final$/i.test(String(game.Qtr).trim())) return false;
    const week = Number(game.Week), currentWeek = Number(current.Week);
    if (Number.isFinite(week) && Number.isFinite(currentWeek) && week !== currentWeek) return week < currentWeek;
    return currentIndex >= 0 ? index < currentIndex : false;
  });
}

export function recentTeamGames(games: LeagueGame[], team: string) {
  return games.filter(game => game.Home === team || game.Away === team).slice(-5).reverse();
}

/** A transparent season-results estimate, not a calibrated prediction model. */
export function matchupEstimate(games: LeagueGame[], home: string, away: string) {
  const rating = (team: string) => {
    const played = games.filter(game => game.Home === team || game.Away === team);
    const margin = played.reduce((total, game) => total + (Number(game.HomeScore) - Number(game.AwayScore)) * (game.Home === team ? 1 : -1), 0);
    // Shrink small samples toward an even matchup with three neutral games.
    return { rating: margin / (played.length + 3), count: played.length };
  };
  const h = rating(home), a = rating(away);
  if (!h.count || !a.count) return null;
  const homePct = Math.round(Math.max(1, Math.min(99, 100 / (1 + Math.exp(-(h.rating - a.rating) / 10)))) * 10) / 10;
  return { home: homePct, away: Math.round((100 - homePct) * 10) / 10 };
}
