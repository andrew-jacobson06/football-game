import type { LeagueGame } from "../../types";
import type {
  EngineContext,
  FormationSlot,
  LineStatMatchup,
  PlayCallOptions,
} from "./types";
import { defenseTeam, offenseTeam, playerName } from "./utils";
import { formatDownDistance } from "../../leagueMappers";
import type {
  DlSwipeResult,
  RunLaneTargetResult,
  VisionCheckResult,
} from "./runEngineHelper";

export const domId = (prefix: string, position: string, name: string) =>
  `${prefix}-${position}-${name}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const imageOf = (player?: Record<string, unknown>) =>
  String(
    player?.image ??
      player?.Image ??
      player?.photo ??
      player?.Photo ??
      player?.headUrl ??
      "",
  );
export const jerseyOf = (player?: Record<string, unknown>) =>
  String(player?.jersey ?? player?.Jersey ?? player?.["Jersey Image"] ?? "");

const randomYards = (min: number, max: number, random: () => number) =>
  Number((min + random() * (max - min)).toFixed(2));

type InitialPlayerCoordinate = { lane: string; yardOffsetFromLos: number };

/**
 * Pre-snap coordinates intentionally live in the animation builder as well as
 * the renderer. A phase is allowed to move any member of either unit, so its
 * author must not have to reconstruct (or guess) where a player was before
 * that phase began. Offsets are expressed from the offense's perspective and
 * are multiplied by `direction` below, which makes the same setup work for
 * possessions moving toward either goal line.
 *
 * Keep these values in sync with GameField's visual formation templates. The
 * explicit entries are preferable to deriving lanes from position text: WR3
 * and WR4 use slot lanes, for example, while RBs line up behind the guards.
 */
export const INITIAL_COORDINATES_BY_POSITION: Record<
  string,
  InitialPlayerCoordinate
> = {
  WR1: { lane: "WR1", yardOffsetFromLos: -1 },
  WR2: { lane: "WR2", yardOffsetFromLos: -1 },
  WR3: { lane: "SLT1", yardOffsetFromLos: -1.5 },
  WR4: { lane: "SLT2", yardOffsetFromLos: -1.5 },
  RB1: { lane: "LG", yardOffsetFromLos: -6 },
  RB2: { lane: "RG", yardOffsetFromLos: -6 },
  QB: { lane: "C", yardOffsetFromLos: -3.5 },
  LT: { lane: "LT", yardOffsetFromLos: -1 },
  LG: { lane: "LG", yardOffsetFromLos: -0.75 },
  C: { lane: "C", yardOffsetFromLos: -0.5 },
  RG: { lane: "RG", yardOffsetFromLos: -0.75 },
  RT: { lane: "RT", yardOffsetFromLos: -1 },
  DB1: { lane: "LSD", yardOffsetFromLos: 1.25 },
  DB2: { lane: "RSD", yardOffsetFromLos: 1.25 },
  DB3: { lane: "RFLT", yardOffsetFromLos: 1.25 },
  LB1: { lane: "LGL", yardOffsetFromLos: 5 },
  LB2: { lane: "RGR", yardOffsetFromLos: 5 },
  LB3: { lane: "C", yardOffsetFromLos: 6 },
  DL1: { lane: "LT", yardOffsetFromLos: 1.5 },
  DL2: { lane: "LG", yardOffsetFromLos: 1.5 },
  DL3: { lane: "C", yardOffsetFromLos: 1.5 },
  DL4: { lane: "RG", yardOffsetFromLos: 1.5 },
  DL5: { lane: "RT", yardOffsetFromLos: 1.5 },
  FS: { lane: "C", yardOffsetFromLos: 14 },
  S1: { lane: "LG", yardOffsetFromLos: 13 },
  S2: { lane: "RG", yardOffsetFromLos: 13 },
};

/** Returns a stable template even when generated role numbering exceeds it. */
export const defensiveInitialCoordinate = (position: string) => {
  const normalized = position.toUpperCase();
  if (INITIAL_COORDINATES_BY_POSITION[normalized])
    return INITIAL_COORDINATES_BY_POSITION[normalized];
  const [, group, rawIndex] = normalized.match(/^(DB|LB|DL|S)(\d+)?$/) ?? [];
  const index = Number(rawIndex || 1);
  const lastTemplate = group === "DL" ? 5 : group === "S" ? 2 : 3;
  return group
    ? INITIAL_COORDINATES_BY_POSITION[
        `${group}${Math.min(Math.max(index, 1), lastTemplate)}`
      ]
    : undefined;
};

const scoreText = (game: LeagueGame) =>
  `${String(game.Home ?? "HOME")} ${Number(game.HomeScore) || 0} | ${String(game.Away ?? "AWAY")} ${Number(game.AwayScore) || 0}`;

const situationText = (game: LeagueGame) =>
  `Q${game.Qtr} ${game.Time} - ${formatDownDistance(game.Down, game.Distance, game.BallOn, game.Possession)} - Ball on ${game.BallOn}`;

export type RunAnimationPlan = {
  meta: Record<string, unknown>;
  scoreboard: { scoreText: string; situationText: string };
  camera: { note: string };
  initialFootballCarrierId?: string;
  lines: Array<{ id: string; label: string; yard: number; type: string }>;
  players: Array<Record<string, unknown>>;
  phases: Array<Record<string, unknown>>;
};

export type FirstRunChallenge = {
  defender: string;
  position: string;
  accelerationYards: number;
  wrapped: boolean;
  attempt?: "Juke" | "Truck";
  moveSucceeded?: boolean;
  carryYards?: number;
};

export type RunPursuitEvent = {
  stage: "secondary" | "breakaway";
  chaser: string;
  startYards: number;
  endYards: number;
  escaped: boolean;
};

/** Converts runner speed into an open-field animation pace of 6-9 yards/sec. */
export const breakawayDurationMs = (yards: number, speed: number) => {
  const normalizedSpeed = Math.max(0, Math.min(100, speed));
  const yardsPerSecond = 6 + (normalizedSpeed / 100) * 3;
  return Math.max(1, Math.round((Math.abs(yards) / yardsPerSecond) * 1000));
};

/**
 * Builds the animation data only after the run simulation has resolved. The
 * final phase carries the result to its ending yard before the next setup.
 */
export function runPlayJSONAnimationBuilder(
  previousGame: LeagueGame,
  updatedGame: LeagueGame,
  ctx: EngineContext,
  options: PlayCallOptions,
  runnerName: string,
  yardsGained: number,
  lineMatchups: LineStatMatchup[],
  visionCheck?: VisionCheckResult,
  runLaneTarget?: RunLaneTargetResult,
  dlSwipeResult?: DlSwipeResult | null,
  runChallenges: FirstRunChallenge[] = [],
  tacklerName = "NA",
  isBreakaway = false,
  pursuitEvents: RunPursuitEvent[] = [],
  random: () => number = Math.random,
): RunAnimationPlan {
  const formation = options.formation ?? {};
  const defense = options.defense ?? [];
  const direction = previousGame.Possession === "Away" ? -1 : 1;
  const los = Number(previousGame.BallOn);
  const offense = offenseTeam(previousGame);
  const defendingTeam = defenseTeam(previousGame);
  const rosterByName = new Map(
    ctx.players.map((player) => [playerName(player), player]),
  );
  const offenseIds = new Map<string, string>();
  const defenseIds = new Map<string, string>();
  const players: Array<Record<string, unknown>> = [];
  // Register every dressed player in the plan with concrete coordinates. A
  // later phase can consequently add pursuit, backside blocking, or any other
  // simultaneous movement without relying on GameField's fallback placement.
  for (const [slot, name] of Object.entries(formation)) {
    if (!name) continue;
    const id = domId("off", slot, name);
    const initialCoordinate = INITIAL_COORDINATES_BY_POSITION[slot] ?? {
      lane: "C",
      yardOffsetFromLos: 0,
    };
    offenseIds.set(name, id);
    players.push({
      id,
      name,
      team: offense,
      position: slot,
      role: slot,
      unit: "offense",
      lane: initialCoordinate.lane,
      yard: Number(
        (los + direction * initialCoordinate.yardOffsetFromLos).toFixed(2),
      ),
      headUrl: imageOf(rosterByName.get(name)),
      jerseyUrl: jerseyOf(rosterByName.get(name)),
    });
  }

  for (const assignment of defense) {
    const id = domId("def", assignment.position, assignment.player);
    const positionCoordinate = defensiveInitialCoordinate(assignment.position);
    const alignmentCoordinate = assignment.align
      ? INITIAL_COORDINATES_BY_POSITION[assignment.align]
      : undefined;
    // Coverage and front assignments determine the horizontal lane, while the
    // defender's own position determines depth (DL at the line, LB at level
    // two, DB/S over the top). Unknown labels still receive LOS/C coordinates,
    // preserving the invariant that lane and yard are never absent.
    const lane = alignmentCoordinate?.lane ?? positionCoordinate?.lane ?? "C";
    const yardOffsetFromLos = positionCoordinate?.yardOffsetFromLos ?? 0;
    defenseIds.set(assignment.player, id);
    players.push({
      id,
      name: assignment.player,
      team: defendingTeam,
      position: assignment.position,
      role: assignment.position,
      unit: "defense",
      alignmentSlot: assignment.align as FormationSlot | undefined,
      lane,
      yard: Number((los + direction * yardOffsetFromLos).toFixed(2)),
      headUrl: imageOf(rosterByName.get(assignment.player)),
      jerseyUrl: jerseyOf(rosterByName.get(assignment.player)),
    });
  }

  const quarterbackName = formation.QB ?? "";
  const centerName = formation.C ?? "";
  const quarterbackId = offenseIds.get(quarterbackName);
  const centerId = offenseIds.get(centerName);
  const runnerId = offenseIds.get(runnerName);
  const runnerSlot = (Object.entries(formation).find(
    ([slot, name]) => name === runnerName && /^RB[12]$/.test(slot),
  )?.[0] ?? "RB1") as "RB1" | "RB2";
  const handoffLane = runnerSlot === "RB2" ? "CR" : "CL";

  const lineClashPlayers: Array<Record<string, unknown>> = [];
  const lineStrugglePlayers: Array<Record<string, unknown>> = [];
  const lineResolutionPlayers: Array<Record<string, unknown>> = [];
  const labels: Array<Record<string, unknown>> = [];

  for (const matchup of lineMatchups) {
    const olId = offenseIds.get(matchup.offensePlayer);
    const dlId = defenseIds.get(matchup.defensePlayer);
    if (!olId || !dlId) continue;

    const olStart = los;
    const dlStart = los + direction * 1.5;
    const contactYard = Number((los + direction * 0.75).toFixed(2));
    const olWon = matchup.winner === "OL";

    const struggleAmount = randomYards(0.15, 0.4, random);
    const winnerPush = randomYards(1.25, 2.5, random);
    const loserGive = randomYards(0.65, 1.35, random);

    lineClashPlayers.push(
      {
        playerId: olId,
        lane: matchup.slot,
        yard: Number((contactYard - direction * 0.12).toFixed(2)),
        className: "line-clash",
      },
      {
        playerId: dlId,
        lane: matchup.slot,
        yard: Number((contactYard + direction * 0.12).toFixed(2)),
        className: "line-clash",
      },
    );

    lineStrugglePlayers.push(
      {
        playerId: olId,
        path: [
          {
            lane: matchup.slot,
            yard: Number((contactYard + direction * struggleAmount).toFixed(2)),
            className: "line-battle",
            durationMs: 180,
          },
          {
            lane: matchup.slot,
            yard: Number((contactYard - direction * struggleAmount).toFixed(2)),
            className: "line-battle",
            durationMs: 180,
          },
          {
            lane: matchup.slot,
            yard: Number((contactYard + direction * 0.08).toFixed(2)),
            className: "line-battle",
            durationMs: 180,
          },
        ],
      },
      {
        playerId: dlId,
        path: [
          {
            lane: matchup.slot,
            yard: Number((contactYard - direction * struggleAmount).toFixed(2)),
            className: "line-battle",
            durationMs: 180,
          },
          {
            lane: matchup.slot,
            yard: Number((contactYard + direction * struggleAmount).toFixed(2)),
            className: "line-battle",
            durationMs: 180,
          },
          {
            lane: matchup.slot,
            yard: Number((contactYard - direction * 0.08).toFixed(2)),
            className: "line-battle",
            durationMs: 180,
          },
        ],
      },
    );

    const olResultYard = olWon
      ? Number((olStart + direction * winnerPush).toFixed(2))
      : Number((olStart - direction * loserGive).toFixed(2));
    const dlResultYard = olWon
      ? Number((dlStart + direction * winnerPush).toFixed(2))
      : Number((dlStart - direction * winnerPush).toFixed(2));

    lineResolutionPlayers.push(
      {
        playerId: olId,
        lane: matchup.slot,
        yard: olResultYard,
        className: olWon ? "ol-win" : "ol-lost",
      },
      {
        playerId: dlId,
        lane: matchup.slot,
        yard: dlResultYard,
        className: olWon ? "dl-lost" : "dl-win",
      },
    );

    labels.push({
      id: `${olId}-${dlId}`,
      text: `${olWon ? matchup.offensePlayer : matchup.defensePlayer} wins`,
      lane: matchup.slot,
      yard: Number(((olResultYard + dlResultYard) / 2).toFixed(2)),
      className: olWon ? "win" : "loss",
      visible: true,
    });
  }

  const quarterbackStartYard = Number(
    (
      los +
      direction * INITIAL_COORDINATES_BY_POSITION.QB.yardOffsetFromLos
    ).toFixed(2),
  );
  const centerStartYard = Number(
    (
      los +
      direction * INITIAL_COORDINATES_BY_POSITION.C.yardOffsetFromLos
    ).toFixed(2),
  );
  const snapReceptionYard = Number(
    (quarterbackStartYard + direction * 0.35).toFixed(2),
  );
  const quarterbackExchangeYard = Number(
    (quarterbackStartYard - direction * 0.5).toFixed(2),
  );
  const handoffMeshYard = Number((los - direction * 4.75).toFixed(2));
  const runnerHandoffYard = Number((handoffMeshYard - direction * 0.1).toFixed(2));

  const snapReceptionPlayers: Array<Record<string, unknown>> = [];
  if (centerId)
    snapReceptionPlayers.push({
      playerId: centerId,
      lane: "C",
      yard: centerStartYard,
      className: "snapping",
      action: "idle",
    });
  if (quarterbackId)
    snapReceptionPlayers.push({
      playerId: quarterbackId,
      lane: "C",
      yard: snapReceptionYard,
      className: "receiving-snap",
      action: "idle",
    });

  const secureSnapPlayers: Array<Record<string, unknown>> = quarterbackId
    ? [
        {
          playerId: quarterbackId,
          lane: "C",
          yard: quarterbackExchangeYard,
          className: "handoff-qb",
          action: "idle",
        },
      ]
    : [];

  const meshApproachPlayers: Array<Record<string, unknown>> = [
    ...lineClashPlayers,
  ];
  if (quarterbackId)
    meshApproachPlayers.push({
      playerId: quarterbackId,
      lane: handoffLane,
      yard: handoffMeshYard,
      className: "handoff-qb",
      action: "idle",
    });
  if (runnerId)
    meshApproachPlayers.push({
      playerId: runnerId,
      lane: handoffLane,
      yard: runnerHandoffYard,
      className: "handoff-target",
      action: "idle",
    });

  const handoffTransferPlayers: Array<Record<string, unknown>> = [
    ...lineStrugglePlayers,
  ];
  if (quarterbackId)
    handoffTransferPlayers.push({
      playerId: quarterbackId,
      lane: handoffLane,
      yard: handoffMeshYard,
      className: "handoff-giving",
      action: "idle",
    });
  if (runnerId)
    handoffTransferPlayers.push({
      playerId: runnerId,
      lane: handoffLane,
      yard: runnerHandoffYard,
      className: "handoff-receiving",
      action: "idle",
    });

  const handoffSecurePlayers: Array<Record<string, unknown>> = [
    ...lineResolutionPlayers,
  ];
  if (quarterbackId)
    handoffSecurePlayers.push({
      playerId: quarterbackId,
      lane: handoffLane,
      yard: Number((handoffMeshYard - direction * 0.35).toFixed(2)),
      className: "handoff-finish",
      action: "idle",
    });
  if (runnerId)
    handoffSecurePlayers.push({
      playerId: runnerId,
      lane: handoffLane,
      yard: Number((runnerHandoffYard + direction * 0.35).toFixed(2)),
      className: "ball-carrier",
      action: "idle",
    });

  const scoringYard = los + direction * yardsGained;
  const isSafety = yardsGained <= 0 && (direction === 1 ? scoringYard <= 0 : scoringYard >= 100);
  const isTouchdown =
    tacklerName === "NA" &&
    (direction === 1 ? scoringYard >= 100 : scoringYard <= 0);
  // The updated game is already set for the ensuing possession after a score,
  // so finish the run two yards into the end zone instead of at the kickoff spot.
  const resultYard = isTouchdown
    ? (direction === 1 ? 102 : -2)
    : isSafety ? (direction === 1 ? -1.5 : 101.5) : Number(updatedGame.BallOn);
  const runnerSpeed = Number(rosterByName.get(runnerName)?.speed) || 0;
  const openFieldDurationMs = breakawayDurationMs(yardsGained, runnerSpeed);
  const breakawayStartYard = Number(
    (los + direction * Math.min(Math.abs(yardsGained), 8)).toFixed(2),
  );
  const successfulHoleSwipe = Boolean(
    visionCheck?.getsPastDL &&
      runLaneTarget?.selectedSide === "OL" &&
      dlSwipeResult?.tackled,
  );
  const swipeDefenderId = dlSwipeResult
    ? defenseIds.get(dlSwipeResult.defender)
    : undefined;
  const swipeBlockerLane = dlSwipeResult?.slot;
  const chosenHoleLane = runLaneTarget?.selectedSlot ?? handoffLane;
  const hiddenLabels = labels.map((label) => ({ ...label, visible: false }));
  const firstChallenge = runChallenges[0];
  const challengeDefenderId = firstChallenge
    ? defenseIds.get(firstChallenge.defender)
    : undefined;
  const challengeYard = Number(
    (los + direction * (firstChallenge?.accelerationYards ?? 0)).toFixed(2),
  );
  const challengeAssignment = firstChallenge
    ? defense.find((assignment) => assignment.player === firstChallenge.defender)
    : undefined;
  const challengeLane = challengeAssignment?.align ?? chosenHoleLane;
  const tacklerId = defenseIds.get(tacklerName);
  const cutLanes = ["LTL", "LT", "LG", "CL", "C", "CR", "RG", "RT", "RTR"];
  const holeIndex = Math.max(0, cutLanes.indexOf(chosenHoleLane));
  const fakeLeft = random() < 0.5;
  const jukeMove =
    firstChallenge?.attempt === "Juke" && random() >= 0.7 ? "spin" : "juke";
  const defenderIsInFront = challengeLane === chosenHoleLane;
  const powerMove = defenderIsInFront ? "truck" : "stiff-arm";
  const challengeLaneIndex = cutLanes.includes(challengeLane)
    ? cutLanes.indexOf(challengeLane)
    : holeIndex;
  const stiffArmLane = cutLanes[
    Math.max(
      0,
      Math.min(
        cutLanes.length - 1,
        challengeLaneIndex + (challengeLaneIndex < holeIndex ? -1 : 1),
      ),
    )
  ];

  const firstChallengePhases: Array<Record<string, unknown>> = firstChallenge
    ? [
        /*
         * Phase: accelerate-to-first-challenge
         * What: advances the runner and the first unblocked defender to the
         * same simulated contact yard.
         * How: both player records receive that yard while their CSS classes
         * show acceleration/pursuit; the football remains attached to runnerId.
         */
        {
          id: "accelerate-to-first-challenge",
          caption: `${runnerName} accelerates through the hole and meets ${firstChallenge.defender}.`,
          durationMs: 650,
          players: [
            ...(runnerId
              ? [{ playerId: runnerId, lane: chosenHoleLane, yard: challengeYard, className: "ball-carrier accelerating" }]
              : []),
            ...(challengeDefenderId
              ? [{ playerId: challengeDefenderId, lane: challengeLane, yard: challengeYard, className: "chasing" }]
              : []),
          ],
          labels: hiddenLabels,
          football: { mode: "carrier", carrierId: runnerId },
        },
        // Pick exactly one contact sequence from the simulation result so the
        // animation illustrates the resolved outcome rather than rerolling it.
        firstChallenge.wrapped
          ? {
              /*
               * Phase: first-challenge-wrap-tackle
               * What: shows an immediate form tackle with no attempted move.
               * How: co-locates runner and defender in the chosen lane and
               * applies the tackled/tackling CSS action classes, then holds the
               * pose long enough for the contact to read clearly.
               */
              id: "first-challenge-wrap-tackle",
              caption: `${firstChallenge.defender} wraps up ${runnerName} at the point of contact.`,
              durationMs: 450,
              holdMs: 350,
              players: [
                ...(runnerId ? [{ playerId: runnerId, lane: chosenHoleLane, yard: challengeYard, className: "tackled" }] : []),
                ...(challengeDefenderId ? [{ playerId: challengeDefenderId, lane: chosenHoleLane, yard: challengeYard, className: "tackling" }] : []),
              ],
              football: { mode: "carrier", carrierId: runnerId },
            }
          : firstChallenge.attempt === "Juke"
            ? {
                /*
                 * Phase: first-challenge-(failed-)?(juke|spin)
                 * What: shows a runner's evasive move without changing lanes.
                 * How: a juke swivels the sprite one direction and then the
                 * other at the contact point. A successful runner then bursts
                 * slightly past the defender in the same lane; a failed move
                 * ends at the contact yard.
                 */
                id: `first-challenge-${firstChallenge.moveSucceeded ? "" : "failed-"}${jukeMove}`,
                caption: firstChallenge.moveSucceeded
                  ? jukeMove === "spin"
                    ? `${runnerName} spins away from ${firstChallenge.defender}.`
                    : `${runnerName} freezes ${firstChallenge.defender} with a sharp body fake and bursts past.`
                  : jukeMove === "spin"
                    ? `${runnerName} tries to spin away, but ${firstChallenge.defender} delivers an immediate tackle.`
                    : `${runnerName} gives a sharp body fake, but ${firstChallenge.defender} stays square and makes the tackle.`,
                durationMs: 700,
                holdMs: firstChallenge.moveSucceeded ? 150 : 350,
                players: [
                  ...(runnerId
                    ? [{
                        playerId: runnerId,
                        path: jukeMove === "spin"
                          ? [
                              { lane: chosenHoleLane, yard: challengeYard, className: "spinning", durationMs: 400 },
                              { lane: chosenHoleLane, yard: firstChallenge.moveSucceeded ? Number((challengeYard + direction * 0.75).toFixed(2)) : challengeYard, className: firstChallenge.moveSucceeded ? "ball-carrier accelerating" : "tackled", durationMs: 300 },
                            ]
                          : [
                              { lane: chosenHoleLane, yard: challengeYard, facing: fakeLeft ? "left" : "right", className: "juking", durationMs: 220 },
                              { lane: chosenHoleLane, yard: challengeYard, facing: fakeLeft ? "right" : "left", className: "juking", durationMs: 220 },
                              { lane: chosenHoleLane, yard: firstChallenge.moveSucceeded ? Number((challengeYard + direction * 0.75).toFixed(2)) : challengeYard, className: firstChallenge.moveSucceeded ? "ball-carrier accelerating" : "tackled", durationMs: 260 },
                            ],
                      }]
                    : []),
                  ...(challengeDefenderId
                    ? [{ playerId: challengeDefenderId, lane: chosenHoleLane, yard: challengeYard, className: firstChallenge.moveSucceeded ? "juked" : "tackling" }]
                    : []),
                ],
                football: { mode: "carrier", carrierId: runnerId },
              }
            : [
                /*
                 * Phase: first-challenge-(truck|stiff-arm)-attempt
                 * What: stages the initial power-move collision.
                 * How: brings both players to the contact yard and adds the
                 * lowering-shoulder or stiff-arming pose before the result.
                 */
                {
                  id: `first-challenge-${powerMove}-attempt`,
                  caption: powerMove === "truck"
                    ? `${runnerName} lowers his shoulder and tries to power through ${firstChallenge.defender}.`
                    : `${runnerName} extends a stiff arm toward ${firstChallenge.defender}.`,
                  durationMs: 350,
                  players: [
                    ...(runnerId ? [{ playerId: runnerId, lane: chosenHoleLane, yard: challengeYard, className: powerMove === "truck" ? "lowering-shoulder" : "stiff-arming" }] : []),
                    ...(challengeDefenderId ? [{ playerId: challengeDefenderId, lane: challengeLane, yard: challengeYard, className: "tackling" }] : []),
                  ],
                  football: { mode: "carrier", carrierId: runnerId },
                },
                /*
                 * Phase: first-challenge power-move result
                 * What: resolves the truck/stiff-arm as a win, tackle, or drag.
                 * How: action classes show who won, lateral lane displacement
                 * sells a stiff-arm, and carryYards moves a stopped runner and
                 * tackler together to the simulation's final yard.
                 */
                {
                  id: firstChallenge.moveSucceeded
                    ? `first-challenge-${powerMove}`
                    : firstChallenge.carryYards
                      ? "first-challenge-truck-drag"
                      : "first-challenge-failed-truck",
                  caption: firstChallenge.moveSucceeded
                    ? powerMove === "truck"
                      ? `${runnerName} trucks through ${firstChallenge.defender}.`
                      : `${runnerName} stiff-arms ${firstChallenge.defender} away.`
                    : firstChallenge.carryYards
                      ? `${firstChallenge.defender} stops the truck, but ${runnerName} drags him for ${firstChallenge.carryYards} ${firstChallenge.carryYards === 1 ? "yard" : "yards"}.`
                      : `${firstChallenge.defender} stands up ${runnerName}'s truck attempt and tackles him at contact.`,
                  durationMs: 600,
                  holdMs: firstChallenge.moveSucceeded ? 150 : 350,
                  players: [
                    ...(runnerId ? [{ playerId: runnerId, lane: chosenHoleLane, yard: firstChallenge.moveSucceeded ? challengeYard : firstChallenge.carryYards ? resultYard : challengeYard, className: firstChallenge.moveSucceeded ? powerMove === "truck" ? "trucking" : "stiff-arming" : "tackled" }] : []),
                    ...(challengeDefenderId ? [{ playerId: challengeDefenderId, lane: firstChallenge.moveSucceeded && powerMove === "stiff-arm" ? stiffArmLane : chosenHoleLane, yard: firstChallenge.carryYards ? resultYard : challengeYard, className: firstChallenge.moveSucceeded ? powerMove === "truck" ? "trucked" : "stiff-armed" : "tackling" }] : []),
                  ],
                  football: { mode: "carrier", carrierId: runnerId },
                },
              ],
      ]
        .flat()
    : [];

  // A runner can beat several defenders. Preserve every simulation contact in
  // the animation instead of jumping from the first move to the final spot.
  // Each pursuit phase brings the *next* challenger to the contact point while
  // the runner accelerates there, so the defender is established before the
  // tackle, juke, or truck begins.
  const followingChallengePhases: Array<Record<string, unknown>> = runChallenges
    .slice(1)
    .flatMap((challenge, index) => {
      const defenderId = defenseIds.get(challenge.defender);
      const assignment = defense.find(({ player }) => player === challenge.defender);
      const lane = assignment?.align ?? chosenHoleLane;
      const yard = Number((los + direction * challenge.accelerationYards).toFixed(2));
      const succeeded = Boolean(challenge.moveSucceeded);
      const move = challenge.attempt?.toLowerCase() ?? "wrap";
      const stopped = challenge.wrapped || (challenge.attempt && !succeeded);
      const challengeFakeLeft = random() < 0.5;
      return [
        /*
         * Phase: pursuit-to-challenge-N
         * What: connects one successful escape to the next defender encounter.
         * How: moves runner and the next defender to this challenge's resolved
         * yard with accelerating/chasing classes and keeps the ball on runner.
         */
        {
          id: `pursuit-to-challenge-${index + 2}`,
          caption: `${runnerName} tries to accelerate away, but ${challenge.defender} closes at the next challenge point.`,
          durationMs: 650,
          players: [
            ...(runnerId ? [{ playerId: runnerId, lane: chosenHoleLane, yard, className: "ball-carrier accelerating" }] : []),
            ...(defenderId ? [{ playerId: defenderId, lane, yard, className: "chasing" }] : []),
          ],
          labels: hiddenLabels,
          football: { mode: "carrier", carrierId: runnerId },
        },
        /*
         * Phase: challenge-N-(tackle|juke|truck)
         * What: displays the outcome of every later challenge in order.
         * How: both players meet in one lane and outcome-specific CSS classes
         * plus holdMs distinguish a quick escape from a play-ending tackle.
         */
        {
          id: `challenge-${index + 2}-${stopped ? "tackle" : move}`,
          caption: challenge.wrapped
            ? `${challenge.defender} gets into position and wraps up ${runnerName}.`
            : succeeded
              ? `${runnerName} ${move === "juke" ? "jukes" : "trucks through"} ${challenge.defender} and looks to accelerate again.`
              : `${challenge.defender} defeats ${runnerName}'s ${move} attempt and makes the tackle.`,
          durationMs: move === "juke" ? 700 : 600,
          holdMs: stopped ? 350 : 150,
          players: [
            ...(runnerId
              ? move === "juke"
                ? [{
                    playerId: runnerId,
                    path: [
                      { lane: chosenHoleLane, yard, facing: challengeFakeLeft ? "left" : "right", className: "juking", durationMs: 220 },
                      { lane: chosenHoleLane, yard, facing: challengeFakeLeft ? "right" : "left", className: "juking", durationMs: 220 },
                      { lane: chosenHoleLane, yard: succeeded ? Number((yard + direction * 0.75).toFixed(2)) : yard, className: stopped ? "tackled" : "ball-carrier accelerating", durationMs: 260 },
                    ],
                  }]
                : [{ playerId: runnerId, lane: chosenHoleLane, yard, className: stopped ? "tackled" : "trucking" }]
              : []),
            ...(defenderId ? [{ playerId: defenderId, lane: chosenHoleLane, yard, className: stopped ? "tackling" : move === "juke" ? "juked" : "trucked" }] : []),
          ],
          football: { mode: "carrier", carrierId: runnerId },
        },
      ];
    });

  const challengePhases = [...firstChallengePhases, ...followingChallengePhases];

  // The resolved play selects either the line swipe or first-challenge
  // choreography; animation randomness only selects the juke fake side and
  // whether a successful or failed Juke attempt is shown as a juke or spin.
  const resultPhases: Array<Record<string, unknown>> = successfulHoleSwipe
    ? [
        /*
         * Phase: accelerate-to-swipe
         * What: sends the runner through the selected blocker-created hole.
         * How: moves the carrier up the chosen lane toward the final result (or
         * the eight-yard breakaway staging point) while hiding matchup labels.
         */
        {
          id: "accelerate-to-swipe",
          caption: `${runnerName} hits the hole behind ${runLaneTarget!.selectedPlayer}.`,
          durationMs: 650,
          players: runnerId
            ? [
                {
                  playerId: runnerId,
                  lane: chosenHoleLane,
                  yard: isBreakaway ? breakawayStartYard : resultYard,
                  className: "ball-carrier accelerating",
                },
              ]
            : [],
          labels: hiddenLabels,
          football: { mode: "carrier", carrierId: runnerId },
        },
        /*
         * Phase: dl-swipe-tackle
         * What: shows the defensive lineman crossing the block for the tackle.
         * How: the defender follows a two-point path from the blocker's lane to
         * the runner's lane, where tackle action classes and field flashes fire.
         */
        {
          id: "dl-swipe-tackle",
          caption: `${dlSwipeResult!.defender} swipes across ${dlSwipeResult!.blocker} and tackles ${runnerName}.`,
          durationMs: 450,
          players: [
            ...(runnerId
              ? [
                  {
                    playerId: runnerId,
                    lane: chosenHoleLane,
                    yard: resultYard,
                    className: "tackled",
                  },
                ]
              : []),
            ...(swipeDefenderId
              ? [
                  {
                    playerId: swipeDefenderId,
                    path: [
                      {
                        lane: swipeBlockerLane,
                        yard: resultYard,
                        className: "chasing",
                      },
                      {
                        lane: chosenHoleLane,
                        yard: resultYard,
                        className: "tackling",
                      },
                    ],
                  },
                ]
              : []),
          ],
          football: { mode: "carrier", carrierId: runnerId },
          fieldEffects: {
            firstDownFlash:
              Number(previousGame.Distance) <= Math.max(0, yardsGained),
          },
        },
        /*
         * Phase: dl-swipe-celebration
         * What: gives the lineman a readable post-tackle reaction.
         * How: leaves him at the result yard with the celebrating CSS class and
         * holds the frame before the field resets.
         */
        {
          id: "dl-swipe-celebration",
          caption: `${dlSwipeResult!.defender} celebrates the stop.`,
          durationMs: 500,
          holdMs: 500,
          players: swipeDefenderId
            ? [
                {
                  playerId: swipeDefenderId,
                  lane: chosenHoleLane,
                  yard: resultYard,
                  className: "celebrating",
                },
              ]
            : [],
          football: { mode: "carrier", carrierId: runnerId },
        },
      ]
    : challengePhases.length > 0
      ? challengePhases
      : [
        /*
         * Phase: run-result
         * What: handles runs that have no separately animated defender event.
         * How: moves the carrier directly to the resolved yard (or breakaway
         * staging point), then triggers first-down/touchdown field feedback.
         */
        {
          id: "run-result",
          caption: `${runnerName} runs for ${yardsGained} yard${Math.abs(yardsGained) === 1 ? "" : "s"}.`,
          durationMs: 900,
          holdMs: 250,
          players: runnerId
            ? [
                {
                  playerId: runnerId,
                  lane: chosenHoleLane,
                  yard: isBreakaway ? breakawayStartYard : resultYard,
                  className: "ball-carrier",
                },
              ]
            : [],
          labels: hiddenLabels,
          football: { mode: "carrier", carrierId: runnerId },
          fieldEffects: {
            touchdownFlash: resultYard === 0 || resultYard === 100,
            firstDownFlash:
              Number(previousGame.Distance) <= Math.max(0, yardsGained),
          },
        },
      ];

  const lastChallenge = runChallenges.at(-1);
  const firstChallengeShowsTackle = Boolean(
    lastChallenge &&
      (lastChallenge.wrapped ||
        (!lastChallenge.moveSucceeded && lastChallenge.attempt)),
  );
  const needsFinalTackle = Boolean(
    tacklerName &&
      tacklerName !== "NA" &&
      tacklerId &&
      !successfulHoleSwipe &&
      !firstChallengeShowsTackle,
  );
  const finalTacklePhase: Array<Record<string, unknown>> = needsFinalTackle
    ? [
        /*
         * Phase: final-tackle-pursuit
         * What: establishes the recorded tackler before the finishing contact.
         * How: moves tackler and carrier together at resultYard with chase and
         * acceleration classes, avoiding a defender suddenly appearing there.
         */
        {
          id: "final-tackle-pursuit",
          caption: `${tacklerName} tracks ${runnerName} into position for the final challenge.`,
          durationMs: 550,
          players: [
            ...(runnerId ? [{ playerId: runnerId, lane: chosenHoleLane, yard: resultYard, className: "ball-carrier accelerating" }] : []),
            { playerId: tacklerId, lane: chosenHoleLane, yard: resultYard, className: "chasing" },
          ],
          football: { mode: "carrier", carrierId: runnerId },
        },
        /*
         * Phase: final-tackle
         * What: ends the run with the recorded tackler making contact.
         * How: co-locates both sprites, applies tackled/tackling classes, and
         * holds the finished pose while the ball stays attached to the runner.
         */
        {
          id: "final-tackle",
          caption: `${tacklerName} closes on ${runnerName} and makes the tackle.`,
          durationMs: 500,
          holdMs: 400,
          players: [
            ...(runnerId
              ? [
                  {
                    playerId: runnerId,
                    lane: chosenHoleLane,
                    yard: resultYard,
                    className: "tackled",
                  },
                ]
              : []),
            {
              playerId: tacklerId,
              lane: chosenHoleLane,
              yard: resultYard,
              className: "tackling",
            },
          ],
          football: { mode: "carrier", carrierId: runnerId },
        },
      ]
    : [];

  const breakawayPhase: Array<Record<string, unknown>> = isBreakaway
    ? [{
        /*
         * Phase: breakaway-run
         * What: carries an uncontested runner through the open field.
         * How: duration is derived from yards and player speed, the carrier is
         * moved to resultYard, and a scoring run activates touchdown feedback.
         */
        id: "breakaway-run",
        caption: isTouchdown
          ? `${runnerName} breaks free and races into the end zone!`
          : `${runnerName} breaks free into the open field!`,
        durationMs: openFieldDurationMs,
        players: runnerId
          ? [{ playerId: runnerId, lane: chosenHoleLane, yard: resultYard, className: "ball-carrier accelerating" }]
          : [],
        labels: hiddenLabels,
        football: { mode: "carrier", carrierId: runnerId },
        fieldEffects: { touchdownFlash: isTouchdown },
      }]
    : [];

  const pursuitPhases: Array<Record<string, unknown>> = pursuitEvents.flatMap((event, index) => {
    const chaserId = defenseIds.get(event.chaser);
    if (!runnerId || !chaserId) return [];
    const endYard = event.escaped && event.stage === "breakaway"
      ? (direction === 1 ? 100 : 0)
      : Number((los + direction * event.endYards).toFixed(2));
    const chaseYard = Number((los + direction * event.startYards).toFixed(2));
    const prefix = `${event.stage}-pursuit-${index + 1}`;
    return [
      /*
       * Phase: (secondary|breakaway)-pursuit-N-chase
       * What: visually establishes a pursuit defender two yards behind.
       * How: advances both sprites to the simulation's pursuit start distance
       * while acceleration/chasing classes communicate their relative motion.
       */
      {
        id: `${prefix}-chase`,
        caption: `${event.chaser} is in hot pursuit of ${runnerName}.`,
        durationMs: 800,
        players: [
          { playerId: runnerId, lane: chosenHoleLane, yard: chaseYard, className: "ball-carrier accelerating" },
          { playerId: chaserId, lane: chosenHoleLane, yard: Number((chaseYard - direction * 2).toFixed(2)), className: "chasing" },
        ],
        labels: hiddenLabels,
        football: { mode: "carrier", carrierId: runnerId },
      },
      /*
       * Phase: (secondary|breakaway)-pursuit-N-(escape|tackle)
       * What: resolves whether the chaser catches the runner.
       * How: an escape preserves a three-yard gap; a tackle co-locates both
       * players. Duration scales for breakaways and scoring triggers a flash.
       */
      {
        id: `${prefix}-${event.escaped ? "escape" : "tackle"}`,
        caption: event.escaped
          ? event.stage === "breakaway"
            ? `${runnerName} pulls away from ${event.chaser} and reaches the end zone!`
            : `${runnerName} escapes ${event.chaser}, but the defense keeps chasing.`
          : `${event.chaser} catches ${runnerName} from behind and makes the tackle.`,
        durationMs: event.stage === "breakaway" ? openFieldDurationMs : 700,
        holdMs: event.escaped ? 150 : 400,
        players: [
          { playerId: runnerId, lane: chosenHoleLane, yard: endYard, className: event.escaped ? "ball-carrier accelerating" : "tackled" },
          { playerId: chaserId, lane: chosenHoleLane, yard: event.escaped ? Number((endYard - direction * 3).toFixed(2)) : endYard, className: event.escaped ? "chasing" : "tackling" },
        ],
        football: { mode: "carrier", carrierId: runnerId },
        fieldEffects: { touchdownFlash: event.escaped && event.stage === "breakaway" },
      },
    ];
  });

  const touchdownCelebrationPhase: Array<Record<string, unknown>> = isTouchdown
    ? [{
        /*
         * Phase: touchdown-celebration
         * What: finishes a scoring run with an end-zone celebration.
         * How: keeps the carrier and football two yards beyond the goal line, applies the
         * celebrating loop, and varies its duration from four to six seconds.
         */
        id: "touchdown-celebration",
        caption: `Touchdown! ${runnerName} celebrates in the end zone!`,
        durationMs: Math.round(4000 + random() * 2000),
        players: runnerId
          ? [{ playerId: runnerId, lane: chosenHoleLane, yard: resultYard, className: "celebrating" }]
          : [],
        football: { mode: "carrier", carrierId: runnerId },
        fieldEffects: { touchdownFlash: true },
      }]
    : [];

  // On successful reads, make the backfield cut its own phase. This prevents
  // the carrier from appearing to run straight through a winning lineman and
  // establishes the blocker-created gap before any upfield acceleration.
  const chooseLanePhases: Array<Record<string, unknown>> =
    visionCheck?.getsPastDL && runLaneTarget?.selectedSide === "OL"
      ? [
          /*
           * Phase: choose-run-lane
           * What: makes the back's successful vision read visible before he
           * reaches the line of scrimmage.
           * How: cuts the carrier laterally behind the selected winning blocker
           * at backfield depth and hides line-result labels for a clean handoff
           * into the next phase.
           */
          {
            id: "choose-run-lane",
            caption: `${runnerName} presses the backfield, then cuts behind ${runLaneTarget.selectedPlayer}.`,
            durationMs: 450,
            players: runnerId
              ? [
                  {
                    playerId: runnerId,
                    lane: chosenHoleLane,
                    yard: Number((los - direction * 2.25).toFixed(2)),
                    className: "ball-carrier choosing-lane",
                  },
                ]
              : [],
            labels: hiddenLabels,
            football: { mode: "carrier", carrierId: runnerId },
          },
        ]
      : [];

  const plan: RunAnimationPlan = {
    meta: {
      playId: String((updatedGame as unknown as Record<string, unknown>).PlayId ?? `RUN-${Date.now()}`),
      playType: "Run",
      offenseTeam: offense,
      defenseTeam: defendingTeam,
      direction: direction === 1 ? "upfield" : "downfield",
      startYard: los,
      endYard: resultYard,
      retainBallAfterPlay: isSafety,
      yardsGained,
    },
    scoreboard: {
      scoreText: scoreText(previousGame),
      situationText: situationText(previousGame),
    },
    camera: { note: "Manual scroll field" },
    // The single field-level football begins every play attached to the center.
    // During snap-travel this same ball is released and moved to the QB, then
    // secure-snap attaches it to the quarterback.
    initialFootballCarrierId: centerId,
    lines: [
      { id: "los", label: "LOS", yard: los, type: "los" },
      {
        id: "firstDown",
        label: "1ST",
        yard: los + direction * Number(previousGame.Distance),
        type: "firstDown",
      },
    ],
    players,
    phases: [
      /*
       * Phase: snap-travel
       * What: visibly moves the football from the center toward the quarterback.
       * How: the ball becomes free and travels along the center lane while the
       * center snaps and the quarterback reaches forward to receive it.
       */
      {
        id: "snap-travel",
        caption: `${centerName} snaps the ball to ${quarterbackName}.`,
        durationMs: 250,
        players: snapReceptionPlayers,
        football: {
          mode: "free",
          lane: "C",
          yard: snapReceptionYard,
          durationMs: 250,
        },
      },
      /*
       * Phase: secure-snap
       * What: transfers possession to the quarterback after the ball arrives.
       * How: attaches the football to the QB and moves him back toward the
       * handoff exchange depth before the line-battle phase begins.
       */
      {
        id: "secure-snap",
        caption: `${quarterbackName} secures the snap.`,
        durationMs: 350,
        holdMs: 30,
        players: secureSnapPlayers,
        football: { mode: "carrier", carrierId: quarterbackId },
      },
      /*
       * Phase: mesh-approach-line-clash
       * The QB and runner converge while the lines make first contact. The ball
       * remains attached to the QB, so it cannot jump ahead to the runner.
       */
      {
        id: "mesh-approach-line-clash",
        caption: `${quarterbackName} and ${runnerName} meet at the mesh as the lines collide.`,
        durationMs: 420,
        players: meshApproachPlayers,
        labels: labels.map((label) => ({ ...label, visible: false })),
        football: { mode: "carrier", carrierId: quarterbackId },
      },
      /*
       * Phase: handoff-transfer-line-struggle
       * The existing field football is released from the QB and visibly travels
       * into the runner's belly while each line matchup rocks back and forth.
       */
      {
        id: "handoff-transfer-line-struggle",
        caption: `${quarterbackName} places the ball into ${runnerName}'s arms while the blocks hang in the balance.`,
        durationMs: 540,
        players: handoffTransferPlayers,
        labels: labels.map((label) => ({ ...label, visible: false })),
        football: {
          mode: "free",
          lane: handoffLane,
          yard: runnerHandoffYard,
          durationMs: 360,
        },
      },
      /*
       * Phase: handoff-secured-line-resolution
       * The runner secures the same football only after it reaches the mesh.
       * Matchup winners then drive their opponent backward and reveal the result.
       */
      {
        id: "handoff-secured-line-resolution",
        caption: `${runnerName} secures the handoff as the line battles finally break.`,
        durationMs: 520,
        holdMs: 120,
        players: handoffSecurePlayers,
        labels,
        football: { mode: "carrier", carrierId: runnerId },
      },
      // Optional phases are appended in football order: backfield lane choice,
      // contact result, pursuit or uncontested breakaway, any final tackle, and
      // touchdown celebration. Each collection is empty when it does not apply.
      ...(isSafety ? [
        { id: "safety-loss", caption: `${runnerName} is driven back into the end zone.`, durationMs: 900,
          players: [
            ...(runnerId ? [{ playerId: runnerId, path: [
              { lane: chosenHoleLane, yard: los, durationMs: 300, className: "ball-carrier" },
              { lane: chosenHoleLane, yard: resultYard, durationMs: 600, className: "ball-carrier" },
            ] }] : []),
            ...(tacklerId ? [{ playerId: tacklerId, path: [
              { lane: chosenHoleLane, yard: los + direction * .5, durationMs: 300, className: "chasing" },
              { lane: chosenHoleLane, yard: resultYard, durationMs: 600, className: "chasing" },
            ] }] : []),
          ], labels: hiddenLabels, football: { mode: "carrier", carrierId: runnerId } },
        { id: "safety-tackle", caption: `SAFETY! ${tacklerName} tackles ${runnerName} in the end zone.`, durationMs: 650,
          players: [
            ...(runnerId ? [{ playerId: runnerId, lane: chosenHoleLane, yard: resultYard, action: "tackled" }] : []),
            ...(tacklerId ? [{ playerId: tacklerId, lane: chosenHoleLane, yard: resultYard, action: "tackle" }] : []),
          ], football: { mode: "carrier", carrierId: runnerId } },
        { id: "safety-celebration", caption: `${defendingTeam} celebrates the safety!`, durationMs: 1100,
          players: [...defenseIds.values()].map(playerId => ({ playerId, action: "celebration" })),
          football: { mode: "carrier", carrierId: runnerId } },
      ] : [ ...chooseLanePhases, ...resultPhases,
        ...(pursuitPhases.length ? pursuitPhases : breakawayPhase),
        ...(pursuitPhases.length ? [] : finalTacklePhase), ...touchdownCelebrationPhase ]),
      /*
       * Phase: reset-football-to-center
       * Returns the same field-level football to the center after the play.
       */
      ...(isSafety ? [] : [{
        id: "reset-football-to-center",
        caption: "The ball is reset for the next play.",
        durationMs: 1,
        football: { mode: "carrier", carrierId: centerId },
      }]),
    ],
  };

  if (isTouchdown && runnerId) {
    // Challenges/pursuits retain uncapped simulation distances. End their
    // visual sequence at the first goal-line crossing, then celebrate.
    const crossesGoal = (point: Record<string, unknown>) =>
      typeof point.yard === "number" && direction * (point.yard - (direction === 1 ? 100 : 0)) >= 0;
    const phases: Array<Record<string, unknown>> = [];
    for (const phase of plan.phases) {
      const moves = (phase.players ?? []) as Array<Record<string, unknown>>;
      const runner = moves.find(move => move.playerId === runnerId);
      const path = (runner?.path ?? []) as Array<Record<string, unknown>>;
      const crossingIndex = path.findIndex(crossesGoal);
      const finishes = runner && (crossesGoal(runner) || crossingIndex >= 0);
      if (!finishes) { phases.push(phase); continue; }
      const capPoint = (point: Record<string, unknown>) => ({ ...point,
        ...(typeof point.yard === "number" ? { yard: direction === 1 ? Math.min(point.yard, resultYard) : Math.max(point.yard, resultYard) } : {}),
      });
      phases.push({ ...phase, caption: `${runnerName} crosses the goal line for a touchdown!`, holdMs: 0,
        fieldEffects: { touchdownFlash: true },
        players: moves.map(move => {
          if (move.playerId === runnerId) return { ...move, yard: resultYard, action: "idle", className: "ball-carrier accelerating",
            ...(path.length ? { path: [...path.slice(0, crossingIndex < 0 ? path.length - 1 : crossingIndex),
              { ...(path[crossingIndex < 0 ? path.length - 1 : crossingIndex]), yard: resultYard, action: "idle", className: "ball-carrier accelerating" }] } : {}),
          };
          return { ...capPoint(move), ...(Array.isArray(move.path) ? { path: move.path.map(capPoint) } : {}) };
        }),
      });
      phases.push(...touchdownCelebrationPhase);
      plan.phases = phases;
      break;
    }
  }
  return plan;
}
