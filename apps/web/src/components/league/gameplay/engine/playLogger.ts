import { clockStateAfterPlay } from "../../clockRules";
import { queueTouchdownTry, finishConversion } from "./conversions";
import { elapsedPlaySeconds } from "./playClock";
import type { LeagueGame } from "../../types";
import type { NormalizedOutcome, PlayKind } from "./types";
import { n } from "./utils";
import { resolveOvertime } from "../../overtime";

/** Sheet flags can arrive as booleans, numbers, or Google Sheets TRUE/FALSE text. */
export function playFlag(value: unknown, legacy: boolean) {
  const flag = String(value ?? "")
    .trim()
    .toLowerCase();
  return ["true", "yes", "1"].includes(flag)
    ? true
    : ["false", "no", "0"].includes(flag)
      ? false
      : legacy;
}

export function determinePlayOutcome(
  result: string,
  playType: PlayKind,
  yards: number,
  receiver = "",
  tackler = "",
  recoveredBy = "",
  currentDown: unknown = 1,
): NormalizedOutcome {
  const turnover =
    ["Fumble", "Interception", "TO on Downs"].includes(result) ||
    (result === "Fumble" && recoveredBy && recoveredBy !== receiver)
      ? "Yes"
      : "";
  const defenseResult =
    result === "Sack"
      ? "Sack"
      : result === "Interception"
        ? "Interception"
        : result === "Fumble"
          ? "Fumble"
          : yards < 0
            ? "TFL"
            : "";
  const description =
    result === "Sack"
      ? "Sack"
      : result || (playType === "Pass" && !receiver ? "Incomplete" : "Normal");
  const outcome =
    result || (n(currentDown) === 4 && yards <= 0 ? "TO on Downs" : "Normal");
  void tackler;
  return { outcome, defenseResult, turnover, description };
}

export function buildGameData(game: LeagueGame, previous: unknown) {
  return {
    gameId: game.GameId,
    quarter: game.Qtr,
    time: game.Time,
    down: game.Down,
    distance: game.Distance,
    ballOn: game.BallOn,
    homeScore: game.HomeScore,
    awayScore: game.AwayScore,
    driveStart: (game as unknown as Record<string, unknown>).DriveStart,
    previous,
    possession: game.Possession,
    overtime: game.Overtime,
    pendingConversion: game.PendingConversion ?? null,
    homeTimeouts: (game as unknown as Record<string, unknown>).HomeTimeouts,
    awayTimeouts: (game as unknown as Record<string, unknown>).AwayTimeouts,
  };
}

export function logPlayToDB(
  prev: LeagueGame,
  game: LeagueGame,
  playtype: PlayKind,
  player: string,
  receiver: string,
  yards: number,
  tackler: string,
  result: string,
  historyLength: number,
  extra: Record<string, unknown> = {},
) {
  const updatedState = game as unknown as Record<string, unknown>;
  const endedHalf =
    Number(prev.Qtr) === 2 &&
    Number(game.Qtr) === 3 &&
    updatedState.EndOfHalf === true;
  const normalized = determinePlayOutcome(
    result,
    playtype,
    yards,
    receiver,
    tackler,
    String(extra.recoveredby ?? ""),
    prev.Down,
  );
  // Scoring plays reset the live game state to the opponent's kickoff spot.
  // Keep the play's actual ending spot in history so drive summaries measure
  // to the goal line instead of accidentally measuring to that reset spot.
  const scoringEndBallOn =
    normalized.outcome === "Touchdown"
      ? prev.Possession === "Home"
        ? 100
        : 0
      : normalized.outcome === "Safety"
        ? prev.Possession === "Home"
          ? 0
          : 100
        : undefined;
  const playid = `${prev.GameId}-${Date.now()}-${historyLength + 1}`;
  return {
    playLength: elapsedPlaySeconds(
      { period: prev.Qtr, seconds: prev.Time },
      { period: game.Qtr, seconds: game.Time },
    ),
    blitz: false,
    blitzBy: null,
    qbPressures: 0,
    qbHits: 0,
    qbHitBy: null,
    timeToThrow: null,
    timeUntilThrow: null,
    coveringDefender: null,
    gameid: prev.GameId,
    playid,
    time: prev.Time,
    qtr: prev.Qtr,
    possession: prev.Possession,
    down: prev.Down,
    distance: prev.Distance,
    ballon: prev.BallOn,
    playtype,
    player,
    receiver,
    yards,
    defensepredicted: extra.defensepredicted ?? "Run",
    predictioncorrect: extra.predictioncorrect ?? playtype === "Run",
    tackler,
    result: normalized.outcome,
    defenseresult: normalized.defenseResult,
    turnover: normalized.turnover,
    description: normalized.description,
    desc: normalized.description,
    recoveredby: extra.recoveredby ?? "",
    // Resolution can override these flags when a sack also causes a fumble,
    // safety, or turnover on downs. The final result is a separate fact.
    isSack: result === "Sack",
    isComplete:
      playtype === "Pass" &&
      !["Sack", "Incomplete", "Interception"].includes(result) &&
      Boolean(receiver),
    yac: 0,
    airyards: extra.airyards ?? (playtype === "Pass" ? yards : 0),
    lineMatchups: [],
    olWins: 0,
    olLosses: 0,
    dlWins: 0,
    dlLosses: 0,
    leadblocker: "",
    jukes: 0,
    trucks: 0,
    brokenTackles: 0,
    stopReason: "",
    runLog: [],
    fatigueRecovery: [],
    newdown: game.Down,
    newdist: game.Distance,
    // Preserve where the final play actually ended; the live game state has
    // already moved the ball to the receiving team's 25 for the third quarter.
    newballon:
      scoringEndBallOn ??
      (endedHalf ? updatedState.HalfEndBallOn : game.BallOn),
    endofhalf: endedHalf ? "Yes" : "",
    drivestart:
      (prev as unknown as Record<string, unknown>).DriveStart ?? prev.BallOn,
    homescore: game.HomeScore,
    awayscore: game.AwayScore,
    ...extra,
  };
}

export function buildResult(
  prev: LeagueGame,
  game: LeagueGame,
  playtype: PlayKind,
  player: string,
  receiver: string,
  yards: number,
  tackler: string,
  result: string,
  historyLength: number,
  extra: Record<string, unknown> = {},
) {
  const conversion = prev.PendingConversion?.choice === "two";
  const good =
    conversion &&
    result === "Touchdown" &&
    Number(game[`${prev.PendingConversion!.team}Score`]) >
      Number(prev[`${prev.PendingConversion!.team}Score`]);
  if (conversion) game = finishConversion(prev, Boolean(good));
  else
    game =
      result === "Touchdown"
        ? queueTouchdownTry(prev, game)
        : resolveOvertime(prev, game, result);
  game = clockStateAfterPlay(prev, game, playtype, result);
  const play = logPlayToDB(
    prev,
    game,
    playtype,
    player,
    receiver,
    yards,
    tackler,
    result,
    historyLength,
    conversion
      ? {
          ...extra,
          isConversion: true,
          conversionType: "2pt",
          conversionPlayType: playtype,
          conversionOutcome: result,
          conversionCompleted: extra.isComplete ?? false,
          touchdownPlayId: prev.PendingConversion!.touchdownPlayId,
          time: "2pt",
          qtr: prev.PendingConversion?.quarter ?? prev.Qtr,
          playLength: 0,
          down: null,
          distance: null,
          turnover: "",
          defenseresult: "",
          isSack: false,
          isComplete: false,
          lineMatchups: [],
          olWins: 0,
          olLosses: 0,
          dlWins: 0,
          dlLosses: 0,
        }
      : extra,
  );
  if (conversion) {
    play.playtype = "Two Point";
    play.result = good ? "2PT Successful" : "2PT Failed";
    play.description = play.result;
    play.desc = play.result;
  } else if (game.PendingConversion)
    game.PendingConversion.touchdownPlayId = play.playid;
  return {
    game,
    play,
    text: conversion
      ? `2-PT try is ${good ? "GOOD" : "NO GOOD"}!`
      : `${playtype}: ${result}`,
  };
}
