import { elapsedPlaySeconds } from "../../../web/src/components/league/gameplay/engine/playClock.js";
import { teamTurnoverFacts } from "./teamTurnovers.js";
type Row = Record<string, any>;
const n = (value: unknown) => Number(value) || 0;
const sum = (rows: Row[], field: string) => rows.reduce((total, row) => total + n(row[field]), 0);
const ratio = (a: number, b: number, scale = 1) => b ? a / b * scale : 0;
const integer = (value: number) => value.toLocaleString("en-US");
const decimal = (value: number) => value.toFixed(1);
const clock = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}`;

/** One comparison pool: the selected team's games and only those opponents in those games. */
export function teamComparison(teamId: string, games: Row[], plays: Row[]) {
  const side = (opponents: boolean) => {
    const offense = plays.filter(p => (p.offense_team_id === teamId) !== opponents);
    const defense = plays.filter(p => (p.defense_team_id === teamId) !== opponents);
    const snaps = offense.filter(p => !p.is_conversion && /^(Run|Pass|Spike|Kneel)$/i.test(p.play_type));
    const passes = snaps.filter(p => /^(Pass|Spike)$/i.test(p.play_type) && !p.is_sack);
    const complete = passes.filter(p => p.is_complete);
    const rushes = snaps.filter(p => /^(Run|Kneel)$/i.test(p.play_type) && !p.is_sack);
    const sacks = snaps.filter(p => p.is_sack);
    const punt = offense.filter(p => !p.is_conversion && p.play_type === "Punt");
    const fg = offense.filter(p => !p.is_conversion && p.play_type === "Field Goal" && !/XP/i.test(p.result ?? ""));
    const points = games.reduce((total, g) => total + n((g.home_team_id === teamId) !== opponents ? g.home_score : g.away_score), 0);
    const nonConversions = offense.filter(p => !p.is_conversion);
    const giveaways = nonConversions.map(p => teamTurnoverFacts(p as Parameters<typeof teamTurnoverFacts>[0]));
    const takeaways = defense.filter(p => !p.is_conversion).map(p => teamTurnoverFacts(p as Parameters<typeof teamTurnoverFacts>[0]));
    const downs = (down: number) => {
      const attempts = snaps.filter(p => p.down_before === down);
      const made = attempts.filter(p => p.is_first_down || p.is_touchdown).length;
      return { efficiency: `${made}-${attempts.length}`, pct: decimal(ratio(made, attempts.length, 100)) };
    };
    const third = downs(3), fourth = downs(4);
    const passing = sum(complete, "yards"), rushing = sum(rushes, "yards"), sackYards = Math.max(0, -sum(sacks.filter(p => p.yards < 0), "yards"));
    const olWon = sum(snaps, "ol_wins"), olLost = sum(snaps, "ol_losses");
    const defenseSnaps = defense.filter(p => !p.is_conversion && /^(Run|Pass|Spike|Kneel)$/i.test(p.play_type));
    const dlWon = sum(defenseSnaps, "dl_wins"), dlLost = sum(defenseSnaps, "dl_losses");
    // Release samples are per throw, not per QB/game; unknown historical samples stay unavailable.
    const releases = passes.filter(p => p.time_until_throw != null && Number.isFinite(Number(p.time_until_throw)));
    const fumbles = nonConversions.filter(p => p.is_fumble || /fumble/i.test(`${p.result} ${p.defense_result}`)).length;
    return {
      pointsPerGame: decimal(ratio(points, games.length)), points: integer(points),
      touchdowns: integer(nonConversions.filter(p => p.is_touchdown).length),
      firstDowns: integer(sum(snaps, "is_first_down")),
      rushFirstDowns: integer(sum(rushes, "is_first_down")), passFirstDowns: integer(sum(complete, "is_first_down")),
      third: third.efficiency, thirdPct: `${third.pct}%`, fourth: fourth.efficiency, fourthPct: `${fourth.pct}%`,
      compAtt: `${complete.length}-${passes.length}`, passing: integer(passing - sackYards),
      yardsPerPass: decimal(ratio(passing, passes.length)), passingPerGame: decimal(ratio(passing - sackYards, games.length)),
      passingTD: integer(sum(complete, "is_touchdown")), picks: integer(giveaways.filter(p => p.interception).length),
      sacks: `${sacks.length}-${integer(sackYards)}`, pressures: integer(sum(snaps, "qb_pressures")), hits: integer(sum(snaps, "qb_hits")),
      release: releases.length ? `${decimal(sum(releases, "time_until_throw") / releases.length)} s` : "—",
      rushAttempts: integer(rushes.length), rushing: integer(rushing), yardsPerRush: decimal(ratio(rushing, rushes.length)),
      rushingPerGame: decimal(ratio(rushing, games.length)), rushingTD: integer(sum(rushes, "is_touchdown")),
      olWon: integer(olWon), olLost: integer(olLost), olRate: `${decimal(ratio(olWon, olWon + olLost, 100))}%`,
      dlWon: integer(dlWon), dlLost: integer(dlLost), dlRate: `${decimal(ratio(dlWon, dlWon + dlLost, 100))}%`, leadBlocks: integer(sum(snaps, "lead_blocks")),
      plays: integer(snaps.length), totalYards: integer(passing - sackYards + rushing), yardsPerGame: decimal(ratio(passing - sackYards + rushing, games.length)),
      kickoffReturns: "—", kickoffAvg: "—", puntReturns: "—", puntReturnAvg: "—", interceptionReturns: "—", interceptionReturnAvg: "—",
      puntNet: "—", punts: `${punt.length}-${integer(sum(punt, "yards"))}`, fieldGoals: `${fg.filter(p => p.result === "Kick FG").length}-${fg.length}`, touchbacks: "—",
      possession: clock(ratio(nonConversions.reduce((total, p) => total + n(p.play_length ?? elapsedPlaySeconds({ period: p.period_before, seconds: p.seconds_before }, { period: p.period_after, seconds: p.seconds_after })), 0), games.length)),
      fumbles: `${fumbles}-${giveaways.filter(p => p.fumbleLost).length}`,
      turnoverRatio: integer(takeaways.filter(p => p.interception || p.fumbleLost).length - giveaways.filter(p => p.interception || p.fumbleLost).length),
    };
  };
  const team = side(false), opponent = side(true);
  const groups: [string, [string, keyof typeof team][]][] = [
    ["SCORING", [["Total Points Per Game", "pointsPerGame"], ["Total Points", "points"], ["Total Touchdowns", "touchdowns"]]],
    ["1ST DOWNS", [["Total 1st Downs", "firstDowns"], ["Rushing 1st Downs", "rushFirstDowns"], ["Passing 1st Downs", "passFirstDowns"], ["3rd Down Efficiency", "third"], ["3rd Down %", "thirdPct"], ["4th Down Efficiency", "fourth"], ["4th Down %", "fourthPct"]]],
    ["PASSING", [["Comp-Att", "compAtt"], ["Net Passing Yards", "passing"], ["Yards Per Pass Attempt", "yardsPerPass"], ["Net Passing Yards Per Game", "passingPerGame"], ["Passing Touchdowns", "passingTD"], ["Interceptions", "picks"], ["Sacks - Yards Lost", "sacks"], ["Pressures Allowed", "pressures"], ["QB Hits Allowed", "hits"], ["Avg Time to Throw", "release"]]],
    ["RUSHING", [["Rushing Attempts", "rushAttempts"], ["Rushing Yards", "rushing"], ["Yards Per Rush Attempt", "yardsPerRush"], ["Rushing Yards Per Game", "rushingPerGame"], ["Rushing Touchdowns", "rushingTD"]]],
    ["TRENCHES", [["OL Won", "olWon"], ["OL Lost", "olLost"], ["OL Win Rate", "olRate"], ["DL Won", "dlWon"], ["DL Lost", "dlLost"], ["DL Win Rate", "dlRate"], ["Lead Blocks", "leadBlocks"]]],
    ["OFFENSE", [["Total Offensive Plays", "plays"], ["Total Yards", "totalYards"], ["Yards Per Game", "yardsPerGame"]]],
    ["RETURNS", [["Kickoffs: Total", "kickoffReturns"], ["Average Kickoff Return Yards", "kickoffAvg"], ["Punt: Total", "puntReturns"], ["Average Punt Return Yards", "puntReturnAvg"], ["INT: Total", "interceptionReturns"], ["Average Interception Return Yards", "interceptionReturnAvg"]]],
    ["KICKING", [["Net Average Punt Yards", "puntNet"], ["Punt: Total Yards", "punts"], ["FG: Good-Attempts", "fieldGoals"], ["Touchback Percentage", "touchbacks"]]],
    ["TIME OF POSSESSION", [["Average Possession Time", "possession"]]],
    ["MISCELLANEOUS", [["Fumbles-Lost", "fumbles"], ["Turnover Ratio", "turnoverRatio"]]],
  ];
  return { gamesPlayed: games.length, sections: groups.map(([title, rows]) => ({ title, rows: rows.map(([label, field]) => ({ label, team: team[field], opponent: opponent[field] })) })) };
}
