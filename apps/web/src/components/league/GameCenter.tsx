import { personnelRestrictions, clockModeForNextPlay } from "./clockRules";
import { preparePlayClock } from "./gameplay/engine/clockManagement";
import { calcStats, gamePassFacts, playField, type Stat } from "./gameBoxScore";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LeagueGame, GameTab, LeagueTeam } from "./types";
import "./GameCenter.css";
import {
  formatBallOnForPoss,
  formatClock,
  formatDownDistance,
  formatQuarter,
  parseInteger,
} from "./leagueMappers";
import { groupPlaysByDrive, currentDriveSummary, isClockRunoff, currentBroadcastDrive } from "./driveSummary";
import { isConversionPlay } from "./conversionFacts";
import { playText, playsWithConversions } from "./playDescription";
import { FormattedPlayText } from "./FormattedPlayText";
import {
  getMissingTouchdownTry,
  resumeTouchdownTry,
  type MissingTouchdownTryPreview,
  getGamesList,
  getFrontendSettings,
  getGameState,
  getPlayerStats,
  getTeams,
  getPlayerTraits,
  getPlayHistory,
  savePlayAndGame,
} from "../../api/client";
import { createPortal } from "react-dom";
import { BroadcastView } from "./BroadcastView";
import { previousMatchups, recentTeamGames, matchupEstimate } from "./pregameMatchup";
import { MiniGameField } from "./MiniGameField";
import { GameReplay } from "./GameReplay.tsx";
import { GameScoreboard } from "./GameScoreboard";
import GameField, { type AnimationPlan } from "./GameField";
import { GameControls } from "./GameControls";
import { kickingLineup, kickChance, selectKicker } from "./gameplay/engine/kicking";
import { buildDefense } from "./formationDefense";
import { isPregame, gameAfterToss, type TossSide, type TossChoice } from "./gameStart";
import { needsOvertimeToss, overtimeState } from "./overtime";
import { parseSeasonWeek } from "./seasonWeeks";
import { PlayerImage } from "../players/PlayerImage";
import {
  goForTwo,
  handleTimeout,
  kickFG,
  kneel,
  passPlay,
  punt,
  runPlay,
  spikeBall,
} from "./gameplay/gameEngine";
import {
  applyFatigueFromPlayHistory,
  applyFatigueRecovery,
} from "./gameplay/engine/fatigueEngine";
import type {
  FormationSlot,
  FrontendSettings,
  PlayCallOptions,
} from "./gameplay/gameEngine";

const EXPECTED_PLAYERS_PER_SIDE = 8;
const normalizedTeamKey = (value: unknown) => String(value ?? "").trim().toLowerCase();
const normalizedFieldKey = (value: unknown) => normalizedTeamKey(value).replace(/[^a-z0-9]/g, "");
const teamValue = (team: LeagueTeam | undefined, ...keys: string[]) => {
  if (!team) return "";
  const wanted = new Set(keys.map(normalizedFieldKey));
  const entry = Object.entries(team).find(([key, value]) => wanted.has(normalizedFieldKey(key)) && value != null);
  return String(entry?.[1] ?? "").trim();
};
const matchesTeam = (team: LeagueTeam, key: unknown) => {
  const wanted = normalizedTeamKey(key);

  // Never allow a missing/blank team key to match.
  if (!wanted) return false;

  const location = teamValue(team, "Location", "City");
  const name = teamValue(team, "Name", "Nickname");
  return [teamValue(team, "Abbrev", "Abbreviation"), teamValue(team, "Team"), teamValue(team, "ID"), name, `${location} ${name}`]
    .some((value) => normalizedTeamKey(value) === wanted);
};
const findTeam = (teams: LeagueTeam[], ...keys: unknown[]) =>
  teams.find((team) => keys.some((key) => matchesTeam(team, key)));
type TossPhase = "idle" | "call" | "flipping" | "decision" | "saving";

type Play = Record<string, unknown>;
const str = (v: unknown) => String(v ?? "");
const num = (v: unknown) => Number(v) || 0;

const logoSrc = (value: unknown) => {
  const src = str(value).trim();
  return src || undefined;
};
/**
 * Renders a team logo when one is available and a football placeholder when it
 * is not. Keeping that fallback in one component prevents every scoreboard,
 * drive, and stats section from repeating the same missing-logo check.
 */
function TeamLogo({
  src,
  className,
  alt = "",
}: {
  src: unknown;
  className: string;
  alt?: string;
}) {
  const resolved = logoSrc(src);
  return resolved ? (
    <img className={className} src={resolved} alt={alt} />
  ) : (
    <span className={`${className} logo-placeholder`} aria-hidden="true">
      🏈
    </span>
  );
}

/**
 * Normalizes frontend settings from the API into the shape expected by the
 * gameplay engine. Older responses use several legacy key names, and missing
 * tables should behave like empty tables rather than crashing play resolution.
 */
function normalizeFrontendSettings(
  settings: Record<string, unknown>,
): FrontendSettings {
  const normalized = settings as FrontendSettings;
  normalized.drainSettings =
    normalized.drainSettings ?? normalized.staminaDrains;
  normalized.tackleSettings =
    normalized.tackleSettings ?? normalized.tackleTable;
  normalized.timeNeededToOpen =
    normalized.timeNeededToOpen ?? normalized.timeNeededToThrow;
  normalized.thresholds = Array.isArray(normalized.thresholds)
    ? normalized.thresholds
    : [];
  normalized.breakaways = Array.isArray(normalized.breakaways)
    ? normalized.breakaways
    : [];
  normalized.accelToLBYards = Array.isArray(normalized.accelToLBYards)
    ? normalized.accelToLBYards
    : [];
  normalized.secondarySpeedYards = Array.isArray(normalized.secondarySpeedYards)
    ? normalized.secondarySpeedYards
    : [];
  normalized.secondaryBreakawayYards = Array.isArray(
    normalized.secondaryBreakawayYards,
  )
    ? normalized.secondaryBreakawayYards
    : [];
  normalized.negativeYardage = Array.isArray(normalized.negativeYardage)
    ? normalized.negativeYardage
    : [];
  normalized.staminaDrains = normalized.staminaDrains ?? {};
  normalized.tackleTable = Array.isArray(normalized.tackleTable)
    ? normalized.tackleTable
    : [];
  normalized.completionTable = Array.isArray(normalized.completionTable)
    ? normalized.completionTable
    : [];
  normalized.routeTypeAirYards = Array.isArray(normalized.routeTypeAirYards)
    ? normalized.routeTypeAirYards
    : [];
  normalized.routeInfo = Array.isArray(normalized.routeInfo)
    ? normalized.routeInfo
    : [];
  normalized.timeNeededToThrow = Array.isArray(normalized.timeNeededToThrow)
    ? normalized.timeNeededToThrow
    : [];
  normalized.completionSeparationAdjustment = Array.isArray(
    normalized.completionSeparationAdjustment,
  )
    ? normalized.completionSeparationAdjustment
    : [];
  normalized.yacBySeparation = normalized.yacBySeparation ?? {};
  normalized.sackLossTable = Array.isArray(normalized.sackLossTable)
    ? normalized.sackLossTable
    : [];
  return normalized;
}

/**
 * Merges the schedule row with the latest persisted game state. The schedule
 * gives us stable team metadata, while the live state owns mutable fields like
 * score, clock, down, distance, field position, possession, and timeout data.
 */
function normalizeGame(
  game: LeagueGame,
  state: Record<string, unknown> | null,
): LeagueGame {
  if (!state) return game;
  return {
    ...game,
    ...(state as Record<string, unknown>),
    GameId: (state.Id ?? game.GameId) as string | number,
    Home: str(state.Home ?? game.Home),
    Away: str(state.Away ?? game.Away),
    HomeScore: (state.HomeScore ?? game.HomeScore) as string | number,
    AwayScore: (state.AwayScore ?? game.AwayScore) as string | number,
    Qtr: (state.Qtr ?? game.Qtr) as string | number,
    Time: (state.Time ?? game.Time) as string | number,
    Down: (state.Down ?? game.Down) as string | number,
    Distance: (state.Distance ?? game.Distance) as string | number,
    BallOn: (state.BallOn ?? game.BallOn) as string | number,
    Possession: str(state.Possession ?? game.Possession),
    HomeLogo: str(state.HomeLogo ?? game.HomeLogo ?? ""),
    AwayLogo: str(state.AwayLogo ?? game.AwayLogo ?? ""),
  };
}
/**
 * Displays play history as collapsible drive cards. Each row recomputes its
 * situation from the play snapshot so historical down, distance, ball spot,
 * clock, and quarter remain accurate even after the live game state changes.
 */
function PlayByPlayTab({
  game,
  history,
  onReplay,
}: {
  game: LeagueGame;
  history: Play[];
  onReplay: (playId: string) => void;
}) {
  const [view, setView] = useState<"all" | "scoring">("all");
  const drives = useMemo(() => groupPlaysByDrive(history, game).filter(drive => drive.plays.some(play => !isClockRunoff(play))), [history, game]);
  const scoringHistory = useMemo(()=>playsWithConversions(history),[history]);
  const chronologicalScoring = scoringHistory.filter((play, index) => {
    const previous = scoringHistory[index - 1];
    return num(playField(play, "HomeScore", "homescore")) > num(playField(previous, "HomeScore", "homescore")) ||
      num(playField(play, "AwayScore", "awayscore")) > num(playField(previous, "AwayScore", "awayscore"));
  });
  const formatDuration = (seconds: number) => formatClock(seconds);
  const playResult = (play: Play) => {
    const result = str(playField(play, "Result", "result"));
    const type = str(playField(play, "PlayType", "playtype"));
    const yards = num(playField(play, "Yards", "yards"));
    return result && result !== "Normal" ? result : `${yards}-yd ${type || "Play"}`;
  };
  const playSpot = (play: Play) => {
    const rawSpot = playField(play, "BallOn", "ballon");
    if (typeof rawSpot === "string" && /[a-z]/i.test(rawSpot)) return rawSpot;
    const yard = parseInteger(rawSpot, 50);
    if (yard === 50) return "50";
    const possession = str(playField(play, "Possession", "possession"));
    const fieldSide = yard < 50
      ? (possession === "Home" ? game.Home : game.Away)
      : (possession === "Home" ? game.Away : game.Home);
    return `${fieldSide} ${yard > 50 ? 100 - yard : yard}`;
  };
  return (
    <div className="drive-log" id="playTimeline">
      <div className="play-view-tabs" role="tablist" aria-label="Play-by-play filter">
        <button type="button" role="tab" aria-selected={view === "all"} onClick={() => setView("all")}>All Plays</button>
        <button type="button" role="tab" aria-selected={view === "scoring"} onClick={() => setView("scoring")}>Scoring Plays</button>
      </div>
      {view === "all" && [...drives].reverse().map((drive, driveIndex) => (
        <details className="drive-section" key={drive.key} open={driveIndex === 0}>
          <summary className="drive-header">
            <span className="drive-toggle" aria-hidden="true">
              ^
            </span>
            <TeamLogo
              className="drive-logo"
              src={drive.possession === "Home" ? game.HomeLogo : game.AwayLogo}
            />
            <span className="drive-overview">
              <span className="drive-result">{drive.result}</span>
              <span className="drive-summary">
                {drive.playsCount} plays, {drive.yards} yards, {formatDuration(drive.duration)}
              </span>
            </span>
            <span className="drive-score">
              <span>
                <span className="team-name">{game.Home}</span>{" "}
                <span className="score-value">
                  {String(drive.homeScore ?? "")}
                </span>
              </span>
              <span>
                <span className="team-name">{game.Away}</span>{" "}
                <span className="score-value">
                  {String(drive.awayScore ?? "")}
                </span>
              </span>
            </span>
          </summary>
          <div className="drive-plays">
            {playsWithConversions(drive.plays).reverse().map((play, i) => {
              const downDist = formatDownDistance(
                (playField(play, "Down", "down") as string | number) ?? 1,
                (playField(play, "Distance", "distance") as string | number) ??
                  10,
                playField(play, "BallOn", "ballon") as string | number | undefined,
                str(playField(play, "Possession", "possession")),
              );
              const spot = playSpot(play);
              return (
                <div
                  className="play-row"
                  key={String(
                    play.PlayId ?? play.playid ?? `${drive.key}-${i}`,
                  )}
                >
                  <strong className="play-result">{playResult(play)}</strong>
                  <div className="play-time-quarter">
                    {formatClock((playField(play, "Time", "time") as string | number) ?? 0)} - {formatQuarter((playField(play, "qtr", "quarter") as string | number) ?? 1)}
                  </div>
                  <div className="play-desc"><FormattedPlayText text={playText(play, game)} /></div>
                  <div className="play-situation">{downDist} at {spot}</div>
                </div>
              );
            })}
          </div>
        </details>
      ))}
      {view === "scoring" && <div className="scoring-play-list">
        {[...chronologicalScoring].reverse().map((play, index) => {
          const drive = drives.find((candidate) => candidate.plays.includes(play));
          const offense = str(playField(play, "Possession", "possession"));
          const possession = str(playField(play, "Result", "result")) === "Safety" ? (offense === "Home" ? "Away" : "Home") : offense;
          return <article className="scoring-play-card" key={String(play.PlayId ?? play.playid ?? index)}>
            <TeamLogo className="drive-logo" src={possession === "Home" ? game.HomeLogo : game.AwayLogo} />
            <div><strong>{str(playField(play, "Result", "result")) || "Score"}</strong><span>{formatClock((playField(play, "Time", "time") as string | number) ?? 0)} · {formatQuarter((playField(play, "QTR", "Qtr", "quarter") as string | number) ?? 0)}</span><p><FormattedPlayText text={playText(play, game)} /></p><small>{drive ? `${drive.playsCount} plays, ${drive.yards} yards, ${formatDuration(drive.duration)}` : "Scoring play"}</small></div>
            <div className="scoring-score"><b>{String(playField(play, "HomeScore", "homescore") ?? 0)}</b><b>{String(playField(play, "AwayScore", "awayscore") ?? 0)}</b><span>{game.Home}</span><span>{game.Away}</span><button type="button" className="scoring-replay-button" aria-label={`Replay scoring play ${String(play.PlayId ?? play.playid ?? index)}`} onClick={() => onReplay(String(play.PlayId ?? play.playid))}>▶ Play</button></div>
          </article>;
        })}
        {!chronologicalScoring.length && <p className="empty-play-message">No scoring plays yet.</p>}
      </div>}
    </div>
  );
}
/**
 * Reconstructs quarter-by-quarter scoring by comparing each play's stored
 * score to the previous play's score. If no history exists, the current score
 * is placed in the first quarter so the chart still has meaningful values.
 */
function scoreByQuarter(history: Play[], game: LeagueGame) {
  const periods = Math.max(4, Number(game.Qtr) || 0, 4 + (overtimeState(game)?.period ?? 0), ...history.map(p => Number(playField(p, "QTR", "Qtr", "quarter")) || 0));
  const home = Array(periods).fill(0) as number[];
  const away = Array(periods).fill(0) as number[];
  let ph = 0;
  let pa = 0;
  history.forEach((p) => {
    const q = parseInteger(playField(p, "QTR", "Qtr", "quarter"), 0);
    const h = num(playField(p, "HomeScore", "homescore"));
    const a = num(playField(p, "AwayScore", "awayscore"));
    if (q >= 1 && q <= periods) {
      home[q - 1] += h - ph;
      away[q - 1] += a - pa;
    }
    ph = h;
    pa = a;
  });
  if (!history.length) {
    home[0] = num(game.HomeScore);
    away[0] = num(game.AwayScore);
  }
  return { home, away };
}

const avg = (yards = 0, plays = 0) =>
  plays ? (yards / plays).toFixed(1) : "0.0";
const sacksText = (s: Stat) => `${s.sacks || 0}-${Math.abs(s.sackYds || 0)}`;
/**
 * Converts a clock value into seconds. Team-stat possession time math is easier
 * when both MM:SS strings and numeric values are reduced to a single unit.
 */
function parseTimeSeconds(v: unknown) {
  const parts = str(v).split(":").map(Number);
  return parts.length === 2 ? (parts[0] || 0) * 60 + (parts[1] || 0) : num(v);
}
/**
 * Shared table renderer for all player stat groups. It keeps placeholder, team
 * total, header, and cell markup consistent across passing, rushing, receiving,
 * defensive, and off-ball sections.
 */
function TeamTable({
  title,
  logo,
  columns,
  rows,
}: {
  title: string;
  logo?: unknown;
  columns: string[];
  rows: (string | number)[][];
}) {
  return (
    <div className="stats-group">
      <div className="stats-title">
        <TeamLogo src={logo} className="stats-title-logo" />
        <span>{title}</span>
      </div>
      <table className="stats-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr
                key={`${r[0]}-${i}`}
                className={
                  String(r[0]).toUpperCase() === "TEAM" ? "team-row" : ""
                }
              >
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={columns.length} className="stats-placeholder">
                No stats yet
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
/**
 * Renders player-level statistics with home, overview, and away subtabs. The
 * row builder functions below filter and total the already-aggregated stat
 * buckets so each table can present either full or condensed columns.
 */
function BoxScoreTab({ game, history }: { game: LeagueGame; history: Play[] }) {
  const [subtab, setSubtab] = useState<"Home" | "Overview" | "Away">("Home");
  const stats = useMemo(() => calcStats(history), [history]);
  const passRows = (team: string, condensed = false) =>
    (() => {
      const rows = stats.pass
      .filter((p) => p.team === team)
      .sort((a, b) => b.yards - a.yards);
      const total = rows.reduce((sum, player) => ({
        completions: sum.completions + (player.completions || 0),
        attempts: sum.attempts + (player.attempts || 0),
        yards: sum.yards + player.yards,
        tds: sum.tds + (player.tds || 0),
        ints: sum.ints + (player.ints || 0),
        sacks: sum.sacks + (player.sacks || 0),
        sackYds: sum.sackYds + (player.sackYds || 0),
        qbPressures: sum.qbPressures + (player.qbPressures || 0),
        qbHitsTaken: sum.qbHitsTaken + (player.qbHitsTaken || 0),
      }), { completions: 0, attempts: 0, yards: 0, tds: 0, ints: 0, sacks: 0, sackYds: 0, qbPressures: 0, qbHitsTaken: 0 });
      const output: (string | number)[][] = rows.map((p) =>
        condensed
          ? [
              p.playername,
              `${p.completions || 0}/${p.attempts || 0}`,
              p.yards,
              p.tds || 0,
              p.ints || 0,
              sacksText(p),
            ]
          : [
              p.playername,
              `${p.completions || 0}/${p.attempts || 0}`,
              p.yards,
              avg(p.yards, p.completions || 0),
              p.tds || 0,
              p.ints || 0,
              sacksText(p),
              "0.0",
            ],
      ).map((row, index) => [...row, rows[index].qbPressures || 0, rows[index].qbHitsTaken || 0]);
      if (rows.length) output.push(condensed
        ? ["TEAM", `${total.completions}/${total.attempts}`, total.yards, total.tds, total.ints, `${total.sacks}-${Math.abs(total.sackYds)}`, total.qbPressures, total.qbHitsTaken]
        : ["TEAM", `${total.completions}/${total.attempts}`, total.yards, avg(total.yards, total.completions), total.tds, total.ints, `${total.sacks}-${Math.abs(total.sackYds)}`, "0.0", total.qbPressures, total.qbHitsTaken]);
      return output;
    })();
  const rushRows = (team: string, condensed = false) => {
    const rows = stats.rush
      .filter((p) => p.team === team)
      .sort((a, b) => b.yards - a.yards);
    const total = rows.reduce(
      (t, p) => ({
        carries: t.carries + (p.carries || 0),
        yards: t.yards + p.yards,
        tds: t.tds + (p.tds || 0),
        fumbles: t.fumbles + (p.fumbles || 0),
        trucks: t.trucks + (p.trucks || 0),
        jukes: t.jukes + (p.jukes || 0),
        long: Math.max(t.long, p.long || 0),
      }),
      {
        carries: 0,
        yards: 0,
        tds: 0,
        fumbles: 0,
        trucks: 0,
        jukes: 0,
        long: 0,
      },
    );
    const out = rows.map((p) =>
      condensed
        ? [p.playername, p.carries || 0, p.yards, p.tds || 0, p.long || 0]
        : [
            p.playername,
            p.carries || 0,
            p.yards,
            avg(p.yards, p.carries || 0),
            p.tds || 0,
            p.fumbles || 0,
            p.trucks || 0,
            p.jukes || 0,
            p.long || 0,
          ],
    );
    if (rows.length)
      out.push(
        condensed
          ? ["TEAM", total.carries, total.yards, total.tds, total.long]
          : [
              "TEAM",
              total.carries,
              total.yards,
              avg(total.yards, total.carries),
              total.tds,
              total.fumbles,
              total.trucks,
              total.jukes,
              total.long,
            ],
      );
    return out;
  };
  const recRows = (team: string, condensed = false) => {
    const rows = stats.recs
      .filter((p) => p.team === team)
      .sort((a, b) => b.yards - a.yards);
    const total = rows.reduce(
      (t, p) => ({
        receptions: t.receptions + (p.receptions || 0),
        yards: t.yards + p.yards,
        tds: t.tds + (p.tds || 0),
        long: Math.max(t.long, p.long || 0),
        targets: t.targets + (p.targets || 0),
      }),
      { receptions: 0, yards: 0, tds: 0, long: 0, targets: 0 },
    );
    const out = rows.map((p) =>
      condensed
        ? [p.playername, p.receptions || 0, p.yards, p.tds || 0, p.long || 0]
        : [
            p.playername,
            p.receptions || 0,
            p.yards,
            avg(p.yards, p.receptions || 0),
            p.tds || 0,
            p.long || 0,
            p.targets || 0,
          ],
    );
    if (rows.length)
      out.push(
        condensed
          ? ["TEAM", total.receptions, total.yards, total.tds, total.long]
          : [
              "TEAM",
              total.receptions,
              total.yards,
              avg(total.yards, total.receptions),
              total.tds,
              total.long,
              total.targets,
            ],
      );
    return out;
  };
  const defRows = (team: string) => {
    const rows = stats.def
      .filter((p) => p.team === team)
      .sort(
        (a, b) =>
          (b.tackles || 0) - (a.tackles || 0) ||
          (b.dLineWins || 0) - (a.dLineWins || 0),
      )
    const output: (string | number)[][] = rows.map((p) => [
        p.playername,
        p.tackles || 0,
        p.tfl || 0,
        p.ff || 0,
        p.dLineWins || 0,
        p.dLineLosses || 0,
        p.sacks || 0,
        p.fr || 0,
        p.ints || 0,
      p.deflections || 0,
      p.qbHits || 0, p.blitzes || 0, p.targetsAgainst || 0, p.completionsAgainst || 0, p.yardsAgainst || 0,
    ]);
    if (rows.length) output.push(["TEAM", ...(["tackles", "tfl", "ff", "dLineWins", "dLineLosses", "sacks", "fr", "ints", "deflections", "qbHits", "blitzes", "targetsAgainst", "completionsAgainst", "yardsAgainst"] as const).map((field) => rows.reduce((sum, player) => sum + (player[field] || 0), 0))]);
    return output;
  };
  const offballRows = (team: string) => {
    const rows = stats.offball
      .filter((p) => p.team === team)
      .sort((a, b) => (b.oLineWins || 0) - (a.oLineWins || 0));
    const totals = rows.reduce(
      (total, player) => ({
        wins: total.wins + (player.oLineWins || 0),
        losses: total.losses + (player.oLineLosses || 0),
        leadBlocks: total.leadBlocks + (player.leadBlocks || 0),
      }),
      { wins: 0, losses: 0, leadBlocks: 0 },
    );
    const winPct = (wins: number, losses: number) =>
      `${(wins + losses ? (wins / (wins + losses)) * 100 : 0).toFixed(1)}%`;
    const output: (string | number)[][] = rows.map((p) => [
      p.playername,
      p.oLineWins || 0,
      p.oLineLosses || 0,
      p.leadBlocks || 0,
      winPct(p.oLineWins || 0, p.oLineLosses || 0),
    ]);
    output.push([
      "TEAM",
      totals.wins,
      totals.losses,
      totals.leadBlocks,
      winPct(totals.wins, totals.losses),
    ]);
    return output;
  };
  const teamName = (t: string) => (t === "Home" ? game.Home : game.Away);
  const teamLogo = (t: string) => (t === "Home" ? game.HomeLogo : game.AwayLogo);
  const renderTeam = (team: string) => (
    <>
      <TeamTable
        title={`${teamName(team)} Passing`}
        logo={teamLogo(team)}
        columns={["Player", "C/ATT", "YDS", "AVG", "TD", "INT", "SACKS", "RTG", "PRESS", "HITS"]}
        rows={passRows(team)}
      />
      <TeamTable
        title={`${teamName(team)} Rushing`}
        logo={teamLogo(team)}
        columns={[
          "Player",
          "CAR",
          "YDS",
          "AVG",
          "TD",
          "FUM",
          "TRUCK",
          "JUKE",
          "LONG",
        ]}
        rows={rushRows(team)}
      />
      <TeamTable
        title={`${teamName(team)} Receiving`}
        logo={teamLogo(team)}
        columns={["Player", "REC", "YDS", "AVG", "TD", "LONG", "TGTS"]}
        rows={recRows(team)}
      />
      <TeamTable
        title={`${teamName(team)} Defensive`}
        logo={teamLogo(team)}
        columns={[
          "Player",
          "TKL",
          "TFL",
          "FF",
          "DL W",
          "DL L",
          "Sack",
          "FR",
          "INT",
          "Defl", "QB HITS", "BLITZ", "TGTS AG", "CMP AG", "YDS AG",
        ]}
        rows={defRows(team)}
      />
      <TeamTable
        title={`${teamName(team)} Offensive Line`}
        logo={teamLogo(team)}
        columns={["Player", "OL W", "OL L", "LEAD", "WIN %"]}
        rows={offballRows(team)}
      />
    </>
  );
  return (
    <div className="boxscore-card">
      <div className="boxscore-pill-container">
        {(["Home", "Overview", "Away"] as const).map((t) => (
          <button
            key={t}
            className={`boxscore-pill ${subtab === t ? "active" : ""}`}
            type="button"
            onClick={() => setSubtab(t)}
          >
            {t !== "Overview" && <TeamLogo src={teamLogo(t)} className="boxscore-pill-logo" />}
            <span>{t === "Home" ? game.Home : t === "Away" ? game.Away : t}</span>
          </button>
        ))}
      </div>
      {subtab !== "Overview" ? (
        renderTeam(subtab)
      ) : (
        <div className="overview-section">
          {["Passing", "Rushing", "Receiving"].map((kind) => (
            <div className="stats-row" key={kind}>
              {(["Home", "Away"] as const).map((team) => (
                <div className="team-table" key={team}>
                  {kind === "Passing" && (
                    <TeamTable
                      title={`${teamName(team)} Passing`}
                      logo={teamLogo(team)}
                      columns={["Player", "C/ATT", "YDS", "TD", "INT", "SACKS", "PRESS", "HITS"]}
                      rows={passRows(team, true)}
                    />
                  )}
                  {kind === "Rushing" && (
                    <TeamTable
                      title={`${teamName(team)} Rushing`}
                      logo={teamLogo(team)}
                      columns={["Player", "CAR", "YDS", "TD", "LONG"]}
                      rows={rushRows(team, true)}
                    />
                  )}
                  {kind === "Receiving" && (
                    <TeamTable
                      title={`${teamName(team)} Receiving`}
                      logo={teamLogo(team)}
                      columns={["Player", "REC", "YDS", "TD", "LONG"]}
                      rows={recRows(team, true)}
                    />
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
/**
 * Derives team-level totals from play history: yardage, first downs, conversion
 * rates, turnovers, sacks, and possession time. Possession time is calculated
 * from the difference between consecutive clock snapshots.
 */
function computeTeamStats(history: Play[], game: LeagueGame) {
  const init = () => ({
    firstDowns: 0,
    thirdAtt: 0,
    thirdConv: 0,
    fourthAtt: 0,
    fourthConv: 0,
    passYds: 0,
    rushYds: 0,
    passAtt: 0,
    passComp: 0,
    ints: 0,
    sacks: 0,
    sackYds: 0,
    rushAtt: 0,
    fumLost: 0,
    possTime: 0,
    totalYds: 0,
    turnovers: 0,
  });
  const teams = { Home: init(), Away: init() };
  const quarterLen = 15 * 60;
  let prev = {
    Possession: str((game as unknown as Play).StartingPossession || "Home"),
    Time: quarterLen,
    Qtr: 1,
  };
  history.forEach((play) => {
    if(isConversionPlay(play))return;
    const team = str(playField(play, "Possession", "possession")) as
      | "Home"
      | "Away";
    if (!teams[team]) return;
    const yards = num(playField(play, "Yards", "yards"));
    const down = num(playField(play, "Down", "down"));
    const distance = num(playField(play, "Distance", "distance"));
    const result = str(playField(play, "Result", "result"));
    const type = str(playField(play, "PlayType", "playtype"));
    const currTime = parseTimeSeconds(playField(play, "Time", "time"));
    const currQtr = num(playField(play, "Qtr", "QTR", "quarter")) || prev.Qtr;
    const diff =
      currQtr === prev.Qtr
        ? prev.Time - currTime
        : prev.Time +
          quarterLen * (currQtr - prev.Qtr - 1) +
          (quarterLen - currTime);
    if (teams[prev.Possession as "Home" | "Away"])
      teams[prev.Possession as "Home" | "Away"].possTime += Math.max(0, diff);
    prev = { Possession: team, Time: currTime, Qtr: currQtr };
    if (type === "Pass") {
      const { isSack, isComplete, isInterception } = gamePassFacts(play);
      if (isSack) {
        teams[team].sacks++;
        teams[team].sackYds += yards;
        teams[team].passYds += yards;
      } else {
        teams[team].passAtt++;
        if (isComplete) {
          teams[team].passComp++;
          teams[team].passYds += yards;
        }
        if (isInterception) teams[team].ints++;
        if (
          result === "Fumble" &&
          playField(play, "RecoveredBy", "recoveredby") &&
          playField(play, "RecoveredBy", "recoveredby") !==
            (playField(play, "Receiver", "Target", "receiver") ||
              playField(play, "Player", "player"))
        )
          teams[team].fumLost++;
      }
    } else if (type === "Run") {
      teams[team].rushAtt++;
      teams[team].rushYds += yards;
      if (
        result === "Fumble" &&
        playField(play, "RecoveredBy", "recoveredby") &&
        playField(play, "RecoveredBy", "recoveredby") !==
          playField(play, "Player", "player")
      )
        teams[team].fumLost++;
    }
    if (type === "Run" || type === "Pass") {
      const converted = yards >= distance || result === "Touchdown";
      if (down === 3) {
        teams[team].thirdAtt++;
        if (converted) teams[team].thirdConv++;
      } else if (down === 4) {
        teams[team].fourthAtt++;
        if (converted) teams[team].fourthConv++;
      }
      if (converted) teams[team].firstDowns++;
    }
  });
  (["Home", "Away"] as const).forEach((t) => {
    teams[t].totalYds = teams[t].passYds + teams[t].rushYds;
    teams[t].turnovers = teams[t].fumLost + teams[t].ints;
  });
  return teams;
}
/**
 * Presents team comparison stats side by side. The row descriptors below keep
 * formatting rules close to the labels while allowing simple stat keys and
 * custom formatters to share one table rendering path.
 */
function TeamStatsTab({
  game,
  history,
}: {
  game: LeagueGame;
  history: Play[];
}) {
  const stats = useMemo(() => computeTeamStats(history, game), [history, game]);
  const row = (
    label: string,
    h: string | number,
    a: string | number,
    cls: string,
    indent = "",
  ) => (
    <tr className={`${cls} ${indent}`} key={label}>
      <td>{label}</td>
      <td>{h}</td>
      <td>{a}</td>
    </tr>
  );
  const rows = [
    { label: "1st Downs", key: "firstDowns", cls: "header-row" },
    {
      label: "3rd down efficiency",
      fmt: (t: typeof stats.Home) => `${t.thirdConv}-${t.thirdAtt}`,
      cls: "stat-row",
      indent: "indent-1",
    },
    {
      label: "4th down efficiency",
      fmt: (t: typeof stats.Home) => `${t.fourthConv}-${t.fourthAtt}`,
      cls: "stat-row",
      indent: "indent-1",
    },
    { label: "Total Yards", key: "totalYds", cls: "header-row" },
    {
      label: "Passing",
      key: "passYds",
      cls: "header2-row",
      indent: "indent-1",
    },
    {
      label: "Comp/Att",
      fmt: (t: typeof stats.Home) => `${t.passComp}/${t.passAtt}`,
      cls: "stat-row",
      indent: "indent-2",
    },
    {
      label: "Yards per pass",
      fmt: (t: typeof stats.Home) => avg(t.passYds, t.passAtt),
      cls: "stat-row",
      indent: "indent-2",
    },
    {
      label: "Interceptions thrown",
      key: "ints",
      cls: "stat-row",
      indent: "indent-2",
    },
    {
      label: "Rushing",
      key: "rushYds",
      cls: "header2-row",
      indent: "indent-1",
    },
    {
      label: "Rushing Attempts",
      key: "rushAtt",
      cls: "stat-row",
      indent: "indent-2",
    },
    {
      label: "Yards per rush",
      fmt: (t: typeof stats.Home) => avg(t.rushYds, t.rushAtt),
      cls: "stat-row",
      indent: "indent-2",
    },
    {
      label: "Sacks",
      fmt: (t: typeof stats.Home) => `${t.sacks}-${Math.abs(t.sackYds)}`,
      cls: "header2-row",
      indent: "indent-1",
    },
    { label: "Turnovers", key: "turnovers", cls: "header-row" },
    {
      label: "Fumbles lost",
      key: "fumLost",
      cls: "stat-row",
      indent: "indent-1",
    },
    {
      label: "Interceptions thrown",
      key: "ints",
      cls: "stat-row",
      indent: "indent-1",
    },
    {
      label: "Possession",
      fmt: (t: typeof stats.Home) => formatClock(t.possTime),
      cls: "header-row",
    },
  ];
  return (
    <div className="play-log-card team-stats-card">
      <div className="team-stats-title">TEAM STATS</div>
      <table className="stats-table team-stats-table">
        <thead>
          <tr>
            <th />
            <th>
              <TeamLogo
                className="team-stats-logo"
                src={game.HomeLogo}
                alt={game.Home}
              />
            </th>
            <th>
              <TeamLogo
                className="team-stats-logo"
                src={game.AwayLogo}
                alt={game.Away}
              />
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) =>
            row(
              r.label,
              r.key
                ? stats.Home[r.key as keyof typeof stats.Home]
                : r.fmt!(stats.Home),
              r.key
                ? stats.Away[r.key as keyof typeof stats.Away]
                : r.fmt!(stats.Away),
              r.cls,
              r.indent,
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}
/**
 * Extracts the current game leaders from the box-score aggregates and renders
 * a compact Gamecast summary. Clicking the card footer jumps to the full box
 * score for deeper player stats.
 */
function LeaderCard({
  game,
  history,
  players,
  setTab,
  seasonStats,
}: {
  game: LeagueGame;
  history: Play[];
  players: Play[];
  setTab: (t: GameTab) => void;
  seasonStats?: ReturnType<typeof calcStats>;
}) {
  const liveStats = useMemo(() => calcStats(history), [history]);
  const stats = seasonStats ?? liveStats;
  const trait = (name: string) =>
    players.find((p) => str(p.name ?? p.Name) === name);
  const leader = (arr: Stat[], team: string, field: keyof Stat) =>
    arr
      .filter((s) => s.team === team && (!seasonStats || !["sacks", "tackles"].includes(String(field)) || num(s[field]) > 0))
      .sort((a, b) => num(b[field]) - num(a[field]))[0];
  const img = (s?: Stat) => {
    const player = s ? trait(s.playername) : undefined;
    return (
      <div className="player-placeholder">
        <PlayerImage player={player} fallback={<span>👤</span>} />
      </div>
    );
  };
  const section = (
    label: string,
    arr: Stat[],
    field: keyof Stat,
    line?: (s: Stat) => string,
  ) => {
    const h = leader(arr, "Home", field),
      a = leader(arr, "Away", field);
    return (
      <>
        <div className="leader-row values">
          <div className="leader-left">
            {img(h)}
            <span className="leader-value">{h ? num(h[field]) : "--"}</span>
          </div>
          <div />
          <div className="leader-right">
            <span className="leader-value">{a ? num(a[field]) : "--"}</span>
            {img(a)}
          </div>
        </div>
        <div className="leader-row names">
          <div className="leader-left">
            {h?.playername}{" "}
            <span className="leader-pos">
              {str(trait(h?.playername || "")?.position)}
            </span>
          </div>
          <div className="leader-center leader-label">{label}</div>
          <div className="leader-right">
            {a?.playername}{" "}
            <span className="leader-pos">
              {str(trait(a?.playername || "")?.position)}
            </span>
          </div>
        </div>
        {line && (
          <div className="leader-row statlines">
            <div className="leader-left">{h && line(h)}</div>
            <div />
            <div className="leader-right">{a && line(a)}</div>
          </div>
        )}
        <div className="leader-divider" />
      </>
    );
  };
  return (
    <div className="leaders-card">
      <div className="leaders-header">{seasonStats ? "SEASON LEADERS" : "GAME LEADERS"}</div>
      <div className="leaders-team-row">
        <div className="team">
          <TeamLogo src={game.HomeLogo} className="team-logo-small" />
          <span>{game.Home}</span>
        </div>
        <div className="team away">
          <span>{game.Away}</span>
          <TeamLogo src={game.AwayLogo} className="team-logo-small" />
        </div>
      </div>
      <div className="leader-divider" />
      {section(
        "Passing Yards",
        stats.pass,
        "yards",
        (p) =>
          `${p.completions || 0}/${p.attempts || 0}, ${p.yards} YDS, ${p.tds || 0} TD, ${p.ints || 0} INT`,
      )}
      {section(
        "Rushing Yards",
        stats.rush,
        "yards",
        (p) => `${p.carries || 0} CAR, ${p.yards} YDS, ${p.tds || 0} TD`,
      )}
      {section(
        "Receiving Yards",
        stats.recs,
        "yards",
        (p) => `${p.receptions || 0} REC, ${p.yards} YDS, ${p.tds || 0} TD`,
      )}
      {section("Sacks", stats.def, "sacks")}
      {section("Tackles", stats.def, "tackles")}
      {!seasonStats && <button className="boxscore-link" onClick={() => setTab("boxscore")}>
        Full Box Score
      </button>}
    </div>
  );
}
/**
 * Shows the scoring summary by quarter plus current totals. The chart depends
 * on reconstructed scoring from history, while the total column uses the live
 * game state as the authoritative current score.
 */
function ScoreChart({ game, history }: { game: LeagueGame; history: Play[] }) {
  const { home, away } = scoreByQuarter(history, game);
  return (
    <div className="score-chart">
      <table>
        <thead>
          <tr>
            <th></th>
            {home.map((_, i) => <th key={i}>{i < 4 ? i + 1 : formatQuarter(i + 1)}</th>)}
            <th>T</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="team-cell">
              <TeamLogo src={game.HomeLogo} className="team-logo-small" />
              <span>{game.Home}</span>
            </td>
            {home.map((s, i) => (
              <td key={i}>{s}</td>
            ))}
            <td className="total-cell">{game.HomeScore}</td>
          </tr>
          <tr>
            <td className="team-cell">
              <TeamLogo src={game.AwayLogo} className="team-logo-small" />
              <span>{game.Away}</span>
            </td>
            {away.map((s, i) => (
              <td key={i}>{s}</td>
            ))}
            <td className="total-cell">{game.AwayScore}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
const seasonStat = (row: Record<string, string>, ...keys: string[]) => {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== "") return Number(value) || 0;
  }
  return 0;
};

function PregameMatchup({ game, home, away, players, stats, games, teams, loading, error }: {
  game: LeagueGame; home?: LeagueTeam; away?: LeagueTeam; players: Play[];
  stats: Record<string, string>[]; games: LeagueGame[]; teams: LeagueTeam[]; loading: boolean; error: string;
}) {
  const previous = previousMatchups(games, game);
  const estimate = matchupEstimate(previous, game.Home, game.Away);
  const teamCard = (team: LeagueTeam | undefined, side: "home" | "away") => {
    const abbrev = String(team?.Abbrev ?? (side === "home" ? game.Home : game.Away));
    const uniform = teamValue(team, side === "home" ? "Home Uniform" : "Away Uniform");
    return <article className="pregame-team-card">
      <header><TeamLogo src={team?.Logo} className="pregame-team-logo" alt="" /><div><span>{side} team</span><h2>{teamValue(team, "Location") || teamValue(team, "City")} {teamValue(team, "Name") || abbrev}</h2></div></header>
      <div className="pregame-uniform">{uniform ? <img src={uniform} alt={`${abbrev} ${side} uniform`} /> : <span>Uniform unavailable</span>}</div>
    </article>;
  };
  const converted = (side: "Home" | "Away", team?: LeagueTeam) => stats.filter(row => {
    const player = players.find(player => normalizedTeamKey(player.name ?? player.Name) === normalizedTeamKey(row.Player ?? row.Name));
    return matchesTeam(team ?? { Abbrev: game[side] }, row.Team ?? player?.team ?? player?.Team);
  }).map(row => ({ row, playername: row.Player ?? row.Name ?? "—", team: side }));
  const rows = [...converted("Home", home), ...converted("Away", away)];
  const seasonLeaders = {
    offball: [],
    pass: rows.map(({ row, ...base }) => ({ ...base, yards: seasonStat(row, "Passing Yards"), attempts: seasonStat(row, "Passing Attempts"), completions: seasonStat(row, "Completions"), tds: seasonStat(row, "Passing TD"), ints: seasonStat(row, "Interceptions Thrown") })).filter(row => row.attempts > 0 || row.yards !== 0),
    rush: rows.map(({ row, ...base }) => ({ ...base, yards: seasonStat(row, "Rushing Yards"), carries: seasonStat(row, "Carries"), tds: seasonStat(row, "Rushing TD") })).filter(row => row.carries > 0 || row.yards !== 0),
    recs: rows.map(({ row, ...base }) => ({ ...base, yards: seasonStat(row, "Receiving Yards"), receptions: seasonStat(row, "Receptions"), targets: seasonStat(row, "Targets"), tds: seasonStat(row, "Receiving TD") })).filter(row => row.targets > 0 || row.receptions > 0 || row.yards !== 0),
    def: rows.map(({ row, ...base }) => ({ ...base, yards: 0, tackles: seasonStat(row, "Tackles"), sacks: seasonStat(row, "Sacks") })),
  };
  const recent = (team: string, details?: LeagueTeam) => <div className="pregame-recent-team">
    <h3><TeamLogo src={details?.Logo} className="pregame-team-logo" />{details?.Name || team}</h3>
    <table><thead><tr><th>Week</th><th>Opponent</th><th>Result</th></tr></thead><tbody>
      {recentTeamGames(previous, team).map(matchup => {
        const atHome = matchup.Home === team;
        const opponent = atHome ? matchup.Away : matchup.Home;
        const opponentTeam = teams.find(candidate => matchesTeam(candidate, opponent));
        const score = Number(atHome ? matchup.HomeScore : matchup.AwayScore), against = Number(atHome ? matchup.AwayScore : matchup.HomeScore);
        const result = score > against ? "W" : score < against ? "L" : "T";
        return <tr key={matchup.GameId}><td>{matchup.Week}</td><td><span className="pregame-opponent">{atHome ? "vs" : "@"}<TeamLogo src={opponentTeam?.Logo} className="team-logo-small" />{opponent}</span></td><td><b className={`pregame-result result-${result}`}>{result}</b> {score}–{against}</td></tr>;
      })}
    </tbody></table>
    {!recentTeamGames(previous, team).length && <p>{loading ? "Loading recent games…" : error ? "Recent games unavailable." : "No completed games yet this season."}</p>}
  </div>;
  const homeColor = teamValue(home, "Primary Color") || "var(--control-accent)";
  let awayColor = teamValue(away, "Primary Color") || "var(--text-muted)";
  if (awayColor.toLowerCase() === homeColor.toLowerCase()) awayColor = teamValue(away, "Secondary Color") || "var(--text-muted)";
  return <div className="pregame-preview">
    <section className="pregame-matchup" aria-label="Pregame uniforms"><div className="pregame-heading"><span>Pregame matchup</span><h1>Today's uniforms</h1></div><div className="pregame-team-grid">{teamCard(home, "home")}{teamCard(away, "away")}</div></section>
    <section className="pregame-panel" aria-label="Matchup predictor"><h2>MATCHUP PREDICTOR</h2>
      <div className="pregame-predictor"><div><strong>{estimate ? `${estimate.home.toFixed(1)}%` : "—"}</strong><span>{game.Home}</span></div>
        <div className="pregame-donut" role="img" aria-label={estimate ? `${game.Home} ${estimate.home}%, ${game.Away} ${estimate.away}%` : "Prediction unavailable"} style={{ background: `conic-gradient(${homeColor} 0 ${estimate?.home ?? 50}%, ${awayColor} ${estimate?.home ?? 50}% 100%)` }}><div><TeamLogo src={home?.Logo} className="pregame-team-logo" /><TeamLogo src={away?.Logo} className="pregame-team-logo" /></div></div>
        <div><strong>{estimate ? `${estimate.away.toFixed(1)}%` : "—"}</strong><span>{game.Away}</span></div></div>
      <p>{estimate ? "Estimate based on season scoring margins, adjusted toward an even matchup for small samples." : loading ? "Loading matchup data…" : error ? "Matchup data unavailable." : "Prediction available once both teams have completed a game this season."}</p>
    </section>
    <LeaderCard game={{ ...game, HomeLogo: home?.Logo ?? game.HomeLogo, AwayLogo: away?.Logo ?? game.AwayLogo }} history={[]} players={players} setTab={() => {}} seasonStats={seasonLeaders} />
    <section className="pregame-panel" aria-label="Last five games"><h2>LAST FIVE GAMES</h2><div className="pregame-recent-grid">{recent(game.Home, home)}{recent(game.Away, away)}</div></section>
  </div>;
}

/**
 * Main live-game container. It loads API data, owns the current tab and live
 * game state, coordinates the field/controls components, dispatches play calls
 * to the engine, and persists successful play results back to the backend.
 */
export function GameCenter({
  game,
  onBack,
  onGameUpdate,
}: {
  game: LeagueGame;
  onBack: () => void;
  onGameUpdate?: (game: LeagueGame) => void;
}) {
  const [tab, setTab] = useState<GameTab>("gamecast");
  const [watchingReplay, setWatchingReplay] = useState<{ playId?: string } | null>(null);
  const [confirmReplay, setConfirmReplay] = useState(false);
  const [currentGame, setCurrentGame] = useState(game);
  const [history, setHistory] = useState<Play[]>([]);
  const [players, setPlayers] = useState<Play[]>([]);
  const [teams, setTeams] = useState<LeagueTeam[]>([]);
  const [seasonGames, setSeasonGames] = useState<LeagueGame[]>([]);
  const [pregameLoading, setPregameLoading] = useState(true);
  const [pregameError, setPregameError] = useState("");
  const [seasonStats, setSeasonStats] = useState<Record<string, string>[]>([]);
  const [settings, setSettings] = useState<FrontendSettings>(
    normalizeFrontendSettings({}),
  );
  const [playOptions, setPlayOptions] = useState<PlayCallOptions>({
    clockMode: "Normal",
    formation: {},
    routes: {},
    reads: {},
    routeDepths: {},
  });
  const [gameError, setGameError] = useState("");
  const [missingTry, setMissingTry] = useState<MissingTouchdownTryPreview | null>(null);
  const [isSavingPlay, setIsSavingPlay] = useState(false);
  const [isResettingPlay, setIsResettingPlay] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [settingFormation, setSettingFormation] = useState(false);
  const [autoCloseFormationOnSave, setAutoCloseFormationOnSave] =
    useState(false);
  const [selectedFormationPlayer, setSelectedFormationPlayer] = useState("");
  const [passSetup, setPassSetup] = useState(false);
  const [runSetup, setRunSetup] = useState(false);
  const [personnelRelease, setPersonnelRelease] = useState<"snap" | "timeout" | null>(null);
  const beforeKickingOptions = useRef<PlayCallOptions | null>(null);
  const [selectedPlayType, setSelectedPlayType] = useState<"run" | "pass" | "field-goal" | "punt" | "spike" | "kneel" | null>(null);
  const [selectedRoutePlayer, setSelectedRoutePlayer] = useState("");
  const [animationRequest, setAnimationRequest] = useState<{
    id: number;
    plan: AnimationPlan;
  } | null>(null);
  const [tossPhase, setTossPhase] = useState<TossPhase>("idle");
  const [tossCall, setTossCall] = useState<TossSide | null>(null);
  const [tossResult, setTossResult] = useState<TossSide | null>(null);
  const [tossError, setTossError] = useState("");
  const tossTimerRef = useRef<number | null>(null);
  const animationSequenceRef = useRef(0);
  const animationResolverRef = useRef<{
    id: number;
    resolve: () => void;
  } | null>(null);
  const previousPossessionRef = useRef(currentGame.Possession);
  const overtime = overtimeState(currentGame);
  const awaitingOvertime = needsOvertimeToss(currentGame);
  const awaitingToss = isPregame(currentGame) || awaitingOvertime;
  const gameIsFinal = /^(FINAL|F)$/i.test(String(currentGame.Qtr));
  useEffect(() => {
    let active = true;
    setMissingTry(null);
    if (gameIsFinal) getMissingTouchdownTry(currentGame.GameId)
      .then(preview => { if (active) setMissingTry(preview); })
      .catch(error => { if (active) setGameError(error instanceof Error ? error.message : "Unable to check for a missing try."); });
    return () => { active = false; };
  }, [gameIsFinal, currentGame.GameId, currentGame.StateVersion]);
  const completeMissingTry = async () => {
    if (!missingTry?.available || playInFlightRef.current) return;
    playInFlightRef.current = true; setIsSavingPlay(true); setGameError("");
    try {
      const { gameState } = await resumeTouchdownTry(currentGame.GameId, missingTry);
      const resumed = normalizeGame(currentGame, gameState);
      setCurrentGame(resumed); onGameUpdate?.(resumed); setMissingTry(null); setBroadcastOpen(true);
    } catch (error) { setGameError(error instanceof Error ? error.message : "Unable to resume the try."); }
    finally { playInFlightRef.current = false; setIsSavingPlay(false); }
  };

  const playInFlightRef = useRef(false);
  const ctx = useMemo(
    () => ({ players, settings, historyLength: history.length }),
    [players, settings, history.length],
  );
  const homeTeamDetails = useMemo(() => {
    return findTeam(teams, currentGame.Home, game.Home, currentGame.HomeName);
  }, [currentGame.Home, currentGame.HomeName, game.Home, teams]);
  const awayTeamDetails = useMemo(
    () => findTeam(teams, currentGame.Away, game.Away, currentGame.AwayName),
    [currentGame.Away, currentGame.AwayName, game.Away, teams],
  );
  useEffect(() => {
    let active = true;
    setGameError("");

    // Team metadata drives the uniform preview, so it must not be held hostage
    // by the optional season-leader request.
    Promise.all([
      getGameState(game.GameId),
      getPlayHistory(game.GameId),
      getPlayerTraits(),
      getFrontendSettings(),
      getTeams(),
    ])
      .then(([stateRes, historyRes, playerRes, settingsRes, teamsRes]) => {
        if (!active) return;

        const loadedSettings = normalizeFrontendSettings(settingsRes);
        const loadedTeams = teamsRes.teams as LeagueTeam[];
        const normalizedGame = normalizeGame(game, stateRes.gameState);

        // Set independent API-backed state immediately. If later player/fatigue
        // processing throws, the team metadata and matchup data still load.
        setTeams(loadedTeams);
        setSettings(loadedSettings);
        setCurrentGame(normalizedGame);
        setPlayOptions(options => ({ ...options, clockMode: normalizedGame.ClockMode ?? "Normal" }));
        setHistory(historyRes.plays);
        const latestType = str(playField(historyRes.plays.at(-1) ?? {}, "playtype", "PlayType"));
        setPersonnelRelease(latestType === "Timeout" ? "timeout" : normalizedGame.PreparedPlay ? null : "snap");

        const loadedPlayers = playerRes.players.map((player) => {
          const team = loadedTeams.find((candidate) =>
            matchesTeam(candidate, player.team),
          );
          const homePlayer = matchesTeam(team ?? {}, normalizedGame.Home);
          return {
            ...player,
            jersey: teamValue(
              team,
              homePlayer ? "Home Jersey Crop" : "Away Jersey Crop",
            ),
          };
        });

        applyFatigueFromPlayHistory(
          {
            players: loadedPlayers,
            settings: loadedSettings,
            historyLength: historyRes.plays.length,
          },
          historyRes.plays,
        );

        const firstPossession = str(
          playField(historyRes.plays[0], "Possession", "possession"),
        );
        normalizedGame.OpeningPossession =
          firstPossession === "Home" || firstPossession === "Away"
            ? firstPossession
            : Number(normalizedGame.Qtr) === 1 &&
                (normalizedGame.Possession === "Home" ||
                  normalizedGame.Possession === "Away")
              ? normalizedGame.Possession
              : normalizedGame.OpeningPossession;

        // Re-apply the normalized game after OpeningPossession is resolved.
        setCurrentGame({ ...normalizedGame });
        setBroadcastOpen(false);
        setPlayers(loadedPlayers);
      })
      .catch((error: unknown) => {
        if (active) setGameError(`Failed to load live game data: ${error instanceof Error ? error.message : String(error)}`);
      });

    setPregameLoading(true);
    setPregameError("");
    setSeasonGames([]);
    getGamesList().then(response => { if (active) setSeasonGames(response.games as LeagueGame[]); })
      .catch(() => { if (active) setPregameError("Unable to load season games."); })
      .finally(() => { if (active) setPregameLoading(false); });

    // Keep the optional season-total request separate. Keep this
    // optional request separate so leader data cannot block teams or players.
    getPlayerStats()
      .then((response) => {
        if (active) setSeasonStats(response.playerStats);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setGameError(`Failed to load season leaders: ${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      active = false;
    };
  }, [game]);

  useEffect(() => () => {
    if (tossTimerRef.current !== null) window.clearTimeout(tossTimerRef.current);
  }, []);

  const beginGame = () => {
    if (!awaitingToss) return;
    setTossCall(null);
    setTossResult(null);
    setTossError("");
    setTossPhase("call");
  };

  const callToss = (call: TossSide) => {
    const result: TossSide = Math.random() < 0.5 ? "Heads" : "Tails";
    setTossCall(call);
    setTossResult(result);
    setTossPhase("flipping");
    tossTimerRef.current = window.setTimeout(() => {
      setTossPhase("decision");
      if (call !== result) {
        const awayChoice: TossChoice = Math.random() < 0.8 ? "receive" : "kick";
        tossTimerRef.current = window.setTimeout(() => {
          tossTimerRef.current = null;
          void finishToss(awayChoice, call, result);
        }, 1200);
      } else {
        tossTimerRef.current = null;
      }
    }, 1400);
  };

  const finishToss = async (
    winnerChoice: TossChoice,
    completedCall = tossCall,
    completedResult = tossResult,
  ) => {
    if (!completedCall || !completedResult) return;
    const startedGame = gameAfterToss(currentGame, completedCall, completedResult, winnerChoice);
    const receivingTeam = startedGame.Possession;
    const ballOn = startedGame.BallOn;
    setTossPhase("saving");
    setTossError("");
    try {
      const saved = await savePlayAndGame(startedGame.GameId, {
        expectedVersion: currentGame.StateVersion,
        game: {
          gameId: startedGame.GameId,
          quarter: startedGame.Qtr,
          overtime: overtimeState(startedGame),
          time: 900,
          down: 1,
          distance: 10,
          ballOn,
          homeScore: startedGame.HomeScore,
          awayScore: startedGame.AwayScore,
          driveStart: ballOn,
          previous: ballOn,
          possession: receivingTeam,
          homeTimeouts: Number(startedGame.HomeTimeouts ?? 3),
          awayTimeouts: Number(startedGame.AwayTimeouts ?? 3),
          clockRunning: false, clockMode: "Normal", preparedPlay: null,
        },
      });
      startedGame.StateVersion = saved.version;
      setCurrentGame(startedGame);
      previousPossessionRef.current = receivingTeam;
      setBroadcastOpen(true);
      setTossPhase("idle");
      onGameUpdate?.(startedGame);
    } catch (error) {
      setTossError(error instanceof Error ? error.message : "Failed to start the game");
      setTossPhase("decision");
    }
  };

  const homeWonToss = Boolean(tossCall && tossResult && tossCall === tossResult);

  useEffect(() => {
    if (previousPossessionRef.current === currentGame.Possession) return;
    previousPossessionRef.current = currentGame.Possession;
    beforeKickingOptions.current = null;
    // A new possession means the old offense has left the field, so discard the saved offensive setup, routes, reads, runner, and generated defensive mirror before the next team starts choosing personnel.
    setPlayOptions((options) => ({
      ...options,
      clockMode: "Normal",
      formation: {},
      routes: {},
      reads: {},
      routeDepths: {},
      runner: undefined,
      defense: [],
    }));
    setSettingFormation(false);
    setSelectedFormationPlayer("");
    setPassSetup(false);
    setRunSetup(false);
    setSelectedPlayType(null);
    setSelectedRoutePlayer("");
  }, [currentGame.Possession]);
  const [scoreBanner,setScoreBanner]=useState<{side:'Home'|'Away';label:'TOUCHDOWN'|'FIELD GOAL'|'SAFETY';game:LeagueGame}|null>(null);
  const touchdownResolver=useRef<(()=>void)|null>(null);
  const finishTouchdown=useCallback(()=>{setScoreBanner(null);touchdownResolver.current?.();touchdownResolver.current=null;},[]);
  useEffect(()=>()=>{touchdownResolver.current?.();},[]);
  const persist = async (result: ReturnType<typeof runPlay>) => {
    if (playInFlightRef.current) return;
    playInFlightRef.current = true;
    setGameError("");
    const previousGame = currentGame;
    if (result.game.Possession !== previousGame.Possession) result.game.ClockMode = "Normal";
    else if (String(result.game.Qtr) === String(previousGame.Qtr)) result.game.ClockMode = playOptions.clockMode ?? "Normal";
    const fatigueSnapshot = players.map((player) => ({
      player,
      energy: player.energy,
      temporaryFatigue: player.temporaryFatigue,
    }));
    const offenseIsHome = currentGame.Possession === "Home";
    const offenseTeam = offenseIsHome ? currentGame.Home : currentGame.Away;
    const defenseTeam = offenseIsHome ? currentGame.Away : currentGame.Home;
    const possessionChanged = result.game.Possession !== currentGame.Possession;
    const trailingDrivePlays = [...history]
      .reverse()
      .findIndex(
        (play) =>
          str(playField(play, "Possession", "possession")) !==
          currentGame.Possession,
      );
    const priorDrivePlays =
      trailingDrivePlays === -1 ? history.length : trailingDrivePlays;
    const fatigueRecovery = applyFatigueRecovery(ctx, {
      offenseTeam: String(offenseTeam ?? ""),
      defenseTeam: String(defenseTeam ?? ""),
      offensivePlayers: Object.values(playOptions.formation ?? {}),
      opponentDrivePlays: possessionChanged ? priorDrivePlays + 1 : 0,
    });
    Object.assign(result.play, { fatigueRecovery, offensivePlayers: Object.values(playOptions.formation ?? {}).filter(Boolean) });
    setIsSavingPlay(true);
    const gamePayload = {
      clockRunning: Boolean(result.game.ClockRunning),
      clockMode: result.game.ClockMode ?? "Normal",
      preparedPlay: result.game.PreparedPlay ?? null,
      gameId: result.game.GameId,
      quarter: result.game.Qtr,
      overtime: overtimeState(result.game),
      pendingConversion:result.game.PendingConversion??null,
      time: result.game.Time,
      down: result.game.Down,
      distance: result.game.Distance,
      ballOn: result.game.BallOn,
      homeScore: result.game.HomeScore,
      awayScore: result.game.AwayScore,
      driveStart: (result.game as unknown as Record<string, unknown>)
        .DriveStart,
      previous: currentGame.BallOn,
      possession: result.game.Possession,
      homeTimeouts: (result.game as unknown as Record<string, unknown>)
        .HomeTimeouts,
      awayTimeouts: (result.game as unknown as Record<string, unknown>)
        .AwayTimeouts,
    };
    try {
      const saved = await savePlayAndGame(result.game.GameId, {
        expectedVersion: currentGame.StateVersion,
        play: result.play,
        game: gamePayload,
      });
      result.game.StateVersion = saved.version;
      const animation = (result.play as Record<string, unknown>).animation;
      if (animation && typeof animation === "object") {
        const id = ++animationSequenceRef.current;
        await new Promise<void>((resolve) => {
          animationResolverRef.current = { id, resolve };
          setAnimationRequest({ id, plan: animation as AnimationPlan });
        });
      }
      const scoringResult = String(result.play.result);
      const label = scoringResult === 'Touchdown' ? 'TOUCHDOWN' : scoringResult === 'Kick FG' ? 'FIELD GOAL' : scoringResult === 'Safety' ? 'SAFETY' : null;
      if (label && !isConversionPlay(result.play)) {
        const side = scoringResult === 'Safety'
          ? previousGame.Possession === 'Home' ? 'Away' : 'Home'
          : Number(result.game.HomeScore) > Number(previousGame.HomeScore) ? 'Home' : 'Away';
        setScoreBanner({ side, label, game: result.game });
        await new Promise<void>(resolve => { touchdownResolver.current = resolve; });
      }
      // Preserve the pre-snap situation while the play runs. This state change
      // advances the markers and resets the formation only after animation.
      setCurrentGame(result.game);
      setPersonnelRelease(result.play.playtype === "Timeout" ? "timeout" : "snap");
      onGameUpdate?.(result.game);
      setHistory((h) => [...h, result.play]);
      setSelectedPlayType(null);
      setPassSetup(false);
      setRunSetup(false);
      setPlayOptions((options) => ({
        ...options,
        // A clock choice made after the snap must drive the NEXT runoff.
        clockMode: clockModeForNextPlay(previousGame, result.game, options.clockMode ?? "Normal"),
        runner: undefined,
        routes: {},
        reads: {},
        routeDepths: {},
      }));
    } catch (error) {
      fatigueSnapshot.forEach(({ player, energy, temporaryFatigue }) => {
        player.energy = energy;
        player.temporaryFatigue = temporaryFatigue;
      });
      setCurrentGame(previousGame);
      setGameError(`Save failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setIsSavingPlay(false);
      playInFlightRef.current = false;
    }
  };
  const restrictions = personnelRestrictions(playOptions.clockMode ?? "Normal",
    playOptions.clockMode === "No Huddle" ? personnelRelease !== "timeout" : personnelRelease === null);
  const changeOptions = (next: PlayCallOptions) => {
    if (next.formation) {
      const before = playOptions.formation ?? {}, after = next.formation;
      if (restrictions.positioningLocked && JSON.stringify(before) !== JSON.stringify(after)) return;
      const names = (formation: typeof before) => Object.values(formation).filter(Boolean).sort().join("\n");
      if (restrictions.substitutionsLocked && names(before) !== names(after)) return;
    }
    if (next.clockMode !== playOptions.clockMode) {
      setPersonnelRelease(null);
      setSelectedFormationPlayer("");
      if (next.clockMode === "Hurry Up") setSettingFormation(false);
    }
    setPlayOptions(next);
  };
  const selectPlay = async (type: NonNullable<typeof selectedPlayType>) => {
    if (playInFlightRef.current || isSavingPlay || awaitingToss || gameIsFinal) return;
    playInFlightRef.current = true;
    setGameError("");
    setIsSavingPlay(true);
    try {
      const kicking = type === "field-goal";
      const lineup = kicking ? kickingLineup(currentGame,players) : null;
      if (kicking) kickChance(currentGame,selectKicker(currentGame,players),ctx.settings.kicking,Boolean(currentGame.PendingConversion));
      const lastSnap = history.findLast(play => !isClockRunoff(play) && play.playtype !== "Timeout" && !isConversionPlay(play));
      const prepared = preparePlayClock(currentGame, playOptions.clockMode ?? "Normal", type, ctx, Math.random,
        { lastPlay: lastSnap, formation: playOptions.formation });
      const next = prepared.game;
      const saved = await savePlayAndGame(next.GameId, { expectedVersion: currentGame.StateVersion,
        ...(prepared.play ? { play: prepared.play } : {}),
        game: { gameId: next.GameId, quarter: next.Qtr, time: next.Time, possession: next.Possession,
          down: next.Down, distance: next.Distance, ballOn: next.BallOn, driveStart: next.DriveStart,
          homeScore: next.HomeScore, awayScore: next.AwayScore, homeTimeouts: next.HomeTimeouts,
          awayTimeouts: next.AwayTimeouts, overtime: overtimeState(next),
          clockRunning: Boolean(next.ClockRunning), clockMode: next.ClockMode ?? "Normal", preparedPlay: next.PreparedPlay ?? null } });
      next.StateVersion = saved.version;
      setCurrentGame(next);
      onGameUpdate?.(next);
      if (prepared.play) setHistory(history => [...history, prepared.play!]);
      if (currentGame.ClockRunning) setPersonnelRelease(null);
      if (String(next.Qtr) !== String(currentGame.Qtr)) setPlayOptions(options => ({ ...options, clockMode: next.ClockMode ?? "Normal" }));
      if (next.PreparedPlay) {
        if (lineup) {
          if (!beforeKickingOptions.current) beforeKickingOptions.current = playOptions;
          setPlayOptions(options => ({...options,...lineup,routes:{},reads:{},runner:undefined}));
          setSettingFormation(false); setPassSetup(false); setRunSetup(false); setSelectedFormationPlayer("");
        } else if (beforeKickingOptions.current) {
          const previousOptions = beforeKickingOptions.current;
          setPlayOptions(options => ({...previousOptions,clockMode:options.clockMode}));
          beforeKickingOptions.current = null;
        }
        setSelectedPlayType(type);
      }
      else { setSelectedPlayType(null); setPassSetup(false); setRunSetup(false); }
    } catch (error) {
      setSelectedPlayType(null); setPassSetup(false); setRunSetup(false);
      setGameError(`Could not prepare play: ${error instanceof Error ? error.message : String(error)}`);
    } finally { playInFlightRef.current = false; setIsSavingPlay(false); }
  };
  const action = (label: string, options: PlayCallOptions = playOptions) => {
    // Pregame and an unsaved toss must never enter the regular play pipeline.
    if (awaitingToss || gameIsFinal || tossPhase !== "idle") return;
    if (isSavingPlay || isResettingPlay || playInFlightRef.current) {
      setGameError("Play save in progress; wait for it to finish before snapping again.");
      return;
    }
    setGameError("");
    try {
    if(currentGame.PendingConversion?.choice==='choose'&&!['Extra Point','Two Point'].includes(label))return;
    if(currentGame.PendingConversion?.choice==='two'&&!['Run Play','Pass Play'].includes(label))return;
    if(label==='Extra Point')void persist(kickFG(currentGame,ctx));
    else if (label === "Run Play") void persist(runPlay(currentGame, ctx, options));
    else if (label === "Pass Play")
      void persist(passPlay(currentGame, ctx, options));
    else if (label === "Field Goal") void persist(kickFG(currentGame, ctx));
    else if (label === "Punt") void persist(punt(currentGame, ctx));
    else if (label === "Two Point") {
      if (beforeKickingOptions.current) { setPlayOptions(beforeKickingOptions.current); beforeKickingOptions.current=null; }
      setSelectedPlayType(null);
      const next=goForTwo(currentGame,ctx);playInFlightRef.current=true;setIsSavingPlay(true);
      void savePlayAndGame(currentGame.GameId,{expectedVersion:currentGame.StateVersion,game:{gameId:next.GameId,quarter:next.Qtr,time:next.Time,down:next.Down,distance:next.Distance,ballOn:next.BallOn,homeScore:next.HomeScore,awayScore:next.AwayScore,possession:next.Possession,pendingConversion:next.PendingConversion}}).then(saved=>{next.StateVersion=saved.version;setCurrentGame(next);onGameUpdate?.(next);}).catch(error=>setGameError(`Could not select try: ${error.message}`)).finally(()=>{playInFlightRef.current=false;setIsSavingPlay(false);});
    }
    else if (label === "Timeout" || label === "Timeout Home" || label === "Timeout Away") {
      const side = label === "Timeout Home" ? "Home" : label === "Timeout Away" ? "Away" : currentGame.Possession === "Home" ? "Home" : "Away";
      if (Number(currentGame[`${side}Timeouts`] ?? 3) > 0) void persist(handleTimeout(currentGame, ctx, side));
    }
    else if (label === "Spike") void persist(spikeBall(currentGame, ctx));
    else if (label === "Kneel") void persist(kneel(currentGame, ctx, options));
    } catch (error) { setGameError(error instanceof Error ? error.message : String(error)); }
  };
  const { plays: drivePlays, yards: driveYards } = useMemo(
    () => currentDriveSummary(history, currentGame),
    [history, currentGame],
  );
  const displayedHistory=playsWithConversions(history);
  const lastPlay = displayedHistory.length ? playText(displayedHistory[displayedHistory.length - 1]) : "";

  return (
    <div id="gameUI">
      {watchingReplay && <GameReplay game={currentGame} home={homeTeamDetails} away={awayTeamDetails} playId={watchingReplay.playId} onClose={() => setWatchingReplay(null)} />}
      {confirmReplay && createPortal(<div className="replay-confirmation" onClick={() => setConfirmReplay(false)} onKeyDown={event => { if (event.key === 'Escape') setConfirmReplay(false); }}>
        <section className="replay-confirmation__panel" role="dialog" aria-modal="true" aria-labelledby="replay-confirm-title" onClick={event => event.stopPropagation()}>
          <h2 id="replay-confirm-title">Watch replay?</h2><p>Watch the saved plays from {currentGame.Away} at {currentGame.Home}.</p>
          <div><button autoFocus type="button" onClick={() => { setConfirmReplay(false); setWatchingReplay({}); }}>Yes, watch replay</button><button type="button" onClick={() => setConfirmReplay(false)}>No</button></div>
        </section>
      </div>, document.body)}
      <button
        className="back-button league-back-button"
        type="button"
        onClick={onBack}
      >
        ← Back
      </button>
      {gameError && !broadcastOpen && <p className="game-error" role="alert">{gameError}</p>}
      <div className="game-sticky-header">
        <GameScoreboard game={scoreBanner?.game ?? currentGame} home={homeTeamDetails} away={awayTeamDetails} touchdown={scoreBanner?.side} scoringLabel={scoreBanner?.label} onTimeout={side => action(`Timeout ${side}`)} timeoutsDisabled={awaitingToss || gameIsFinal || isSavingPlay || playInFlightRef.current} onTouchdownComplete={finishTouchdown} />
        <div className="tabs">
          {(["gamecast", "playbyplay", "boxscore", "teamstats"] as GameTab[]).map(
            (t) => (
              <button
                key={t}
                className={`tab-button ${tab === t ? "active" : ""}`}
                type="button"
                onClick={() => setTab(t)}
              >
                {t === "gamecast"
                  ? "Gamecast"
                  : t === "playbyplay"
                    ? "Play-by-Play"
                    : t === "boxscore"
                      ? "Box Score"
                      : "Team Stats"}
              </button>
            ),
          )}
        </div>
      </div>
      {tab === "gamecast" && (
        <div className="tab-content active">
          {!isPregame(currentGame) && <div className="game-info">
            <div className="info-block">
              <div className="info-label">{currentGame.PendingConversion?'TRY:':'DOWN:'}</div>
              <div className="info-value">
                {currentGame.PendingConversion?(currentGame.PendingConversion.choice==='two'?'2-PT TRY':'PAT / 2-PT'):formatDownDistance(currentGame.Down, currentGame.Distance, currentGame.BallOn, currentGame.Possession)}
              </div>
            </div>
            <div className="info-block">
              <div className="info-label">BALL ON:</div>
              <div className="info-value">
                {formatBallOnForPoss(
                  currentGame.BallOn,
                  currentGame.Possession,
                )}
              </div>
            </div>
            {!currentGame.PendingConversion&&<div className="info-block">
              <div className="info-label">DRIVE:</div>
              <div className="info-value">
                {drivePlays} plays, {driveYards} yards
              </div>
            </div>}
          </div>}
          {awaitingToss && (
            <>
              <div className="pregame-start">
                <span>{awaitingOvertime ? "Tied game — ready for overtime?" : "Ready for kickoff?"}</span>
                <button className="pregame-start-button" type="button" disabled={tossPhase !== "idle"} onClick={beginGame}>
                  {awaitingOvertime ? `Start ${overtime && overtime.period > 1 ? `${overtime.period}OT` : "OT"}` : "Start Game"}
                </button>
              </div>
              {isPregame(currentGame) && <PregameMatchup
                game={currentGame}
                home={homeTeamDetails}
                away={awayTeamDetails}
                players={players}
                stats={seasonStats}
                games={seasonGames} teams={teams} loading={pregameLoading} error={pregameError}
              />}
            </>
          )}
          {tossPhase !== "idle" && (
            <div className="toss-overlay" role="dialog" aria-modal="true" aria-labelledby="toss-title">
              <section className="toss-dialog">
                <span className="toss-kicker">{awaitingOvertime ? "Overtime coin toss" : "Opening coin toss"}</span>
                <h2 id="toss-title">
                  {tossPhase === "call" ? `${currentGame.Home}, make the call` :
                    tossPhase === "flipping" ? "The coin is in the air…" :
                      tossPhase === "saving" ? "Setting the field…" :
                        homeWonToss ? `${currentGame.Home} won the toss!` : `${currentGame.Away} won the toss`}
                </h2>
                <div className={`toss-coin ${tossPhase === "flipping" ? "is-flipping" : ""}`} aria-label={tossPhase === "flipping" ? "Coin flipping" : tossResult ? `Coin landed ${tossResult}` : "Coin ready"}>
                  <span>{tossResult ? (tossResult === "Heads" ? "H" : "T") : "★"}</span>
                </div>
                {tossPhase === "call" && (
                  <div className="toss-actions">
                    <button type="button" onClick={() => callToss("Heads")}>Heads</button>
                    <button type="button" onClick={() => callToss("Tails")}>Tails</button>
                  </div>
                )}
                {tossPhase === "flipping" && <p>You called {tossCall}. Watch the flip.</p>}
                {tossPhase === "decision" && (
                  <>
                    <p>The coin landed <strong>{tossResult}</strong>. {homeWonToss ? "Choose how you want to start." : `${currentGame.Away} is making its choice…`}</p>
                    {homeWonToss && (
                      <div className="toss-actions">
                        <button type="button" onClick={() => void finishToss("receive")}>Receive the ball</button>
                        <button type="button" onClick={() => void finishToss("kick")}>Kick off</button>
                      </div>
                    )}
                  </>
                )}
                {tossPhase === "saving" && <p>The receiving team will begin at its own 25-yard line.</p>}
                {tossError && <p className="toss-error" role="alert">{tossError}</p>}
              </section>
            </div>
          )}
          {gameIsFinal && missingTry?.eligible && <section className="missing-touchdown-try" aria-label="Missing touchdown try">
            <div><h2>An untimed touchdown try is still due</h2><p>{missingTry.available
              ? `${currentGame[missingTry.team]} can still tie or take the lead. Complete an extra point or two-point try.`
              : missingTry.reason}</p></div>
            {missingTry.available && <button type="button" disabled={isSavingPlay || !players.length} onClick={() => void completeMissingTry()}>{isSavingPlay ? "Resuming try…" : "Complete touchdown try"}</button>}
          </section>}
          {gameIsFinal && <button type="button" className="watch-game-button" onClick={() => setConfirmReplay(true)}>Watch Game</button>}
          {!isPregame(currentGame) && <>
          <MiniGameField game={currentGame} onOpen={() => gameIsFinal ? setConfirmReplay(true) : setBroadcastOpen(true)} />
          <BroadcastView open={broadcastOpen} onClose={() => setBroadcastOpen(false)} game={scoreBanner?.game ?? currentGame}
            sidebar={awaitingToss ? <button type="button" className="pregame-start-button" onClick={() => { setBroadcastOpen(false); beginGame(); }}>{awaitingOvertime ? 'Start overtime' : 'Start Game'}</button> : gameError ? <p className="game-error" role="alert">{gameError}</p> : undefined}
            scoreboard={<GameScoreboard broadcast drive={!scoreBanner ? currentBroadcastDrive(history, currentGame) : undefined} game={scoreBanner?.game ?? currentGame} home={homeTeamDetails} away={awayTeamDetails}
              touchdown={scoreBanner?.side} scoringLabel={scoreBanner?.label} onTouchdownComplete={finishTouchdown}
              onTimeout={side => action(`Timeout ${side}`)} timeoutsDisabled={awaitingToss || gameIsFinal || isSavingPlay || playInFlightRef.current} />}>
              <GameField
                presentationActive={broadcastOpen}
                kickingSetup={selectedPlayType === "field-goal"}
                kickingDistance={currentGame.PendingConversion ? settings.kicking?.rules.extraPointDistance
                  : (currentGame.Possession === "Home" ? 100-Number(currentGame.BallOn) : Number(currentGame.BallOn))+(settings.kicking?.rules.fieldGoalOffset??17)}
                formationMode={selectedPlayType !== "field-goal" && settingFormation}
                formation={playOptions.formation}
                defense={playOptions.defense}
                players={players}
                ballOn={selectedPlayType === "field-goal" && currentGame.PendingConversion
                  ? currentGame.PendingConversion.team === "Home" ? 100-(settings.kicking!.rules.extraPointDistance-settings.kicking!.rules.fieldGoalOffset) : settings.kicking!.rules.extraPointDistance-settings.kicking!.rules.fieldGoalOffset
                  : currentGame.BallOn}
                distance={currentGame.Distance}
                possession={currentGame.Possession}
                selectedFormationPlayer={selectedFormationPlayer}
                passSetup={passSetup}
                runSetup={runSetup}
                runner={playOptions.runner}
                routes={playOptions.routes}
                routeDepths={playOptions.routeDepths}
                routeInfo={settings.routeInfo}
                routeTypeAirYards={settings.routeTypeAirYards}
                routesByDepth={settings.routesByDepth}
                reads={playOptions.reads}
                selectedRoutePlayer={selectedRoutePlayer}
                onRoutePlayerSelect={setSelectedRoutePlayer}
                onPassOptionsChange={(patch) =>
                  setPlayOptions((current) => ({ ...current, ...patch }))
                }
                onPassSetupClose={() => {
                  setPassSetup(false);
                  setSelectedRoutePlayer("");
                }}
                onRunnerSelect={(runner) =>
                  setPlayOptions((current) => ({ ...current, runner }))
                }
                onRunSetupClose={() => setRunSetup(false)}
                neutralChampionship={parseSeasonWeek(currentGame.Week) === "National Championship"}
                homeLogo={
                  teamValue(homeTeamDetails, "Logo") || currentGame.HomeLogo
                }
                homeTeam={currentGame.Home}
                homeTeamName={
                  teamValue(homeTeamDetails, "Name") || currentGame.Home
                }
                homeTeamLocation={
                  teamValue(homeTeamDetails, "Location") || currentGame.Home
                }
                homeTeamPrimaryColor={teamValue(
                  homeTeamDetails,
                  "Primary Color",
                )}
                awayTeam={currentGame.Away}
                animationRequest={animationRequest}
                onAnimationComplete={(id) => {
                  const pending = animationResolverRef.current;
                  if (!pending || pending.id !== id) return;
                  animationResolverRef.current = null;
                  setAnimationRequest(null);
                  pending.resolve();
                }}
                positioningLocked={selectedPlayType === "field-goal" || restrictions.positioningLocked}
                substitutionsLocked={selectedPlayType === "field-goal" || restrictions.substitutionsLocked}
                onFormationSlotClick={(slot) => {
                  if (restrictions.positioningLocked) return;
                  const currentFormation = playOptions.formation ?? {};
                  const selectedPlayer = selectedFormationPlayer;
                  const slotPlayer = currentFormation[slot];

                  if (!selectedPlayer) {
                    if (slotPlayer) setSelectedFormationPlayer(slotPlayer);
                    return;
                  }

                  const selectedPlayerEntry = Object.entries(
                    currentFormation,
                  ).find(([, player]) => player === selectedPlayer);
                  const selectedPlayerSlot = selectedPlayerEntry?.[0] as
                    | FormationSlot
                    | undefined;
                  if (restrictions.substitutionsLocked && !selectedPlayerSlot) return;
                  const nextFormation = Object.fromEntries(
                    Object.entries(currentFormation).filter(
                      ([formationSlot, player]) =>
                        formationSlot !== slot && player !== selectedPlayer,
                    ),
                  ) as Partial<Record<FormationSlot, string>>;
                  const wouldAddPlayer = !slotPlayer && !selectedPlayerSlot;
                  const currentPlayerCount =
                    Object.values(currentFormation).filter(Boolean).length;

                  if (
                    wouldAddPlayer &&
                    currentPlayerCount >= EXPECTED_PLAYERS_PER_SIDE
                  )
                    return;

                  if (selectedPlayerSlot && slotPlayer) {
                    nextFormation[selectedPlayerSlot] = slotPlayer;
                  }

                  const savedFormation = {
                    ...nextFormation,
                    [slot]: selectedPlayer,
                  };
                  setPlayOptions({
                    ...playOptions,
                    formation: savedFormation,
                    routes: {},
                    reads: {},
                    defense: buildDefense(currentGame, players, savedFormation),
                  });
                  setSelectedFormationPlayer("");
                  if (autoCloseFormationOnSave) {
                    setSettingFormation(false);
                    setAutoCloseFormationOnSave(false);
                  }
                }}
                onPlayerSubstitute={(playerName) => {
                  if (restrictions.substitutionsLocked) return;
                  setSelectedFormationPlayer(playerName);
                  setAutoCloseFormationOnSave(true);
                  setSettingFormation(true);
                }}
                onPlayerChangePosition={(playerName) => {
                  if (restrictions.positioningLocked) return;
                  setSelectedFormationPlayer(playerName);
                  setAutoCloseFormationOnSave(true);
                  setSettingFormation(true);
                }}
                onSetupTransitionChange={setIsResettingPlay}
              >
                <GameControls
                  presentationActive={broadcastOpen}
                  game={currentGame}
                  players={players}
                  options={playOptions}
                  onOptionsChange={changeOptions}
                  positioningLocked={selectedPlayType === "field-goal" || restrictions.positioningLocked}
                  substitutionsLocked={selectedPlayType === "field-goal" || restrictions.substitutionsLocked}
                  onAction={action}
                  onFormationModeChange={(active) => {
                    if (active && restrictions.positioningLocked) return;
                    setAutoCloseFormationOnSave(false);
                    setSettingFormation(active);
                  }}
                  onSelectedFormationPlayerChange={setSelectedFormationPlayer}
                  selectedFormationPlayer={selectedFormationPlayer}
                  requestedFormationMode={settingFormation}
                  disabled={awaitingToss || gameIsFinal || tossPhase !== "idle" || isSavingPlay || isResettingPlay}
                  onPassSetupChange={(active) => {
                    setPassSetup(active);
                    setSelectedRoutePlayer("");
                  }}
                  selectedPlayType={selectedPlayType}
                  onPlayTypeChange={(playType) => {
                    void selectPlay(playType);
                    setPlayOptions((current) => ({
                      ...current,
                      ...(playType === "run"
                        ? { routes: {}, reads: {}, routeDepths: {} }
                        : { runner: undefined }),
                    }));
                  }}
                  onRunSetupChange={setRunSetup}
                  canSnap={
                    selectedPlayType === "run"
                      ? Boolean(playOptions.runner)
                      : selectedPlayType === "pass"
                        ? Object.values(playOptions.routes ?? {}).some(Boolean)
                        : Boolean(selectedPlayType)
                  }
                  onSnap={() => {
                    if (selectedPlayType === "run") action("Run Play", playOptions);
                    if (selectedPlayType === "pass") action("Pass Play", playOptions);
                    if (selectedPlayType === "field-goal") action(currentGame.PendingConversion ? "Extra Point" : "Field Goal", playOptions);
                    if (selectedPlayType === "punt") action("Punt", playOptions);
                    if (selectedPlayType === "spike") action("Spike", playOptions);
                    if (selectedPlayType === "kneel") action("Kneel", playOptions);
                  }}
                />
              </GameField>
          </BroadcastView>
          {lastPlay && (
            <div className="last-play-desc">
              <strong>Last Play:</strong> <FormattedPlayText text={lastPlay} />
            </div>
          )}
          <ScoreChart game={currentGame} history={history} />
          <LeaderCard
            game={currentGame}
            history={history}
            players={players}
            setTab={setTab}
          />
          </>}
        </div>
      )}
      {tab === "playbyplay" && (
        <div className="tab-content active">
          <PlayByPlayTab game={currentGame} history={history} onReplay={playId => setWatchingReplay({ playId })} />
        </div>
      )}
      {tab === "boxscore" && (
        <div className="tab-content active">
          <BoxScoreTab game={currentGame} history={history} />
        </div>
      )}
      {tab === "teamstats" && (
        <div className="tab-content active">
          <TeamStatsTab game={currentGame} history={history} />
        </div>
      )}
    </div>
  );
}
