import type { PlayerGame } from "../../api/client";
import { seasonStatValue } from "./seasonStats";

export type PlayerStatSide = "offense" | "defense";
export type DefensiveMetric = { label: string; field: string; aliases: string[]; decimals?: number };
export type DefensiveGroup = { label: string; metrics: DefensiveMetric[] };
const metric = (label: string, field: string, ...aliases: string[]): DefensiveMetric => ({ label, field, aliases });
const tackling: DefensiveGroup = { label: "Tackling & Pass Rush", metrics: [
  metric("TKL", "tackles", "Tackles", "Total Tackles", "TOT"),
  metric("TFL", "tackles_for_loss", "TFL", "Tackles For Loss"),
  { ...metric("SACK", "defensive_sacks", "Sacks", "Sack"), decimals: 1 },
  metric("QB HITS", "qb_hits", "QB Hits"),
  metric("BLITZ", "blitzes", "Blitzes"),
  metric("SAFE", "safeties_forced", "Safety Forced", "Safeties Forced"),
] };
const coverage: DefensiveGroup = { label: "Pass Defense", metrics: [
  metric("TGTS AG", "targets_against", "Targets Against"),
  metric("CMP AG", "completions_against", "Completions Against"),
  metric("YDS AG", "yards_against", "Yards Against"),
  metric("DEFL", "deflections", "Passes Defended", "Defl", "Deflections", "DFL"),
  metric("INT", "defensive_interceptions", "Interceptions", "INT"),
  metric("INT YDS", "interception_return_yards", "Int Ret Yds", "Interception Return Yards"),
  metric("INT TD", "interception_return_touchdowns", "Int TD", "Interception Return TD"),
] };
const fumbles: DefensiveGroup = { label: "Fumbles & Returns", metrics: [
  metric("FF", "forced_fumbles", "Forced Fumbles", "FF"),
  metric("FR", "fumble_recoveries", "Fumble Recoveries", "FR"),
  metric("FR YDS", "fumble_return_yards", "Fum Ret yds", "Fumble Return Yards"),
  metric("FR TD", "fumble_return_touchdowns", "Fum TD", "Fumble Return TD"),
] };
const line: DefensiveGroup = { label: "Defensive Line", metrics: [
  metric("DL W", "dl_wins", "DL W", "DL Wins"),
  metric("DL L", "dl_losses", "DL L", "DL Losses"),
  { ...metric("WIN%", "dl_win_percentage", "DL Win %"), decimals: 1 },
] };
export function defensiveStatGroups(position: string): DefensiveGroup[] {
  switch (position.trim().toUpperCase()) {
    case "DB": case "CB": case "S": case "FS": case "SS": return [coverage, tackling, fumbles, line];
    case "DL": case "DT": case "DE": case "NT": return [line, tackling, coverage, fumbles];
    default: return [tackling, coverage, fumbles, line];
  }
}
export function defensiveStatValue(stats: Record<string, number>, field: string) {
  if (field === "dl_win_percentage") {
    const wins = stats.dl_wins ?? 0, losses = stats.dl_losses ?? 0;
    return wins + losses ? wins / (wins + losses) * 100 : 0;
  }
  return stats[field] ?? 0;
}
const gameFields: Record<string, keyof PlayerGame["defense"]> = {
  qb_hits: "qbHits", blitzes: "blitzes", targets_against: "targetsAgainst", completions_against: "completionsAgainst", yards_against: "yardsAgainst",
  tackles: "tackles", tackles_for_loss: "tacklesForLoss", defensive_sacks: "sacks", safeties_forced: "safetiesForced",
  deflections: "deflections", defensive_interceptions: "interceptions", interception_return_yards: "interceptionReturnYards", interception_return_touchdowns: "interceptionReturnTouchdowns",
  forced_fumbles: "forcedFumbles", fumble_recoveries: "fumbleRecoveries", fumble_return_yards: "fumbleReturnYards", fumble_return_touchdowns: "fumbleReturnTouchdowns", dl_wins: "dlWins", dl_losses: "dlLosses",
};
export function defensiveGameStats(game: PlayerGame): Record<string, number> {
  const values = Object.fromEntries(Object.entries(gameFields).map(([field, key]) => [field, game.defense?.[key] ?? 0]));
  // Older cached logs expose attempts but not losses. Never sum per-game percentages.
  values.dl_losses = game.defense?.dlLosses ?? Math.max(0, (game.defense?.dlAttempts ?? 0) - (game.defense?.dlWins ?? 0));
  return values;
}
export function defensiveSeasonStats(row: Record<string, unknown>) {
  return Object.fromEntries([tackling, coverage, fumbles, line].flatMap(group => group.metrics.filter(m => m.field !== "dl_win_percentage").map(m => [m.field, seasonStatValue(row, m.aliases)])));
}
