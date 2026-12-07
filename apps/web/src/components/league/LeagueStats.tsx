import { PlayerBio } from "./PlayerBio.tsx";
import { PlayerNews } from "./PlayerNews.tsx";
import { defensiveGameStats, defensiveSeasonStats, defensiveStatGroups, defensiveStatValue, type PlayerStatSide } from "./defensiveStats";
import { useEffect, useMemo, useState } from "react";
import { getPlayerGames, getPlayers, getPlayerStats, getTeamDefenseStats, type PlayerGame, type PlayerStats, type TeamDefenseStats, getSeasons, getTeams, getGamesList, getTeamSeasonStats, type LeagueSeason, type TeamSeasonStats } from "../../api/client";
import { PlayerCareerStats } from "./PlayerCareerStats.tsx";
import { PlayerGameLog, SeasonSelect } from "./PlayerGameLog.tsx";
import { PlayerImage } from "../players/PlayerImage";
import { AppSelect } from "../ui/AppSelect";
import type { Player } from "../players/types";
import type { LeagueGame, LeagueTeam } from "./types";
import { hasSeasonActivity, seasonStatField, seasonStatValue } from "./seasonStats";

type StatsView = "Player" | "Team";
type PlayerProfileTab = "Overview" | "News" | "Stats" | "Bio" | "Splits" | "Game Log";
type CompleteView = "passing" | "rushing" | "receiving" | "blocking" | "tackling" | "scoring" | "player-special" | "team-total" | "team-passing" | "team-rushing" | "team-defense" | "team-sacks" | "team-turnovers" | "special-teams" | null;
type Leader = { name: string; detail?: string; image?: string; player?: Player; team?: LeagueTeam; value: number };
type Category = { title: string; label: string; fields: string[]; positions?: string[] };
type StatColumn = { label: string; fields: string[]; value?: (row: PlayerStats) => number; display?: (row: PlayerStats) => string };
type CompleteSort = { column: string; direction: "asc" | "desc" };
type ProfileStat = { label: string; value: string; rankValue: (row: PlayerStats) => number; rankEligible?: (row: PlayerStats) => boolean };
type TeamTotal = { team: LeagueTeam; rows: PlayerStats[]; gp: number; passing: number; rushing: number; total: number; points: number; pointsAllowed: number; sacks: number; interceptions: number; fumbleRecoveries: number; takeaways: number; interceptionsThrown: number; fumblesLost: number; giveaways: number; turnoverDiff: number; allowedPassing: number; allowedRushing: number; allowed: number };

const OFFENSE: Category[] = [
  { title: "PASSING", label: "YDS", fields: ["Passing Yards", "Pass Yards", "PassYards"] },
  { title: "RUSHING", label: "YDS", fields: ["Yards", "Rushing Yards", "Rush Yards"] },
  { title: "RECEIVING", label: "YDS", fields: ["Receiving Yards", "Rec Yards", "RecYards"] },
];
const DEFENSE: Category[] = [
  { title: "TACKLES", label: "TOT", fields: ["Tackles", "Total Tackles", "TOT"] },
  { title: "SACKS", label: "SACK", fields: ["Sacks", "Sack"] },
  { title: "INTERCEPTIONS", label: "INT", fields: ["Interceptions", "INT"] },
];
const TEAM_OFFENSE: Category[] = [
  { title: "TOTAL YARDS", label: "YDS/G", fields: ["total"] },
  { title: "PASSING", label: "YDS/G", fields: ["passing"] },
  { title: "RUSHING", label: "YDS/G", fields: ["rushing"] },
];
const TEAM_DEFENSE: Category[] = [
  { title: "YARDS ALLOWED", label: "YDS/G", fields: ["allowed"] },
  { title: "SACKS", label: "SACK", fields: ["sacks"] },
  { title: "TURNOVERS", label: "DIFF", fields: ["turnoverDiff"] },
];
const playerGames = (row: PlayerStats) => statValue(row, ["GP", "Games Played", "Games"]);
const RUSHING_TD_FIELDS = ["Rushing TD", "Rush TD", "TD"];
const RUSHING_COLUMNS: StatColumn[] = [
  { label: "GP", fields: ["GP", "Games Played", "Games"] },
  { label: "ATT", fields: ["Carries", "Rushing Attempts", "Rush Attempts"] },
  { label: "YDS", fields: ["Yards", "Rushing Yards", "Rush Yards"] },
  { label: "AVG", fields: ["Avg"], value: (row) => { const attempts = statValue(row, ["Carries", "Rushing Attempts", "Rush Attempts"]); return attempts ? statValue(row, ["Yards", "Rushing Yards", "Rush Yards"]) / attempts : 0; }, display: (row) => columnValue(row, RUSHING_COLUMNS[3]).toFixed(1) },
  { label: "LNG", fields: ["Long", "LNG"] }, { label: "TD", fields: RUSHING_TD_FIELDS },
  { label: "YDS/G", fields: ["Rushing Yards Per Game"], value: (row) => playerGames(row) ? statValue(row, ["Yards", "Rushing Yards", "Rush Yards"]) / playerGames(row) : 0, display: (row) => columnValue(row, RUSHING_COLUMNS[6]).toFixed(1) },
  { label: "FUM", fields: ["Fum", "Fumbles"] }, { label: "LST", fields: ["Fum Lost", "Fumbles Lost"] }, { label: "FD", fields: ["First Down", "Rushing First Downs"] },
  ...["Loss", "5+", "10+", "20+", "30+", "50+"].map((label) => ({ label, fields: [label] })),
  { label: "BRK TKL", fields: ["BrokenTackle", "Broken Tackle", "Broken Tackles"] }, { label: "JKE", fields: ["Juke", "Jukes"] },
];
const PASSING_COLUMNS: StatColumn[] = [
  { label: "GP", fields: ["GP", "Games Played", "Games"] }, { label: "CMP", fields: ["Completions", "Pass Completions", "CMP"] }, { label: "ATT", fields: ["Passing Attempts", "Pass Attempts", "ATT"] },
  { label: "CMP%", fields: ["Completion Percentage"], value: (row) => { const attempts = statValue(row, ["Passing Attempts", "Pass Attempts", "ATT"]); return attempts ? statValue(row, ["Completions", "Pass Completions", "CMP"]) / attempts * 100 : 0; }, display: (row) => `${columnValue(row, PASSING_COLUMNS[3]).toFixed(1)}%` },
  { label: "YDS", fields: ["Passing Yards", "Pass Yards", "PassYards"] }, { label: "AVG", fields: ["Passing Average", "Yards Per Attempt"], value: (row) => statValue(row, ["Passing Attempts"]) ? statValue(row, ["Passing Yards"]) / statValue(row, ["Passing Attempts"]) : 0, display: (row) => columnValue(row, PASSING_COLUMNS[5]).toFixed(1) }, { label: "YDS/G", fields: ["Passing Yards Per Game"], display: row => statValue(row, ["Passing Yards Per Game"]).toFixed(1) }, { label: "LNG", fields: ["Passing Long", "Pass Long", "LNG"] }, { label: "TD", fields: ["Passing TD", "Pass TD", "TD Passes"] }, { label: "INT", fields: ["Interceptions Thrown", "Pass INT"] }, { label: "SACK", fields: ["Sacked", "Times Sacked"] }, { label: "SYL", fields: ["Sack Yards Lost", "SYL"] }, { label: "QBR", fields: ["QBR"] }, { label: "RTG", fields: ["Passer Rating", "Rating", "RTG"] },
  { label: "PRESS", fields: ["QB Pressures Taken"] }, { label: "HITS", fields: ["QB Hits Taken"] },
];
const RECEIVING_COLUMNS: StatColumn[] = [
  { label: "GP", fields: ["GP", "Games Played", "Games"] }, { label: "REC", fields: ["Receptions", "REC"] }, { label: "TGTS", fields: ["Targets", "Receiving Targets"] }, { label: "YDS", fields: ["Receiving Yards", "Rec Yards", "RecYards"] }, { label: "AVG", fields: ["Receiving Average", "Yards Per Reception"], value: (row) => statValue(row, ["Receptions"]) ? statValue(row, ["Receiving Yards"]) / statValue(row, ["Receptions"]) : 0, display: (row) => columnValue(row, RECEIVING_COLUMNS[4]).toFixed(1) }, { label: "TD", fields: ["Receiving TD", "Rec TD"] }, { label: "LNG", fields: ["Receiving Long", "Rec Long"] }, { label: "BIG", fields: ["Big Receptions", "BIG"] }, { label: "YDS/G", fields: ["Receiving Yards Per Game"], display: row => statValue(row, ["Receiving Yards Per Game"]).toFixed(1) }, { label: "FUM", fields: ["Receiving Fumbles", "Rec Fumbles"] }, { label: "LST", fields: ["Receiving Fumbles Lost", "Rec Fumbles Lost"] }, { label: "YAC", fields: ["Yards After Catch", "YAC"] }, { label: "FD", fields: ["Receiving First Downs", "Rec First Downs"] },
];

const normalized = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/%/g, "percentage").replace(/[^a-z0-9]/g, "");
const number = (value: unknown) => Number(String(value ?? 0).replace(/,/g, "")) || 0;
function statValue(row: PlayerStats, fields: string[]) {
  return seasonStatValue(row, fields);
}
function displayStat(row: PlayerStats, fields: readonly string[]) {
  if (fields.some(field => /yardspergame|ydsg/.test(normalized(field)))) return seasonStatValue(row, fields).toFixed(1);
  return String(seasonStatField(row, fields) ?? "0");
}
function profileStat(row: PlayerStats, label: string, fields: string[]): ProfileStat {
  return { label, value: displayStat(row, fields), rankValue: (candidate) => statValue(candidate, fields) };
}
const DL_WIN_FIELDS = ["DL W", "DL Wins", "Defensive Line Wins"];
const DL_LOSS_FIELDS = ["DL L", "DL Losses", "Defensive Line Losses"];
const DL_WIN_RATE_FIELDS = ["DL Win %", "DL Win%", "DL Win Percentage"];
const OL_WIN_FIELDS = ["OL W", "OL Wins", "Offensive Line Wins", "Line Wins"];
const OL_LOSS_FIELDS = ["OL L", "OL Losses", "Offensive Line Losses", "Line Losses"];
const OL_WIN_RATE_FIELDS = ["OL Win %", "OL Win%", "OL Win Percentage"];
const OL_PLAY_FIELDS = ["OL Plays", "Offensive Line Plays", "Total Plays on Line", "Plays on Line"];

function offensiveLinePlays(row: PlayerStats) {
  const recordedPlays = statValue(row, OL_PLAY_FIELDS);
  return recordedPlays || statValue(row, OL_WIN_FIELDS) + statValue(row, OL_LOSS_FIELDS);
}

function lineWinRate(row: PlayerStats, winFields: string[], lossFields: string[], rateFields: string[]) {
  const wins = statValue(row, winFields);
  const attempts = wins + statValue(row, lossFields);
  return attempts ? wins / attempts * 100 : statValue(row, rateFields);
}
const BLOCKING_COLUMNS: StatColumn[] = [
  { label: "GP", fields: ["GP", "Games Played", "Games"] }, { label: "PLAYS", fields: OL_PLAY_FIELDS, value: offensiveLinePlays, display: (row) => String(offensiveLinePlays(row)) }, { label: "WIN%", fields: OL_WIN_RATE_FIELDS, value: (row) => lineWinRate(row, OL_WIN_FIELDS, OL_LOSS_FIELDS, OL_WIN_RATE_FIELDS), display: (row) => `${lineWinRate(row, OL_WIN_FIELDS, OL_LOSS_FIELDS, OL_WIN_RATE_FIELDS).toFixed(1)}%` }, { label: "LEAD", fields: ["Lead Block", "Lead Blocks"] },
];
const DEFENSIVE_COLUMNS: StatColumn[] = [
  { label: "GP", fields: ["GP", "Games Played", "Games"] },
  { label: "TKL", fields: ["Tackles", "Total Tackles", "TOT", "TKL"] },
  { label: "SACK", fields: ["Sacks", "Sack", "SACK"] },
  { label: "YDS", fields: ["Sack Yards", "Sack Yards Lost", "SackYards", "SackYardsLost", "SYL"] },
  { label: "TFL", fields: ["TFL", "Tackles For Loss", "TacklesForLoss"] },
  { label: "DEFL", fields: ["DEFL", "DFL", "Defl", "Deflections", "Passes Defended", "PassDeflections"] },
  { label: "INT", fields: ["INT", "Interceptions"] },
  { label: "YDS (INT)", fields: ["Int Ret Yds", "Interception Return Yards", "IntReturnYards"] },
  { label: "TD (INT)", fields: ["Int TD", "Interception TD", "Interception Return TD", "IntReturnTD"] },
  { label: "FF", fields: ["FF", "Forced Fumbles", "ForcedFumbles"] },
  { label: "FR", fields: ["FR", "Fumble Recoveries", "FumbleRecoveries"] },
  { label: "FTD", fields: ["Fum TD", "Fumble TD", "Fumble Return TD", "FumbleReturnTD"] },
  { label: "DL PLAYS", fields: [], value: (row) => statValue(row, DL_WIN_FIELDS) + statValue(row, DL_LOSS_FIELDS), display: (row) => String(statValue(row, DL_WIN_FIELDS) + statValue(row, DL_LOSS_FIELDS)) },
  { label: "WIN%", fields: DL_WIN_RATE_FIELDS, value: (row) => lineWinRate(row, DL_WIN_FIELDS, DL_LOSS_FIELDS, DL_WIN_RATE_FIELDS), display: (row) => `${lineWinRate(row, DL_WIN_FIELDS, DL_LOSS_FIELDS, DL_WIN_RATE_FIELDS).toFixed(1)}%` },
  { label: "QB HITS", fields: ["QB Hits"] },
  { label: "BLITZ", fields: ["Blitzes"] },
  { label: "TGTS AG", fields: ["Targets Against"] },
  { label: "CMP AG", fields: ["Completions Against"] },
  { label: "YDS AG", fields: ["Yards Against"] },
];
const columnValue = (row: PlayerStats, column: StatColumn) => column.value?.(row) ?? statValue(row, column.fields);
function profileStats(player: Player, row: PlayerStats, side: PlayerStatSide): ProfileStat[] {
  const position = String(side === "offense" ? player.Pos : player.DefPos).trim().toUpperCase();
  const stat = (label: string, fields: string[]) => profileStat(row, label, fields);
  const average = (yards: string[], attempts: string[]) => {
    const count = statValue(row, attempts);
    const calculate = (candidate: PlayerStats) => {
      const candidateCount = statValue(candidate, attempts);
      return candidateCount ? statValue(candidate, yards) / candidateCount : 0;
    };
    return { label: "AVG", value: (count ? statValue(row, yards) / count : 0).toFixed(1), rankValue: calculate };
  };

  if (side === "defense") {
    if (["DB", "CB", "S", "FS", "SS"].includes(position)) return [stat("TKL", ["Tackles", "Total Tackles", "TOT"]), stat("DFL", ["DFL", "Defl", "Deflections", "Passes Defended", "PassDeflections"]), stat("INT", ["INT", "Interceptions"])];
    if (["LB", "ILB", "OLB", "MLB"].includes(position)) return [stat("TKL", ["Tackles", "Total Tackles", "TOT"]), stat("SACK", ["Sacks", "Sack"]), stat("FF", ["FF", "Forced Fumbles", "ForcedFumbles"]), stat("INT", ["INT", "Interceptions"])];
    return [stat("TKL", ["Tackles", "Total Tackles", "TOT"]), stat("TFL", ["TFL", "Tackles For Loss", "TacklesForLoss"]), stat("SACK", ["Sacks", "Sack"]), stat("FF", ["FF", "Forced Fumbles", "ForcedFumbles"])];
  }

  if (position === "QB") return [stat("YDS", ["Passing Yards", "Pass Yards", "PassYards"]), stat("TD", ["Passing TD", "Pass TD", "TD Passes"]), stat("INT", ["Interceptions Thrown", "Pass INT"]), stat("QBR", ["QBR", "Passer Rating", "Rating", "RTG"])];
  if (position === "RB") return [stat("CAR", ["Carries", "Rushing Attempts", "Rush Attempts"]), stat("YDS", ["Yards", "Rushing Yards", "Rush Yards"]), stat("TD", RUSHING_TD_FIELDS), average(["Yards", "Rushing Yards", "Rush Yards"], ["Carries", "Rushing Attempts", "Rush Attempts"])];
  if (position === "WR" || position === "TE") return [stat("REC", ["Receptions", "REC"]), stat("YDS", ["Receiving Yards", "Rec Yards", "RecYards"]), stat("TD", ["Receiving TD", "Rec TD"]), average(["Receiving Yards", "Rec Yards", "RecYards"], ["Receptions", "REC"])];
  if (position === "K") return [stat("FG%", ["FG%", "Field Goal Percentage"]), stat("XP%", ["XP%", "Extra Point Percentage"]), stat("LNG", ["LNG", "Long", "Longest Field Goal"]), stat("PTS", ["PTS", "Points"])];
  const plays = offensiveLinePlays(row);
  const winRate = lineWinRate(row, OL_WIN_FIELDS, OL_LOSS_FIELDS, OL_WIN_RATE_FIELDS);
  return [{ label: "TOTAL PLAYS ON LINE", value: String(plays), rankValue: offensiveLinePlays }, { label: "WIN%", value: `${winRate.toFixed(1)}%`, rankValue: (candidate) => lineWinRate(candidate, OL_WIN_FIELDS, OL_LOSS_FIELDS, OL_WIN_RATE_FIELDS), rankEligible: (candidate) => offensiveLinePlays(candidate) > 0 }, stat("LEAD BLOCK", ["Lead Block", "Lead Blocks"])];
}
function teamName(team: LeagueTeam) { return String(team.Name || team.Team || team.Nickname || team.Abbrev || "Team"); }
function ordinal(rank: number) {
  const suffix = rank % 100 >= 11 && rank % 100 <= 13 ? "th" : rank % 10 === 1 ? "st" : rank % 10 === 2 ? "nd" : rank % 10 === 3 ? "rd" : "th";
  return `${rank}${suffix}`;
}
function leagueRanks(player: Player, row: PlayerStats, side: PlayerStatSide, stats: PlayerStats[]) {
  const selected = profileStats(player, row, side);
  return selected.map((stat) => {
    const value = stat.rankValue(row);
    const eligible = stat.rankEligible ? stat.rankEligible(row) : value > 0;
    const values = stats.filter((candidate) => stat.rankEligible ? stat.rankEligible(candidate) : stat.rankValue(candidate) > 0).map(stat.rankValue).sort((a, b) => b - a);
    const rank = values.findIndex((candidate) => candidate <= value) + 1;
    const tied = eligible && values.filter((candidate) => candidate === value).length > 1;
    return eligible && rank ? `${tied ? "Tied-" : ""}${ordinal(rank)}` : "Not ranked";
  });
}
function teamField(team: LeagueTeam, fields: string[]) { return statValue(team as PlayerStats, fields); }

function LeaderTable({ category, leaders, loading, error, onComplete, onPlayer, onTeam }: { category: Category; leaders: Leader[]; loading: boolean; error: string | null; onComplete?: () => void; onPlayer?: (player: Player) => void; onTeam?: (team: LeagueTeam) => void }) {
  return <section className="leader-group">
    <table className="leader-table">
      <thead><tr><th>{category.title}</th><th>{category.label}</th></tr></thead>
      <tbody>{loading || error || !leaders.length ? <tr><td className="leader-message" colSpan={2}>{loading ? "Loading leaders…" : error || "No statistics recorded yet."}</td></tr> : leaders.map((leader, index) => <tr key={`${category.title}-${leader.name}`}>
        <td className="leader-identity"><span className="rank">{index + 1}</span>{leader.player ? <PlayerImage player={leader.player} className="player-stats-image" /> : leader.image ? <img className="team-stats-logo" src={leader.image} alt="" /> : <span className="team-stats-logo-fallback">{leader.name.slice(0, 2)}</span>}<span>{leader.player && onPlayer ? <button className="player-name-button" type="button" onClick={() => onPlayer(leader.player!)}>{leader.name}</button> : leader.team && onTeam ? <button className="team-name-button" type="button" onClick={() => onTeam(leader.team!)}>{leader.name}</button> : <b>{leader.name}</b>}{leader.detail && <small>{leader.detail}</small>}</span></td>
        <td className="stat-value">{leader.value.toLocaleString(undefined, { maximumFractionDigits: 1 })}</td>
      </tr>)}</tbody>
    </table>
    {onComplete && !loading && !error && <div className="complete-link"><button type="button" onClick={onComplete}>Complete Leaders</button></div>}
  </section>;
}

function StatsSelect({ value, onChange, children, label }: { value: string; onChange?: (value: string) => void; children: React.ReactNode; label: string }) {
  return <label className="stats-select"><span className="sr-only">{label}</span><AppSelect value={value} onChange={(event) => onChange?.(event.target.value)}>{children}</AppSelect></label>;
}

function PlayerStatsProfile({ player, row, team, stats, onBack, seasons, seasonId, onSeasonChange, teams, loading, bioPlayer, error }: { bioPlayer?: Player; error: string | null; player: Player; row?: PlayerStats; team?: LeagueTeam; stats: PlayerStats[]; onBack: () => void; seasons: LeagueSeason[]; seasonId: string; onSeasonChange: (id: string) => void; teams: LeagueTeam[]; loading: boolean }) {
  const [tab, setTab] = useState<PlayerProfileTab>("Overview");
  const [statSide, setStatSide] = useState<PlayerStatSide>("offense");
  const [recentGames, setRecentGames] = useState<PlayerGame[]>([]);
  const [loadedGameSeason, setLoadedGameSeason] = useState("");
  const gamesLoading = loadedGameSeason !== seasonId;
  const [gamesError, setGamesError] = useState<string | null>(null);
  const seasonLabel = seasons.find(s => s.id === seasonId)?.name ?? "Season";
  const [gameStatTab, setGameStatTab] = useState<string>("Rushing");
  const name = String(player.Name || row?.Player || "Player");
  const summary = profileStats(player, row || {} as PlayerStats, statSide);
  const ranks = leagueRanks(player, row || {} as PlayerStats, statSide, stats);
  const offensePosition = String(player.Pos || "").trim().toUpperCase();
  const shownPosition = String(statSide === "offense" ? player.Pos || "" : player.DefPos || "DEF").trim().toUpperCase();
  const otherSide = statSide === "offense" ? "Defense" : "Offense";
  const logo = String(team?.Logo || "");
  const isRunningBack = statSide === "offense" && shownPosition === "RB";
  const isQuarterback = statSide === "offense" && shownPosition === "QB";
  const isReceiver = statSide === "offense" && (shownPosition === "WR" || shownPosition === "TE");
  const isDefensive = statSide === "defense";
  useEffect(() => {
    if (!seasonId) return;
    let active = true;

    // Historical game teams come from the stats row, never today's roster.
    getPlayerGames(name, undefined, seasonId).then(({ games }) => {
      if (!active) return;
      setRecentGames(games);
      setGamesError(null);
      setGameStatTab(offensePosition === "QB" ? "Passing" : ["WR", "TE"].includes(offensePosition) ? "Receiving" : "Rushing");
    }).catch(error => { if (active) { setRecentGames([]); setGamesError(error.message); } }).finally(() => { if (active) setLoadedGameSeason(seasonId); });
    return () => { active = false; };
  }, [seasonId, offensePosition, name]);
  const rbGroups = [
    { title: "RUSHING", stats: [{ label: "YDS/G", fields: ["Rushing Yards Per Game"] }, ...[5, 10, 20, 30, 50].map(mark => ({ label: `${mark}+`, fields: [`Rush ${mark}+`] })), { label: "CAR", fields: ["Carries", "Rushing Attempts", "Rush Attempts"] }, { label: "YDS", fields: ["Yards", "Rushing Yards", "Rush Yards"] }, { label: "AVG", value: summary.find((item) => item.label === "AVG")?.value || "0.0" }, { label: "TD", fields: RUSHING_TD_FIELDS }, { label: "LNG", fields: ["Long", "LNG"] }] },
    { title: "RECEIVING", stats: [{ label: "YDS/G", fields: ["Receiving Yards Per Game"] }, { label: "REC", fields: ["Receptions", "REC"] }, { label: "YDS", fields: ["Receiving Yards", "Rec Yards", "RecYards"] }, { label: "AVG", value: (statValue(row || {} as PlayerStats, ["Receptions", "REC"]) ? statValue(row || {} as PlayerStats, ["Receiving Yards", "Rec Yards", "RecYards"]) / statValue(row || {} as PlayerStats, ["Receptions", "REC"]) : 0).toFixed(1) }, { label: "TD", fields: ["Receiving TD", "Rec TD"] }, { label: "LNG", fields: ["Receiving Long", "Rec Long"] }] },
    { title: "FUMBLES", stats: [{ label: "FUM", fields: ["Fum", "Fumbles"] }, { label: "LST", fields: ["Fum Lost", "Fumbles Lost"] }] },
  ];
  const qbGroups = [
    { title: "PASSING", stats: [{ label: "YDS/G", fields: ["Passing Yards Per Game"] }, { label: "CMP", fields: ["Completions", "Pass Completions", "CMP"] }, { label: "ATT", fields: ["Passing Attempts", "Pass Attempts", "ATT"] }, { label: "CMP%", value: (statValue(row || {} as PlayerStats, ["Passing Attempts", "Pass Attempts", "ATT"]) ? statValue(row || {} as PlayerStats, ["Completions", "Pass Completions", "CMP"]) / statValue(row || {} as PlayerStats, ["Passing Attempts", "Pass Attempts", "ATT"]) * 100 : 0).toFixed(1) }, { label: "YDS", fields: ["Passing Yards", "Pass Yards", "PassYards"] }, { label: "AVG", value: (statValue(row || {} as PlayerStats, ["Passing Attempts", "Pass Attempts", "ATT"]) ? statValue(row || {} as PlayerStats, ["Passing Yards", "Pass Yards", "PassYards"]) / statValue(row || {} as PlayerStats, ["Passing Attempts", "Pass Attempts", "ATT"]) : 0).toFixed(1) }, { label: "TD", fields: ["Passing TD", "Pass TD", "TD Passes"] }, { label: "INT", fields: ["Interceptions Thrown", "Pass INT"] }, { label: "LNG", fields: ["Passing Long", "Pass Long"] }, { label: "SACK", fields: ["Sacked", "Times Sacked"] }, { label: "RTG", fields: ["QBR", "Passer Rating", "Rating", "RTG"] }, { label: "PRESS", fields: ["QB Pressures Taken"] }, { label: "HITS", fields: ["QB Hits Taken"] }] },
    rbGroups[0],
  ];
  const receiverGroups = [
    { title: "RECEIVING", stats: [{ label: "YDS/G", fields: ["Receiving Yards Per Game"] }, { label: "REC", fields: ["Receptions", "REC"] }, { label: "TGTS", fields: ["Targets", "Receiving Targets"] }, { label: "YDS", fields: ["Receiving Yards", "Rec Yards", "RecYards"] }, { label: "AVG", value: (statValue(row || {} as PlayerStats, ["Receptions", "REC"]) ? statValue(row || {} as PlayerStats, ["Receiving Yards", "Rec Yards", "RecYards"]) / statValue(row || {} as PlayerStats, ["Receptions", "REC"]) : 0).toFixed(1) }, { label: "TD", fields: ["Receiving TD", "Rec TD"] }, { label: "LNG", fields: ["Receiving Long", "Rec Long"] }, { label: "FD", fields: ["Receiving First Downs", "Rec First Downs"] }] },
    rbGroups[0],
    rbGroups[2],
  ];
  const defenseGroups = defensiveStatGroups(shownPosition);
  const defensiveGroups = defenseGroups.map(group => ({ title: group.label.toUpperCase(), stats: group.metrics.map(metric => ({
    label: metric.label,
    value: defensiveStatValue(defensiveSeasonStats(row || {}), metric.field).toLocaleString(undefined, { minimumFractionDigits: metric.decimals ?? 0, maximumFractionDigits: metric.decimals ?? 0 }),
  })) }));
  const overviewGroups = isDefensive ? defensiveGroups : isQuarterback ? qbGroups : isReceiver ? receiverGroups : isRunningBack ? rbGroups : null;
  const gameTabs: readonly string[] = isDefensive ? defenseGroups.map(group => group.label) : isQuarterback ? ["Passing", "Rushing"] : isReceiver ? ["Receiving", "Rushing", "Fumbles"] : ["Rushing", "Receiving", "Fumbles"];
  // Resolve the side immediately, without waiting on a network request or effect.
  const activeGameTab = gameTabs.includes(gameStatTab) ? gameStatTab : gameTabs[0];
  const defenseGameGroup = defenseGroups.find(group => group.label === activeGameTab) || defenseGroups[0];
  const recentColumns = isDefensive ? defenseGameGroup.metrics.map(metric => metric.label) : activeGameTab === "Passing" ? ["CMP", "ATT", "YDS", "CMP%", "AVG", "TD", "INT", "LNG", "SACK"] : activeGameTab === "Receiving" ? ["REC", "TGTS", "YDS", "AVG", "TD", "LNG", "FD"] : activeGameTab === "Fumbles" ? ["FUM", "LST"] : ["CAR", "YDS", "AVG", "TD", "LNG", "5+", "10+", "20+", "30+", "50+"];
  const recentValues = (game: PlayerGame) => isDefensive ? defenseGameGroup.metrics.map(metric => defensiveStatValue(defensiveGameStats(game), metric.field).toLocaleString(undefined, { minimumFractionDigits: metric.decimals ?? 0, maximumFractionDigits: metric.decimals ?? 0 })) : activeGameTab === "Passing" ? [game.passing.completions, game.passing.attempts, game.passing.yards, game.passing.attempts ? (game.passing.completions / game.passing.attempts * 100).toFixed(1) : "0.0", game.passing.attempts ? (game.passing.yards / game.passing.attempts).toFixed(1) : "0.0", game.passing.touchdowns, game.passing.interceptions, game.passing.long, game.passing.sacks] : activeGameTab === "Receiving" ? [game.receiving.receptions, game.receiving.targets, game.receiving.yards, game.receiving.receptions ? (game.receiving.yards / game.receiving.receptions).toFixed(1) : "0.0", game.receiving.touchdowns, game.receiving.long, game.receiving.firstDowns] : activeGameTab === "Fumbles" ? [game.fumbles.total, game.fumbles.lost] : [game.rushing.carries, game.rushing.yards, game.rushing.carries ? (game.rushing.yards / game.rushing.carries).toFixed(1) : "0.0", game.rushing.touchdowns, game.rushing.long, ...([5, 10, 20, 30, 50] as const).map(mark => game.rushing[`rushes${mark}Plus`] ?? 0)];
  return <main className="player-detail-page">
    <button className="profile-back" type="button" onClick={onBack}>← Back to league leaders</button>
    <section className="player-detail-hero">
      <div className="player-detail-art"><div className="glass-line glass-line-one" /><div className="glass-line glass-line-two" />{logo && <img className="player-detail-watermark" src={logo} alt="" />}<PlayerImage player={player} className="player-detail-photo" fallback={<div className="player-detail-initials">{name.split(" ").map((part) => part[0]).join("").slice(0, 2)}</div>} /></div>
      <div className="player-detail-name"><span>{shownPosition || "PLAYER"}</span><h1>{name}</h1><p>{logo && <img src={logo} alt="" />} <b>{teamName(team || {})}</b> · {shownPosition || "--"}</p><button className="player-stat-side-toggle" aria-pressed={statSide === "defense"} type="button" onClick={() => setStatSide(statSide === "offense" ? "defense" : "offense")}>View {otherSide} Stats</button></div>
      <dl className="player-detail-facts"><div><dt>SIZE</dt><dd>{String(player.Size || "—")}</dd></div><div><dt>TEAM</dt><dd>{teamName(team || {})}</dd></div><div><dt>POSITION</dt><dd>{shownPosition || "—"}</dd></div><div><dt>STATUS</dt><dd><i /> Active</dd></div></dl>
    </section>
    <section className="player-featured-stats"><h2>{seasonLabel.toUpperCase()} REGULAR SEASON {statSide.toUpperCase()} STATS</h2><div>{summary.map(({ label, value }, index) => <article key={label}><span>{label}</span><strong>{value}</strong><small>{ranks[index]}</small></article>)}</div></section>
    <nav className="player-detail-tabs">{(["Overview", "News", "Stats", "Bio", "Splits", "Game Log"] as PlayerProfileTab[]).map((item) => <button className={tab === item ? "active" : ""} type="button" onClick={() => setTab(item)} key={item}>{item}</button>)}</nav>
    {tab !== "Game Log" && tab !== "Stats" && tab !== "News" && <div className="season-row"><SeasonSelect seasons={seasons} seasonId={seasonId} onChange={onSeasonChange} /></div>}
    {loading && <p role="status">Loading season statistics…</p>}
    {tab === "Bio" ? <PlayerBio player={bioPlayer} season={seasonLabel} loading={loading} error={error} /> : tab === "News" ? <PlayerNews name={name} /> : tab === "Stats" ? <PlayerCareerStats name={name} position={shownPosition} side={statSide} /> : tab === "Game Log" ? <PlayerGameLog position={shownPosition} side={statSide} games={recentGames} loading={gamesLoading || loading} error={gamesError} teams={teams} seasons={seasons} seasonId={seasonId} onSeasonChange={onSeasonChange} /> : tab === "Overview" ? <div className="player-overview-grid"><section><header><h3>{seasonLabel} {shownPosition || "Player"} Statistics</h3></header>{overviewGroups ? <div className="player-stat-table-scroll"><table className="rb-overview-table"><thead><tr><th rowSpan={2}>STATS</th>{overviewGroups.map((group) => <th key={group.title} colSpan={group.stats.length}>{group.title}</th>)}</tr><tr>{overviewGroups.flatMap((group) => group.stats.map((stat) => <th key={`${group.title}-${stat.label}`}>{stat.label}</th>))}</tr></thead><tbody><tr><td>Regular Season</td>{overviewGroups.flatMap((group) => group.stats.map((stat) => <td key={`${group.title}-${stat.label}`}>{"value" in stat ? stat.value : displayStat(row || {} as PlayerStats, stat.fields)}</td>))}</tr></tbody></table></div> : <div className="player-stat-table-scroll"><table><thead><tr><th>STATS</th>{summary.map(({ label }) => <th key={label}>{label}</th>)}</tr></thead><tbody><tr><td>Regular Season</td>{summary.map(({ label, value }) => <td key={label}>{value}</td>)}</tr></tbody></table></div>}</section><section><header><h3>Recent Games</h3></header>{overviewGroups && <nav className={`recent-game-tabs${isDefensive ? " recent-game-tabs--defense" : ""}`} aria-label="Recent game statistic category">{gameTabs.map((item) => <button type="button" className={activeGameTab === item ? "active" : ""} onClick={() => setGameStatTab(item)} key={item}>{item}</button>)}</nav>}{overviewGroups && recentGames.length ? <div className="player-stat-table-scroll"><table className="recent-games-table"><thead><tr><th>WEEK</th><th>OPP</th><th>RESULT</th>{recentColumns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{recentGames.map((game) => <tr key={game.gameId}><td>{game.week || "—"}</td><td>{game.location} {game.opponent}</td><td className={game.result.startsWith("W") ? "game-result-win" : "game-result-loss"}>{game.result}</td>{recentValues(game).map((value, index) => <td key={`${game.gameId}-${recentColumns[index]}`}>{value}</td>)}</tr>)}</tbody></table></div> : <div className="empty-profile-state">{gamesLoading && overviewGroups ? "Loading completed games…" : "Game-by-game statistics will appear after completed games."}</div>}</section></div> : <section className="player-tab-stub"><span>{tab.toUpperCase()}</span><h2>{tab} coming soon</h2><p>This player section is ready for future league data.</p></section>}
  </main>;
}

function TeamCompleteTable({ mode, rows, onBack, onMode, onTeam, seasonPicker }: { seasonPicker: React.ReactNode; mode: "total" | "passing" | "rushing" | "defense" | "sacks" | "turnovers" | "special"; rows: TeamTotal[]; onBack: () => void; onMode: (mode: CompleteView) => void; onTeam: (team: LeagueTeam) => void }) {
  const [sort, setSort] = useState<CompleteSort>({ column: "stat-0", direction: "desc" });
  const defensive = mode === "defense" || mode === "sacks";
  const special = mode === "special";
  const groups = mode === "turnovers" ? [{ label: "", columns: ["DIFF"] }, { label: "TAKEAWAYS", columns: ["INT", "FUM", "TOTAL"] }, { label: "GIVEAWAYS", columns: ["INT", "FUM", "TOTAL"] }]
    : special ? [{ label: "KICKOFFS", columns: ["ATT", "YDS", "AVG", "LNG", "TD"] }, { label: "PUNTS", columns: ["ATT", "YDS", "AVG", "LNG", "TD", "FC"] }]
    : [{ label: "TOTAL", columns: ["YDS", "YDS/G"] }, { label: "PASSING", columns: ["YDS", "YDS/G"] }, { label: "RUSHING", columns: ["YDS", "YDS/G"] }, { label: "POINTS", columns: ["PTS", "PTS/G"] }];
  const values = (row: TeamTotal) => {
    const sum = (fields: string[]) => row.rows.reduce((n, stat) => n + statValue(stat, fields), 0);
    if (special) {
      const kickAtt = sum(["Kick Return Attempts", "Kickoff Return Attempts", "KR ATT", "KRT"]); const kickYds = sum(["Kick Return Yards", "Kickoff Return Yards", "KR YDS"]);
      const puntAtt = sum(["Punt Return Attempts", "PR ATT", "PRT"]); const puntYds = sum(["Punt Return Yards", "PR YDS"]);
      return [kickAtt, kickYds, kickAtt ? kickYds / kickAtt : 0, sum(["Kick Return Long", "KR LNG"]), sum(["Kick Return TD", "KR TD"]), puntAtt, puntYds, puntAtt ? puntYds / puntAtt : 0, sum(["Punt Return Long", "PR LNG"]), sum(["Punt Return TD", "PR TD"]), sum(["Punt Fair Catches", "Fair Catches", "FC"])];
    }
    if (mode === "turnovers") return [row.turnoverDiff, row.interceptions, row.fumbleRecoveries, row.takeaways, row.interceptionsThrown, row.fumblesLost, row.giveaways];
    const perGame = (total: number) => row.gp ? total / row.gp : 0;
    if (defensive) return [row.allowed, perGame(row.allowed), row.allowedPassing, perGame(row.allowedPassing), row.allowedRushing, perGame(row.allowedRushing), row.pointsAllowed, perGame(row.pointsAllowed)];
    return [row.total, perGame(row.total), row.passing, perGame(row.passing), row.rushing, perGame(row.rushing), row.points, perGame(row.points)];
  };
  const changeSort = (column: string) => setSort((current) => ({ column, direction: current.column === column && current.direction === "desc" ? "asc" : "desc" }));
  const sortedRows = [...rows].sort((a, b) => {
    const comparison = sort.column === "team"
      ? teamName(a.team).localeCompare(teamName(b.team))
      : sort.column === "gp"
        ? a.gp - b.gp
        : values(a)[number(sort.column.replace("stat-", ""))] - values(b)[number(sort.column.replace("stat-", ""))];
    return (sort.direction === "asc" ? comparison : -comparison) || teamName(a.team).localeCompare(teamName(b.team));
  });
  const sortHeader = (label: string, column: string) => <th aria-sort={sort.column === column ? sort.direction === "asc" ? "ascending" : "descending" : "none"}><button className="stat-sort-button" type="button" onClick={() => changeSort(column)}>{label} {sort.column === column && <span aria-hidden="true">{sort.direction === "desc" ? "↓" : "↑"}</span>}</button></th>;
  let statisticIndex = 0;
  return <section className="team-complete-view"><div className="team-stat-nav" role="tablist" aria-label="Team statistic category"><button role="tab" aria-selected={!defensive && !special && mode !== "turnovers"} className={!defensive && !special && mode !== "turnovers" ? "active" : ""} type="button" onClick={() => onMode("team-total")}>Offense</button><button role="tab" aria-selected={defensive} className={defensive ? "active" : ""} type="button" onClick={() => onMode("team-defense")}>Defense</button><button role="tab" aria-selected={special} className={special ? "active" : ""} type="button" onClick={() => onMode("special-teams")}>Special Teams</button><button role="tab" aria-selected={mode === "turnovers"} className={mode === "turnovers" ? "active" : ""} type="button" onClick={() => onMode("team-turnovers")}>Turnovers</button></div><div className="team-stat-filters">{mode !== "turnovers" && <StatsSelect label="Statistic category" value={special ? "returning" : "total"}><option value={special ? "returning" : "total"}>{special ? "Returning" : "Total"}</option></StatsSelect>}{seasonPicker}</div><button className="team-table-back" type="button" onClick={onBack}>← Back to stat leaders</button><div className="complete-leaders-table-scroll"><table className={`team-complete-table team-complete-table--${mode}`}><thead><tr><th colSpan={2} /><>{groups.map((group) => <th className="team-stat-group" colSpan={group.columns.length} key={group.label || "diff"}>{group.label}</th>)}</></tr><tr>{sortHeader("TEAM", "team")}{sortHeader("GP", "gp")}{groups.flatMap((group) => group.columns.map((column) => { const index = statisticIndex++; return <th key={`${group.label}-${column}-${index}`} aria-sort={sort.column === `stat-${index}` ? sort.direction === "asc" ? "ascending" : "descending" : "none"}><button className="stat-sort-button" type="button" onClick={() => changeSort(`stat-${index}`)}>{column} {sort.column === `stat-${index}` && <span aria-hidden="true">{sort.direction === "desc" ? "↓" : "↑"}</span>}</button></th>; }))}</tr></thead><tbody>{sortedRows.map((row) => <tr key={teamName(row.team)}><td><button className="team-table-name team-name-button" type="button" onClick={() => onTeam(row.team)}>{row.team.Logo && <img src={String(row.team.Logo)} alt="" />}{teamName(row.team)}</button></td><td>{row.gp}</td>{values(row).map((value, index) => <td key={index}>{Number.isInteger(value) ? value.toLocaleString() : value.toFixed(1)}</td>)}</tr>)}</tbody></table></div></section>;
}

export function LeagueStats({ teams: initialTeams, games: initialGames = [], onTeam, requestedPlayer = null, onPlayerClose }: { teams: LeagueTeam[]; games?: LeagueGame[]; onTeam: (team: LeagueTeam) => void; requestedPlayer?: Player | null; onPlayerClose?: () => void }) {
  const [teams, setTeams] = useState(initialTeams);
  const [games, setGames] = useState(initialGames);
  const [seasons, setSeasons] = useState<LeagueSeason[]>([]);
  const [seasonId, setSeasonId] = useState("");
  const [teamStats, setTeamStats] = useState<TeamSeasonStats[]>([]);
  const [activeView, setActiveView] = useState<StatsView>("Player");
  const [stats, setStats] = useState<PlayerStats[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [teamDefenseStats, setTeamDefenseStats] = useState<TeamDefenseStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [completeView, setCompleteView] = useState<CompleteView>(null);
  const [filter, setFilter] = useState("");
  const [completeSort, setCompleteSort] = useState<CompleteSort>({ column: "Yards", direction: "desc" });
  const [entrySortColumn, setEntrySortColumn] = useState("YDS");
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(requestedPlayer);

  const changeSeason = (id: string) => {
    setLoading(true); setError(null); setStats([]); setTeamStats([]); setTeamDefenseStats([]); setGames([]); setTeams([]); setSeasonId(id);
  };
  const openTeam = (team: LeagueTeam) => onTeam({ ...team, StatsSeasonId: seasonId });
  const seasonPicker = <SeasonSelect seasons={seasons} seasonId={seasonId} onChange={changeSeason} />;

  useEffect(() => {
    let active = true;
    getSeasons().then(result => { if (active) { setSeasons(result.seasons); setSeasonId(result.seasons[0]?.id ?? ""); } })
      .catch(reason => { if (active) { setError(reason.message); setLoading(false); } });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!seasonId) return;
    let active = true;

    Promise.all([getPlayerStats(seasonId), getPlayers(seasonId), getTeamDefenseStats(seasonId), getTeams(seasonId), getGamesList(seasonId), getTeamSeasonStats(seasonId)]).then(([statsResult, playersResult, defenseResult, teamsResult, gamesResult, teamResult]) => {
      if (!active) return;
      setStats(statsResult.playerStats); setPlayers(playersResult.players); setTeamDefenseStats(defenseResult.teamDefenseStats);
      setTeams(teamsResult.teams as LeagueTeam[]); setGames(gamesResult.games as LeagueGame[]); setTeamStats(teamResult.teamStats);
    }).catch(reason => { if (active) setError(reason.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [seasonId]);

  const statsPlayers = useMemo(() => players.map((player) => {
    const team = teams.find((candidate) => [candidate.Abbrev, candidate.Team, candidate.Name]
      .some((value) => normalized(value) === normalized(player.Team)));
    return { ...player, jersey: String(team?.["Away Jersey Crop"] || player.jersey || "") };
  }), [players, teams]);
  const playerByName = useMemo(() => new Map(statsPlayers.map((player) => [normalized(player.Name), player])), [statsPlayers]);
  const teamByKey = useMemo(() => new Map(teams.flatMap((team) => [team.Abbrev, team.Team, team.Name].filter(Boolean).map((value) => [normalized(value), team] as const))), [teams]);
  const teamTotals = useMemo<TeamTotal[]>(() => {
    const rowsForTeam = (team: LeagueTeam) => {
      const keys = [team.Abbrev, team.Team, team.Name].filter(Boolean).map(normalized);
      return stats.filter((row) => keys.includes(normalized(playerByName.get(normalized(row.Player))?.Team)));
    };
    return teams.map((team) => {
      const keys = [team.Abbrev, team.Team, team.Name].filter(Boolean).map(normalized);
      const rows = rowsForTeam(team);

      const recorded = teamStats.find(row => row.teamId === team.id);
      const passing = recorded?.passing ?? 0;
      const rushing = recorded?.rushing ?? 0;
      const completedGames = games.filter((game) => /^\d+$/.test(String(game.Week)) && /^(FINAL|F)$/i.test(String(game.Qtr).trim()) && [game.Home, game.Away].some((value) => keys.includes(normalized(value))));
      const defense = teamDefenseStats.find((row) => keys.includes(normalized(row.team)));
      const allowedPassing = defense?.passingYardsAllowed ?? 0;
      const allowedRushing = defense?.rushingYardsAllowed ?? 0;
      const interceptions = recorded?.interceptions ?? 0;
      const fumbleRecoveries = recorded?.fumbleRecoveries ?? 0;
      const interceptionsThrown = recorded?.interceptionsThrown ?? 0;
      const fumblesLost = recorded?.fumblesLost ?? 0;
      const takeaways = interceptions + fumbleRecoveries;
      const giveaways = interceptionsThrown + fumblesLost;
      const points = completedGames.reduce((total, game) => total + number(keys.includes(normalized(game.Home)) ? game.HomeScore : game.AwayScore), 0) || teamField(team, ["PF", "Points For", "Points"]);
      const pointsAllowed = completedGames.reduce((total, game) => total + number(keys.includes(normalized(game.Home)) ? game.AwayScore : game.HomeScore), 0) || teamField(team, ["PA", "Points Against", "Points Allowed"]);
      return { team, rows, gp: recorded?.gp ?? completedGames.length, passing, rushing, total: passing + rushing, points, pointsAllowed, sacks: recorded?.sacks ?? 0, interceptions, fumbleRecoveries, takeaways, interceptionsThrown, fumblesLost, giveaways, turnoverDiff: takeaways - giveaways, allowedPassing, allowedRushing, allowed: allowedPassing + allowedRushing };
    });
  }, [teams, games, stats, playerByName, teamDefenseStats, teamStats]);
  const leadersFor = (category: Category): Leader[] => {
    if (activeView === "Player") return stats.map((row) => ({ row, player: playerByName.get(normalized(row.Player)), value: statValue(row, category.fields) })).filter(({ player, value }) => value > 0 && (!category.positions || category.positions.includes(String(player?.Pos || "").toUpperCase()))).sort((a, b) => b.value - a.value).slice(0, 5).map(({ row, player, value }) => ({ name: row.Player, detail: String(player?.Team || ""), player, value }));
    const totals = new Map<string, number>();
    stats.forEach((row) => { const player = playerByName.get(normalized(row.Player)); const key = normalized(player?.Team); if (key) totals.set(key, (totals.get(key) || 0) + statValue(row, category.fields)); });
    return [...totals].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key, value]) => { const team = teamByKey.get(key); return { name: team ? teamName(team) : statsPlayers.find((player) => normalized(player.Team) === key)?.Team || key.toUpperCase(), image: String(team?.Logo || ""), value }; });
  };
  const teamLeadersFor = (category: Category): Leader[] => teamTotals.filter((row) => category.fields[0] !== "allowed" || row.gp > 0).map((row) => {
    const key = category.fields[0] as "total" | "passing" | "rushing" | "sacks" | "turnoverDiff" | "allowed";
    const raw = row[key] as number;
    return { name: teamName(row.team), image: String(row.team.Logo || ""), team: row.team, value: ["total", "passing", "rushing", "allowed"].includes(key) ? (row.gp ? raw / row.gp : 0) : raw };
  }).filter(({ value }) => category.fields[0] === "allowed" || value > 0).sort((a, b) => category.title === "YARDS ALLOWED" ? a.value - b.value : b.value - a.value).slice(0, 5);
  const completeColumns: StatColumn[] = completeView === "passing" ? PASSING_COLUMNS : completeView === "rushing" ? RUSHING_COLUMNS : completeView === "receiving" ? RECEIVING_COLUMNS : completeView === "blocking" ? BLOCKING_COLUMNS : DEFENSIVE_COLUMNS;
  const isOffenseComplete = completeView === "passing" || completeView === "rushing" || completeView === "receiving" || completeView === "blocking";
  const completeRows = stats.filter((row) => {
    if (filter && !normalized(row.Player).includes(normalized(filter))) return false;
    if (completeView === "receiving" || completeView === "passing") return hasSeasonActivity(row, completeView);
    return completeColumns.slice(1).some((column) => columnValue(row, column) > 0);
  }).sort((a, b) => {
    if (completeSort.column === "RK") {
      const entryColumn = completeColumns.find((candidate) => candidate.label === entrySortColumn) || completeColumns[0];
      const comparison = columnValue(a, entryColumn) - columnValue(b, entryColumn);
      return (completeSort.direction === "asc" ? comparison : -comparison) || String(a.Player).localeCompare(String(b.Player));
    }
    if (completeSort.column === "Player") {
      const comparison = String(a.Player).localeCompare(String(b.Player));
      return completeSort.direction === "asc" ? comparison : -comparison;
    }
    if (completeSort.column === "POS") {
      const position = (row: PlayerStats) => completeView === "tackling" ? playerByName.get(normalized(row.Player))?.DefPos : playerByName.get(normalized(row.Player))?.Pos;
      const comparison = String(position(a) || "").localeCompare(String(position(b) || ""));
      return (completeSort.direction === "asc" ? comparison : -comparison) || String(a.Player).localeCompare(String(b.Player));
    }
    const column = completeColumns.find((candidate) => candidate.label === completeSort.column) || completeColumns[0];
    const comparison = columnValue(a, column) - columnValue(b, column);
    return (completeSort.direction === "asc" ? comparison : -comparison) || String(a.Player).localeCompare(String(b.Player));
  });
  const sortCompleteRows = (column: string) => setCompleteSort((current) => ({ column, direction: current.column === column && current.direction === "desc" ? "asc" : "desc" }));
  const openCompleteView = (view: Exclude<CompleteView, null>, column: string) => { setEntrySortColumn(column); setCompleteSort({ column, direction: "desc" }); setCompleteView(view); };
  const teamMode = completeView === "special-teams" ? "special" : completeView?.startsWith("team-") ? completeView.slice(5) as "total" | "passing" | "rushing" | "defense" | "sacks" | "turnovers" : null;
  const completeTitle = completeView === "tackling" ? "AFL Player Defense Stats" : isOffenseComplete ? `AFL Player ${completeView[0].toUpperCase() + completeView.slice(1)} Stats` : completeView ? "AFL Player Stat Leaders" : "AFL Stat Leaders";

  if (selectedPlayer) {
    const profilePlayer = playerByName.get(normalized(selectedPlayer.Name)) || selectedPlayer;
    const row = stats.find((item) => normalized(item.Player) === normalized(profilePlayer.Name));
    const team = teamByKey.get(normalized(profilePlayer.Team));
    return <PlayerStatsProfile key={profilePlayer.Name} player={profilePlayer} row={loading ? undefined : row} team={team} stats={loading ? [] : stats} onBack={() => { setSelectedPlayer(null); onPlayerClose?.(); }} seasons={seasons} seasonId={seasonId} onSeasonChange={changeSeason} teams={teams} loading={loading} bioPlayer={loading ? undefined : playerByName.get(normalized(selectedPlayer.Name))} error={error} />;
  }

  return <main className="league-stats-card">
    <header className="league-stats-heading"><div><span>LEAGUE STATISTICS</span><h1>{teamMode ? `AFL Team ${teamMode === "total" ? "Total Offense" : teamMode === "defense" ? "Total Defense" : teamMode === "special" ? "Returning" : teamMode[0].toUpperCase() + teamMode.slice(1)} Stats` : completeTitle}</h1></div><StatsSelect label="Statistics view" value={activeView} onChange={(value) => { setActiveView(value as StatsView); setCompleteView(null); }}><option value="Player">Player Statistics</option><option value="Team">Team Statistics</option></StatsSelect></header>
    <div className="stats-tabs" role="tablist">{(["Player", "Team"] as StatsView[]).map((view) => <button className={`stats-tab ${activeView === view ? "active" : ""}`} key={view} type="button" onClick={() => { setActiveView(view); setCompleteView(null); }}>{view}</button>)}</div>
    {(!teamMode || loading || error) && <div className="season-row">{seasonPicker}</div>}
    {loading || error ? <p role="status">{loading ? "Loading season statistics…" : error}</p> : teamMode ? <TeamCompleteTable mode={teamMode} rows={[...teamTotals].sort((a, b) => teamMode === "defense" ? a.allowed - b.allowed : teamMode === "turnovers" ? b.turnoverDiff - a.turnoverDiff : teamMode === "special" ? b.rows.reduce((n, stat) => n + statValue(stat, ["Kick Return Yards", "Kickoff Return Yards", "KR YDS"]), 0) - a.rows.reduce((n, stat) => n + statValue(stat, ["Kick Return Yards", "Kickoff Return Yards", "KR YDS"]), 0) : b.total - a.total)} onBack={() => setCompleteView(null)} onMode={setCompleteView} onTeam={openTeam} seasonPicker={seasonPicker} /> : completeView ? <section className="complete-rushing-leaders"><div className="player-stat-nav" role="tablist" aria-label="Player statistic category">{(["Offense", "Defense", "Scoring", "Special Teams"] as const).map((label) => { const active = label === "Offense" ? isOffenseComplete : label === "Defense" ? completeView === "tackling" : label === "Scoring" ? completeView === "scoring" : completeView === "player-special"; return <button role="tab" aria-selected={active} className={active ? "active" : ""} type="button" key={label} onClick={() => label === "Offense" ? openCompleteView("rushing", "YDS") : label === "Defense" ? openCompleteView("tackling", "TKL") : setCompleteView(label === "Scoring" ? "scoring" : "player-special")}>{label}</button>; })}</div>{isOffenseComplete || completeView === "tackling" ? <>{isOffenseComplete && <div className="offense-stat-nav" role="tablist" aria-label="Offensive statistic category">{(["passing", "rushing", "receiving", "blocking"] as const).map((view) => <button role="tab" aria-selected={completeView === view} className={completeView === view ? "active" : ""} type="button" key={view} onClick={() => openCompleteView(view, view === "blocking" ? "PLAYS" : "YDS")}>{view[0].toUpperCase() + view.slice(1)}</button>)}</div>}<div className="complete-leaders-tools"><button type="button" onClick={() => setCompleteView(null)}>← Back to stat leaders</button><label><span>Filter players</span><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Player name" /></label></div><div className="complete-leaders-table-scroll"><table className="complete-leaders-table"><thead><tr><th aria-sort={completeSort.column === "RK" ? completeSort.direction === "asc" ? "ascending" : "descending" : "none"}><button className="stat-sort-button" type="button" onClick={() => sortCompleteRows("RK")}>RK {completeSort.column === "RK" && <span aria-hidden="true">{completeSort.direction === "desc" ? "↓" : "↑"}</span>}</button></th><th aria-sort={completeSort.column === "Player" ? completeSort.direction === "asc" ? "ascending" : "descending" : "none"}><button className="stat-sort-button" type="button" onClick={() => sortCompleteRows("Player")}>NAME {completeSort.column === "Player" && <span aria-hidden="true">{completeSort.direction === "desc" ? "↓" : "↑"}</span>}</button></th><th aria-sort={completeSort.column === "POS" ? completeSort.direction === "asc" ? "ascending" : "descending" : "none"}><button className="stat-sort-button" type="button" onClick={() => sortCompleteRows("POS")}>POS {completeSort.column === "POS" && <span aria-hidden="true">{completeSort.direction === "desc" ? "↓" : "↑"}</span>}</button></th>{completeColumns.map((column) => <th key={column.label} aria-sort={completeSort.column === column.label ? completeSort.direction === "asc" ? "ascending" : "descending" : "none"}><button className="stat-sort-button" type="button" onClick={() => sortCompleteRows(column.label)}>{column.label} {completeSort.column === column.label && <span aria-hidden="true">{completeSort.direction === "desc" ? "↓" : "↑"}</span>}</button></th>)}</tr></thead><tbody>{completeRows.map((row, index) => { const player = playerByName.get(normalized(row.Player)); return <tr key={row.Player}><td>{index + 1}</td><td className="complete-leader-player"><PlayerImage player={player || {}} className="player-stats-image" /><button className="player-name-button" type="button" onClick={() => player && setSelectedPlayer(player)}>{row.Player}</button></td><td>{String((completeView === "tackling" ? player?.DefPos : player?.Pos) || "—")}</td>{completeColumns.map((column) => <td key={column.label}>{column.display?.(row) ?? displayStat(row, column.fields)}</td>)}</tr>; })}</tbody></table></div></> : <div className="player-stats-stub" role="status"><h2>{completeView === "scoring" ? "Scoring" : "Special Teams"}</h2><p>Player leaders for this category are coming soon.</p><button type="button" onClick={() => setCompleteView(null)}>← Back to stat leaders</button></div>}</section> : <div className="stats-leader-grid"><section><h2>Offensive Leaders</h2>{(activeView === "Team" ? TEAM_OFFENSE : OFFENSE).map((category) => <LeaderTable key={category.title} category={category} leaders={activeView === "Team" ? teamLeadersFor(category) : leadersFor(category)} loading={loading} error={error} onPlayer={setSelectedPlayer} onTeam={openTeam} onComplete={activeView === "Team" ? () => setCompleteView("team-total") : () => openCompleteView(category.title.toLowerCase() as "passing" | "rushing" | "receiving", "YDS")} />)}</section><section><h2>Defensive Leaders</h2>{(activeView === "Team" ? TEAM_DEFENSE : DEFENSE).map((category) => <LeaderTable key={category.title} category={category} leaders={activeView === "Team" ? teamLeadersFor(category) : leadersFor(category)} loading={loading} error={error} onPlayer={setSelectedPlayer} onTeam={openTeam} onComplete={activeView === "Team" ? () => setCompleteView(category.title === "TURNOVERS" ? "team-turnovers" : "team-defense") : () => openCompleteView("tackling", category.label === "TOT" ? "TKL" : category.label)} />)}</section></div>}
    <p className="stats-updated">Statistics are updated after every completed game.</p>
  </main>;
}
