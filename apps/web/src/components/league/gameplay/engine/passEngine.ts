import type { LeagueGame } from "../../types";
import type {
  EngineContext,
  FormationSlot,
  PassBlitzGap,
  PassBlitzResult,
  PassLineConfrontationResult,
  PassPlayState,
  PlayCallOptions,
  PlayerTrait,
} from "./types";
import {
  advanceBall,
  applyHalftimeRules,
  advanceQuarter,
  byName,
  byPosition,
  choose,
  clockRunoff,
  defenseTeam,
  isSafety,
  isTouchdown,
  n,
  nextDownDistance,
  offenseTeam,
  playerName,
  switchPoss,
  trait,
  weightedChoose,
} from "./utils";
import { defendersOnField, requireDefenderOnField } from "./defensivePersonnel";
import { buildResult } from "./playLogger";
import { passPlaySeconds, sackPlaySeconds } from "./playClock";
import { checkForFumble, determineTackler, runPlay } from "./runEngine";
import { resolveDefensivePlayCall } from "./defensivePlayCall";
import { calculateTimeToThrow } from "./timeToThrow";
import { calculateRouteOpennessInputs, calculateRoutePhaseImpacts, getCurrentRouteOpenness } from "./routeOpenness";
import { routeDepthBounds } from "./routeCatalog";
import { applyFatigueToTrait } from "./fatigueEngine";
import { resolveQBPressureHit } from "./qbPressure";
import { calculateReadDefenseModifier, runUnpressuredReadLoop } from "./passReadLoop";
import { calculateThrowCompletion } from "./passCompletion";
import { rollPassInterception, rollIncompletePassInterception } from "./passInterception";
import { passPlayAnimationBuilder } from "./passPlayAnimationBuilder";
import { rollReceiverYAC } from "./receiverYAC";

/**
 * Creates the shared state carried through the pass-play pipeline. The fields
 * are deliberately small placeholders so each phase can be implemented without
 * changing the snap entry point or the phases that follow it.
 */
export function createPassPlayState(qb: string): PassPlayState {
  return {
    qb,
    phases: [],
    log: [],
    blitz: false,
    lineConfrontation: [],
    timeToThrowLineModifier: 0,
    pressure: [],
    instantPressure: false,
    pocketFormed: false,
    baseTimeToThrow: null,
    finalTimeToThrow: null,
    routes: [],
    opennessTrajectory: [],
    decision: "pending",
  };
}

const PASS_LINE_SLOTS = new Set<FormationSlot>(["LT", "LG", "C", "RG", "RT"]);

/**
 * Resolves three contests for each aligned pass-rush matchup. Each contest also
 * produces the small adjustment applied to the Settings-based time to throw.
 */
export function resolvePassLineConfrontation(
  ctx: EngineContext,
  options: PlayCallOptions,
  random: () => number = Math.random,
): PassLineConfrontationResult[] {
  return (options.defense ?? []).flatMap((assignment) => {
    const slot = assignment.align;
    if (!slot || !PASS_LINE_SLOTS.has(slot)) return [];

    const defensiveLineman = byName(ctx, assignment.player);
    const offensiveLineman = byName(ctx, options.formation?.[slot]);
    if (!defensiveLineman || !offensiveLineman) return [];

    const passRush = trait(defensiveLineman, "passRush");
    const passProtect = trait(offensiveLineman, "passProtect");
    const defensiveWinChance =
      50 + (passRush / 12) ** 2 - (passProtect / 12) ** 2;
    const contests = Array.from({ length: 3 }, () => {
      const roll = random() * 100;
      const winner = roll < defensiveWinChance ? "DL" : "OL";
      const adjustment = 0.1 + random() * 0.3;
      return {
        roll,
        winner,
        timeToThrowModifier: winner === "DL" ? -adjustment : adjustment,
      } as const;
    });
    const defensiveWins = contests.filter(({ winner }) => winner === "DL").length;
    const offensiveWins = contests.length - defensiveWins;

    return [{
      slot,
      offensiveLineman: playerName(offensiveLineman),
      defensiveLineman: playerName(defensiveLineman),
      passRush,
      passProtect,
      defensiveWinChance,
      contests,
      defensiveWins,
      offensiveWins,
      timeToThrowModifier: contests.reduce(
        (total, contest) => total + contest.timeToThrowModifier,
        0,
      ),
      winner: defensiveWins > offensiveWins ? "DL" : "OL",
    }];
  });
}

const PASS_BLITZ_GAPS: Array<{
  gap: PassBlitzGap;
  blockers: FormationSlot[];
}> = [
  { gap: "outside-left", blockers: ["LT"] },
  { gap: "LT-LG", blockers: ["LT", "LG"] },
  { gap: "LG-C", blockers: ["LG", "C"] },
  { gap: "C-RG", blockers: ["C", "RG"] },
  { gap: "RG-RT", blockers: ["RG", "RT"] },
  { gap: "outside-right", blockers: ["RT"] },
];

export function passBlitzSelectionWeight(linebacker: PlayerTrait) {
  return (trait(linebacker, "passRush") / 2) ** 2;
}

export function passBlitzInstantSackChance(
  linebacker: PlayerTrait,
  quarterback: PlayerTrait,
) {
  const linebackerValue =
    (trait(linebacker, "passRush") + trait(linebacker, "tackling")) / 2 +
    trait(linebacker, "defStars") ** 2 / 2;
  const quarterbackValue =
    (trait(quarterback, "readDefense") +
      trait(quarterback, "juke") * 2 +
      trait(quarterback, "poise")) /
    4 /
    2;
  return quarterbackValue > 0 ? linebackerValue / quarterbackValue : 0;
}

function linemanPickupScore(player: PlayerTrait | undefined) {
  return trait(player, "passProtect") + trait(player, "offStars") ** 2;
}

/** Trace the original weighted draw without consuming a second random number. */
function chooseBlitzPlayer(players: PlayerTrait[], weight: (player: PlayerTrait) => number, singleWithoutRoll = false) {
  let draw: number | null = null;
  const candidates = players.map((player) => ({ player: playerName(player), weight: Math.max(0, weight(player)) }));
  const totalWeight = candidates.reduce((sum, candidate) => sum + candidate.weight, 0);
  const selected = singleWithoutRoll && players.length === 1 ? players[0] : weightedChoose(players, weight, () => {
    const value = Math.random();
    draw = value;
    return value;
  });
  return { selected, candidates, totalWeight, roll: draw === null ? null : draw * 100,
    weightedRoll: draw === null ? null : draw * totalWeight };
}

/** Every reached or skipped blitz check is visible without changing its rolls. */
export function resolvePassBlitz(
  ctx: EngineContext,
  options: PlayCallOptions,
): PassBlitzResult | undefined {
  if (!options.blitz) return undefined;
  const skipped = (stage: string, reason: string) => console.log(`[Pass Blitz] ${stage}`, { checked: false, roll: null, reason });
  const finish = (result: PassBlitzResult) => {
    console.log("[Pass Blitz] Result", { ...result,
      outcome: result.lineBlocked ? "blocked-by-line" : result.backBlocked ? "blocked-by-back"
        : result.instantSack ? "instant-sack" : "quarterback-pressured" });
    return result;
  };
  const linebackers = (options.defense ?? [])
    .map((defender) => byName(ctx, defender.player))
    .filter((player): player is PlayerTrait => Boolean(player) &&
      String(player?.defPos ?? player?.DefPos).toUpperCase() === "LB");
  const { selected: rusher, ...rusherSelection } = chooseBlitzPlayer(linebackers, passBlitzSelectionWeight);
  console.log("[Pass Blitz] Linebacker selection", { ...rusherSelection, selected: rusher ? playerName(rusher) : null,
    weightFormula: "(passRush / 2)^2" });
  if (!rusher) {
    for (const stage of ["Gap selection", "Lineman selection", "Line pickup", "Back pickup", "Instant sack check"]) skipped(stage, "no-eligible-linebacker");
    console.log("[Pass Blitz] Result", { outcome: "no-eligible-linebacker", blitzCalled: true });
    return undefined;
  }

  const selectedGap = choose(PASS_BLITZ_GAPS);
  console.log("[Pass Blitz] Gap selection", { gap: selectedGap.gap,
    availableGaps: PASS_BLITZ_GAPS.map((gap) => gap.gap), adjacentSlots: selectedGap.blockers });
  const adjacent = selectedGap.blockers.map((slot) => byName(ctx, options.formation?.[slot]))
    .filter((player): player is PlayerTrait => Boolean(player));
  const { selected: lineman, ...lineSelection } = chooseBlitzPlayer(adjacent, linemanPickupScore, true);
  console.log("[Pass Blitz] Lineman selection", { ...lineSelection, selected: lineman ? playerName(lineman) : null,
    selectionMode: adjacent.length === 1 ? "only-adjacent-lineman" : "weighted",
    weightFormula: "passProtect + offStars^2" });
  const lineThreshold = lineman
    ? trait(lineman, "passProtect") / 1.2 + trait(lineman, "offStars") ** 2 -
      (trait(rusher, "passRush") / 10 + trait(rusher, "defStars") ** 2 / 2)
    : Number.NEGATIVE_INFINITY;
  const lineRoll = lineman ? Math.random() * 100 : null;
  const lineBlocked = lineRoll !== null && lineRoll <= lineThreshold;
  console.log("[Pass Blitz] Line pickup", { checked: Boolean(lineman), blocker: lineman ? playerName(lineman) : null,
    passProtect: lineman ? trait(lineman, "passProtect") : null, offStars: lineman ? trait(lineman, "offStars") : null,
    passRush: trait(rusher, "passRush"), defStars: trait(rusher, "defStars"),
    threshold: lineman ? lineThreshold : null, comparison: "<=", roll: lineRoll, blocked: lineBlocked,
    reason: lineman ? "checked" : "no-adjacent-lineman" });
  const base = { gap: selectedGap.gap, rusher: playerName(rusher),
    pickedUpBy: lineBlocked ? playerName(lineman) : undefined,
    lineBlocked, backBlocked: false, quarterbackPressured: false, instantSack: false };
  if (lineBlocked) {
    skipped("Back pickup", "blocked-by-line");
    skipped("Instant sack check", "blocked-by-line");
    return finish(base);
  }

  const backs = (["RB1", "RB2"] as FormationSlot[])
    .map((slot) => byName(ctx, options.formation?.[slot]))
    .filter((player): player is PlayerTrait => Boolean(player))
    .sort((a, b) => trait(b, "passProtect") - trait(a, "passProtect"));
  const back = backs[0];
  const backRoll = back ? Math.random() * 100 : null;
  const backThreshold = back ? trait(back, "passProtect") : null;
  const backBlocked = backRoll !== null && backThreshold !== null && backRoll <= backThreshold;
  console.log("[Pass Blitz] Back pickup", { checked: Boolean(back),
    candidates: backs.map((player) => ({ player: playerName(player), passProtect: trait(player, "passProtect") })),
    blocker: back ? playerName(back) : null, threshold: backThreshold, comparison: "<=", roll: backRoll, blocked: backBlocked,
    reason: back ? "checked" : "no-back-in-formation" });
  if (backBlocked) {
    skipped("Instant sack check", "blocked-by-back");
    return finish({ ...base, pickedUpBy: playerName(back), backBlocked: true });
  }

  const quarterback = byName(ctx, options.formation?.QB);
  const sackChance = quarterback ? passBlitzInstantSackChance(rusher, quarterback) : null;
  const sackRoll = quarterback ? Math.random() * 100 : null;
  const instantSack = sackRoll !== null && sackChance !== null && sackRoll < sackChance;
  console.log("[Pass Blitz] Instant sack check", { checked: Boolean(quarterback),
    quarterback: quarterback ? playerName(quarterback) : null, rusher: playerName(rusher),
    linebackerTraits: { passRush: trait(rusher, "passRush"), tackling: trait(rusher, "tackling"), defStars: trait(rusher, "defStars") },
    quarterbackTraits: quarterback ? { readDefense: trait(quarterback, "readDefense"), juke: trait(quarterback, "juke"), poise: trait(quarterback, "poise") } : null,
    threshold: sackChance, comparison: "<", roll: sackRoll, instantSack,
    reason: quarterback ? "checked" : "no-quarterback-in-formation" });
  return finish({ ...base, quarterbackPressured: !instantSack, instantSack });
}

function recordPassPhase(
  state: PassPlayState,
  phase: PassPlayState["phases"][number],
  message: string,
) {
  state.phases.push(phase);
  state.log.push(message);
  console.debug(`[Pass Engine] Phase ${state.phases.length}: ${phase}`, {
    message,
    quarterback: state.qb,
    blitz: state.blitz,
    blitzRoll: state.blitzRoll,
    blitzResult: state.blitzResult ? { ...state.blitzResult } : undefined,
    lineConfrontation: state.lineConfrontation.map((matchup) => ({
      ...matchup,
      contests: matchup.contests.map((contest) => ({ ...contest })),
    })),
    timeToThrowLineModifier: state.timeToThrowLineModifier,
    pressure: [...state.pressure],
    pressureHit: state.pressureHit,
    sacker: state.sacker,
    instantPressure: state.instantPressure,
    pocketFormed: state.pocketFormed,
    baseTimeToThrow: state.baseTimeToThrow,
    finalTimeToThrow: state.finalTimeToThrow,
    routes: state.routes.map((route) => ({ ...route })),
    opennessTrajectory: state.opennessTrajectory.map((route) => ({ ...route })),
    readLoop: state.readLoop,
    throwCompletion: state.throwCompletion,
    target: state.target ? { ...state.target } : undefined,
    decision: state.decision,
  });
}

/** Runs the ordered shell for a pass snap through handing a throw off to the future completion engine. */
export function runPassPlayPipeline(
  game: LeagueGame,
  ctx: EngineContext,
  qbName: string,
  options: PlayCallOptions = {},
) {
  const state = createPassPlayState(qbName);

  // 1. Temporary pre-snap coaching decision: <30 blitzes; >=30 does not.
  const defensiveCall = resolveDefensivePlayCall(options);
  state.blitz = defensiveCall.blitz;
  state.blitzRoll = defensiveCall.blitzRoll;
  // Use console.log so the decision is visible at the default console level,
  // including no-blitz calls. Logging never consumes an additional roll.
  console.log("[Pass Engine] Blitz roll", { roll: state.blitzRoll ?? null,
    threshold: 30, blitzCalled: state.blitz, source: options.blitz === undefined ? "random" : "provided" });
  state.blitzResult = resolvePassBlitz(ctx, { ...options, ...defensiveCall });
  if (state.blitzResult) {
    if (state.blitzResult.quarterbackPressured)
      state.pressure.push(state.blitzResult.rusher);
    state.instantPressure = state.blitzResult.quarterbackPressured;
    recordPassPhase(
      state,
      "blitz-check",
      `${state.blitzResult.rusher} blitzed through ${state.blitzResult.gap}.`,
    );
    if (state.blitzResult.instantSack) {
      state.decision = "sack";
      state.sacker = state.blitzResult.rusher;
      recordPassPhase(state, "qb-chase", "The unblocked blitzer reached the empty backfield for an immediate sack.");
      return state;
    }
  } else {
    recordPassPhase(state, "blitz-check", state.blitz ? "No linebacker was available to blitz." : "No blitz was called.");
  }

  // Unblocked blitzes still resolve line contests for the QB-hit weights.
  // Preserve their existing timing: no OL/DL time modifier under instant pressure.
  state.lineConfrontation = resolvePassLineConfrontation(ctx, options);
  state.timeToThrowLineModifier = state.instantPressure ? 0 : state.lineConfrontation.reduce(
    (total, matchup) => total + matchup.timeToThrowModifier, 0);
  recordPassPhase(state, "line-clash",
    `The line completed ${state.lineConfrontation.length * 3} contests; ` +
    `time-to-throw modifier ${state.timeToThrowLineModifier.toFixed(2)}.`);

  // 3-4. With the instant checks complete, a pocket forms.
  state.pocketFormed = true;
  recordPassPhase(state, "pocket-formed", "Pocket formation stub completed.");

  // 5-7. Sample the Settings table only after the line contests are complete.
  const timing = calculateTimeToThrow(
    ctx.settings.timeToThrowRanges ?? [],
    state.timeToThrowLineModifier,
  );
  state.baseTimeToThrow = timing.baseTimeToThrow;
  recordPassPhase(state, "base-time-to-throw",
    `Roll ${timing.percentageRoll.toFixed(2)} selected ${timing.range.min}–${timing.range.max} seconds; ` +
    `base time to throw is ${timing.baseTimeToThrow.toFixed(2)} seconds.`);
  recordPassPhase(state, "pass-rush-vs-pass-block", "Pass rush versus pass block stub completed.");
  state.finalTimeToThrow = timing.timeToThrow;
  recordPassPhase(state, "final-time-to-throw",
    `${timing.baseTimeToThrow.toFixed(2)} + ${state.timeToThrowLineModifier.toFixed(2)} = ` +
    `${state.finalTimeToThrow.toFixed(2)} seconds to throw.`);
  if (state.finalTimeToThrow < 0) state.instantPressure = true;
  if (state.instantPressure || state.pressure.length) {
    state.pressureHit = resolveQBPressureHit(state.lineConfrontation, state.blitzResult);
    console.log("[Pass Engine] QB pressure hit", state.pressureHit);
    state.decision = state.pressureHit.action;
    if (state.pressureHit.hitter) state.pressure = [state.pressureHit.hitter];
    if (state.decision === "sack") state.sacker = state.pressureHit.hitter;
    recordPassPhase(state, "pressure-response", state.pressureHit.hit
      ? `${state.pressureHit.hitter} hits the QB: ${state.decision}.`
      : `QB avoids the hit: ${state.decision}.`);
    if (state.decision !== "throw") return state;
  }
  const throwTime = Math.max(0, state.finalTimeToThrow);

  // 8-9. Existing route/separation helpers temporarily populate the route shells.
  let routeOptions = options;
  const blockingBack = state.blitzResult?.backBlocked ? state.blitzResult.pickedUpBy : undefined;
  if (blockingBack && options.routes?.[blockingBack] && options.routes[blockingBack] !== "No Route") {
    // Cancel the pickup back's route before any route rolls or QB scans. Copy
    // the call so the saved route plan remains available on the next snap.
    const { [blockingBack]: removedRoute, ...remainingRoutes } = options.routes;
    routeOptions = { ...options, routes: remainingRoutes };
    console.log("[Pass Blitz] Route removed", { player: blockingBack, route: removedRoute, reason: "back-picked-up-blitz" });
  }
  const routes = assignRoutes(game, ctx, routeOptions, state.blitzResult?.rusher);
  state.routes = routes;
  recordPassPhase(state, "routes-available", "Receiver route timing, phase windows, trait contests, and phase impacts calculated.");
  const openness = determineSeparation(ctx, routes, throwTime);
  state.opennessTrajectory = openness;
  recordPassPhase(state, "openness-trajectory", "Receiver openness trajectory stub completed.");

  // 10. Begin unpressured reads using the stored route curves and phase impacts.
  if (state.pressure.length === 0 && !state.instantPressure) {
    const quarterback=byName(ctx,qbName);
    const rawPoise=quarterback?.poise??quarterback?.Poise;
    const rawReadDefense=quarterback?.readDefense??quarterback?.ReadDefense??quarterback?.["Read Defense"];
    const readDefense=applyFatigueToTrait(quarterback,"readDefense",rawReadDefense==null||rawReadDefense===""?50:Number(rawReadDefense));
    const poise=applyFatigueToTrait(quarterback,"poise",rawPoise==null||rawPoise===""?50:Number(rawPoise));
    state.readLoop = runUnpressuredReadLoop(
      { ...ctx.settings.routeOpennessSettings!, qbDecisionTable: ctx.settings.qbDecisionTable ?? [] }, routes, state.finalTimeToThrow,
      readDefense, poise, options.reads, Math.random, game,
    );
  }
  recordPassPhase(state, "qb-read-cycle", state.readLoop
    ? `${state.readLoop.currentRead === null ? "Unpressured all-receiver scan" : `Unpressured read ${state.readLoop.currentRead}`} ended at ${state.readLoop.currentTime.toFixed(2)} seconds (${state.readLoop.stopReason}); ${state.readLoop.snapshots.length} perceived-openness snapshots recorded.`
    : "Unpressured read loop skipped for pressure.");

  // Forced throws use the legacy weighted target under a blitz, or current perceived openness otherwise.
  state.target = state.readLoop
    ? openness.find((route) => route.player === state.readLoop!.targetPlayer)
    : state.blitz ? choosePassTarget(ctx, qbName, openness, options)
      : choosePressureTarget(ctx, qbName, openness, throwTime);
  state.decision = state.readLoop
    ? state.readLoop.decision === "pending" ? "throw-away" : state.readLoop.decision
    : state.target ? "throw" : "throw-away";
  recordPassPhase(state, "qb-decision", `QB decision selected ${state.decision}.`);

  // 13. Stop at the boundary where completion/incompletion logic will eventually begin.
  if (state.target) {
    const target = state.target as NonNullable<ReturnType<typeof choosePassTarget>>;
    state.throwCompletion = determineCompletionPct(ctx, qbName, target,
      state.readLoop?.currentTime ?? throwTime, game);
    recordPassPhase(state, "throw-to-receiver", `${target.player}: ${state.throwCompletion.airYards} air yards, ` +
      `actual openness ${state.throwCompletion.actualOpenness.toFixed(2)}, base completion ${state.throwCompletion.baseCompletion}% ` +
      `+ openness adjustment ${state.throwCompletion.opennessAdjustment.toFixed(2)} ` +
      `+ ${state.throwCompletion.throwType} accuracy adjustment ${state.throwCompletion.accuracyAdjustment.toFixed(2)} ` +
      `+ hands adjustment ${state.throwCompletion.handsAdjustment.toFixed(2)} ` +
      `+ jump adjustment ${state.throwCompletion.jumpAdjustment.toFixed(2)} = ${state.throwCompletion.pct.toFixed(2)}%.`);
  }
  return state;
}

export function determineTimeToThrow(
  _game: LeagueGame,
  ctx: EngineContext,
  _options: PlayCallOptions = {},
  lineModifier = 0,
) {
  return calculateTimeToThrow(ctx.settings.timeToThrowRanges ?? [], lineModifier).timeToThrow;
}
export function handleSack(
  game: LeagueGame,
  ctx: EngineContext,
  qbName: string,
  options: PlayCallOptions = {},
  sackerName?: string,
  timeToPressure = 0,
) {
  const onField = defendersOnField(ctx, defenseTeam(game), options.defense ?? []);
  const rushers = onField.filter((p) =>
    ["DL", "LB"].includes(String(p.defPos ?? p.DefPos ?? "").toUpperCase()),
  );
  const creditedSacker = sackerName ?? playerName(weightedChoose(rushers.length ? rushers : onField, (p) => trait(p, "sackChance")), "NA");
  requireDefenderOnField(ctx, defenseTeam(game), options.defense ?? [], creditedSacker);
  const loss = Math.max(
    1,
    Math.floor(Math.random() * 9) +
      1 -
      (Math.random() * 100 < trait(byName(ctx, qbName), "juke") ? 2 : 0),
  );
  const yards = -loss;
  const newBall = advanceBall(game, yards);
  const safety = isSafety(game, newBall);
  const fumble = checkForFumble(ctx, qbName, creditedSacker);
  const next = nextDownDistance(game, yards, newBall);
  let hs = n(game.HomeScore),
    as = n(game.AwayScore);
  if (safety) {
    if (game.Possession === "Home") as += 2;
    else hs += 2;
  }
  const result = safety
    ? "Safety"
    : fumble.fumble
      ? "Fumble"
      : next.turnover
        ? "TO on Downs"
        : "Sack";
  const clock = advanceQuarter(
    game,
    clockRunoff(
      options.clockMode,
      sackPlaySeconds(timeToPressure),
      ["Safety", "Fumble", "TO on Downs"].includes(result),
    ),
  );
  const updated = applyHalftimeRules(game, {
    ...game,
    HomeScore: hs,
    AwayScore: as,
    Qtr: clock.qtr,
    Time: clock.time,
    Down: next.down,
    Distance: next.distance,
    BallOn: next.ballOn,
    Previous: game.BallOn,
    Possession:
      safety ||
      next.turnover ||
      (fumble.fumble && fumble.recoveredBy !== qbName)
        ? switchPoss(game)
        : game.Possession,
  });
  return buildResult(
    game,
    updated,
    "Pass",
    qbName,
    "",
    yards,
    creditedSacker,
    result,
    ctx.historyLength,
    { airyards: 0, recoveredby: fumble.recoveredBy, isSack: true, isComplete: false, yac: 0, defenseresult: "Sack" },
  );
}
export function assignRoutes(
  game: LeagueGame,
  ctx: EngineContext,
  options: PlayCallOptions = {},
  blitzingPlayer?: string,
) {
  const offense = offenseTeam(game),
    routes = options.routes ?? {};
  const names = Object.keys(routes).length
    ? Object.keys(routes)
    : [
        ...byPosition(ctx, offense, "WR"),
        ...byPosition(ctx, offense, "RB"),
        ...byPosition(ctx, offense, "TE"),
      ].map((p) => playerName(p));
  return names
    .filter((name) => Boolean(routes[name]) && routes[name] !== "No Route")
    .map((name, i) => {
      const routeType = routes[name];
      const depth = options.routeDepths?.[name];
      const range = ctx.settings.routeTypeAirYards?.find((range) => range.routeType === depth);
      if (!depth || !range) throw new Error(`Missing or invalid route depth for ${name}.`);
      if (!ctx.settings.routesByDepth?.[depth]?.includes(routeType))
        throw new Error(`Route ${routeType} is not available at depth ${depth}.`);
      const bounds = routeDepthBounds(range, game.Possession === "Home" ? 100 - n(game.BallOn) : n(game.BallOn));
      const airYards = Math.floor(bounds.min + Math.random() * (bounds.max - bounds.min + 1));
      const slot = Object.entries(options.formation ?? {}).find(([, player]) => player === name)?.[0];
      const assignment = options.defense?.find((defender) => defender.align === slot && slot !== undefined);
      const onField = defendersOnField(ctx, defenseTeam(game), options.defense ?? []);
      const coveragePlayers = onField.filter((player) =>
        ["DB", "S"].includes(String(player.defPos ?? player.DefPos ?? "").toUpperCase()));
      const uncovered = Boolean(blitzingPlayer && assignment?.player === blitzingPlayer);
      const defenderName = uncovered ? "" : assignment?.player ?? playerName(coveragePlayers[i]);
      const receiver = byName(ctx, name);
      // Vacated coverage stays vacant; do not substitute another DB. Keep the
      // route's timing/curve, with no opposing coverage traits or DB contests.
      const defender = uncovered ? { speed: 0, acceleration: 0, coverage: 0, size: 0 } : byName(ctx, defenderName);
      if (!ctx.settings.routeOpennessSettings) throw new Error("Missing route openness Settings tables.");
      if (!receiver || !defender) throw new Error(`Missing receiver/defender matchup for ${name}.`);
      if (!uncovered) requireDefenderOnField(ctx, defenseTeam(game), options.defense ?? [], defenderName);
      const opennessInputs = calculateRouteOpennessInputs(ctx.settings.routeOpennessSettings, routeType, depth, receiver, defender);
      const phaseResults = calculateRoutePhaseImpacts(opennessInputs, receiver, defender, uncovered ? () => 0 : Math.random);
      if (uncovered) console.log("[Pass Blitz] Coverage vacated", { receiver: name, blitzer: blitzingPlayer });
      return {
        player: name,
        routeType,
        curveType: opennessInputs.curveType,
        depth,
        airYards,
        TTO: opennessInputs.timeToOpen,
        opennessInputs,
        ...phaseResults,
        defender: defenderName,
        uncovered,
        position: i,
      };
    });
}
export function determineSeparation(
  ctx: EngineContext,
  routes: ReturnType<typeof assignRoutes>,
  timeToThrow: number,
) {
  return routes.map((route) => {
    if (route.uncovered) return { ...route, separation: 3 };
    const rec = byName(ctx, route.player),
      def = byName(ctx, route.defender);
    let separation = 0;
    if (route.airYards > 10)
      separation +=
        trait(rec, "speed") + trait(rec, "acceleration") >
        trait(def, "speed") + trait(def, "acceleration")
          ? 1
          : -1;
    for (let i = 0; i < 3; i++)
      if (Math.random() * 100 < trait(rec, "routeRunning")) separation++;
    for (let i = 0; i < 2; i++)
      if (Math.random() * 100 < trait(def, "coverage")) separation--;
    separation += Math.max(-2, Math.min(0, timeToThrow - route.TTO));
    return { ...route, separation };
  });
}
export function choosePassTarget(
  ctx: EngineContext,
  qbName: string,
  routes: ReturnType<typeof determineSeparation>,
  options: PlayCallOptions = {},
) {
  const qb = byName(ctx, qbName);
  const readOk = Math.random() * 100 < trait(qb, "readDefense");
  return weightedChoose(routes, (r) => {
    const read = options.reads?.[r.player] ?? "";
    const numericRead = Number.parseInt(read, 10);
    const readVal = Number.isFinite(numericRead)
      ? Math.max(1, 6 - numericRead)
      :
      read === "Primary"
        ? 5
        : read === "2nd"
          ? 4
          : read === "3rd"
            ? 3
            : read === "4th"
              ? 2
              : read === "Checkdown"
                ? 1
                : 0;
    return Math.max(
      1,
      10 - r.airYards / 3 + readVal + (readOk ? r.separation * 3 : 0),
    );
  });
}
/** Non-blitz pressure forces a throw to the most perceived-open receiver now. */
export function choosePressureTarget(
  ctx: EngineContext, qbName: string,
  routes: ReturnType<typeof determineSeparation>, time: number,
  random: () => number = Math.random,
) {
  const modifier = calculateReadDefenseModifier(trait(byName(ctx, qbName), "readDefense"));
  const receivers = getCurrentRouteOpenness(ctx.settings.routeOpennessSettings!, routes, time)
    .map((route) => ({ ...route, perceivedOpenness: route.openness + modifier * (random() < 0.5 ? 1 : -1) }));
  const target = receivers.reduce<typeof receivers[number] | undefined>((best, route) =>
    !best || route.perceivedOpenness > best.perceivedOpenness ? route : best, undefined);
  console.log("[Pass Engine] Pressure forced throw", { time, receivers, target: target?.player });
  return target;
}
export function determineCompletionPct(
  ctx: EngineContext,
  qbName: string,
  target: NonNullable<ReturnType<typeof choosePassTarget>>,
  throwTime: number,
  game: LeagueGame,
) {
  if (!ctx.settings.routeOpennessSettings) throw new Error("Missing route openness Settings tables.");
  const qb = byName(ctx, qbName);
  const qbAccuracy = Number(qb?.accuracy ?? qb?.Accuracy ?? 50);
  const receiver = byName(ctx, target.player);
  const receiverHands = Number(receiver?.hands ?? receiver?.Hands ?? 50);
  const receiverJump = Number(receiver?.jump ?? receiver?.Jump ?? 50);
  const yardsToGoal = game.Possession === "Home" ? 100 - n(game.BallOn) : n(game.BallOn);
  return calculateThrowCompletion({ ...ctx.settings.routeOpennessSettings,
    completionTable: ctx.settings.completionTable ?? [],
    opennessCompletionModifiers: ctx.settings.opennessCompletionModifiers ?? [],
    accuracyModifiers: ctx.settings.accuracyModifiers ?? [],
    handsImpactByOpenness: ctx.settings.handsImpactByOpenness ?? [],
    jumpEffects: ctx.settings.jumpEffects ?? [],
    jumpAirYards: ctx.settings.jumpAirYards ?? [],
    jumpRoutes: ctx.settings.jumpRoutes ?? [],
  }, target, throwTime, qbAccuracy, receiverHands, receiverJump, yardsToGoal);
}
export function calcYAC(
  ctx: EngineContext,
  playerNameArg: string,
  separation: number,
) {
  const p = byName(ctx, playerNameArg);
  let yac = Math.max(
    -2,
    Math.floor(Math.random() * (separation >= 2 ? 12 : 5)) -
      (separation < 0 ? 2 : 0),
  );
  if (Math.random() * 100 < trait(p, "acceleration")) yac += 2;
  if (yac < 0 && Math.random() * 100 < trait(p, "strength")) yac = 0;
  if (yac >= 8 && Math.random() * 100 < trait(p, "speed")) yac += 6;
  if (Math.random() * 100 < trait(p, "juke")) yac += 1;
  return yac;
}
export function determinePassOutcome(
  ctx: EngineContext,
  _qbName: string,
  target: NonNullable<ReturnType<typeof choosePassTarget>>,
  completionPct: number,
  throwCompletion?: ReturnType<typeof calculateThrowCompletion>,
) {
  if (!throwCompletion) throw new Error("Missing throw accuracy/openness for interception check.");
  const defender = byName(ctx, target.defender);
  if (!defender && !target.uncovered) throw new Error(`Missing target defender: ${target.defender}.`);
  if (!defender) console.log("[Interception] Checks skipped", { checked: false, roll: null,
    receiver: target.player, reason: "coverage-vacated-by-blitzer" });
  const interceptionCheck = defender ? rollPassInterception(
    Number(defender.readQB ?? defender.ReadQB ?? 50), Number(defender.ballHawk ?? defender.BallHawk ?? 50),
    throwCompletion.actualOpenness, throwCompletion.throwType,
    ctx.settings.dbBeatWRAccuracyMultipliers ?? [], ctx.settings.pickAccuracyMultipliers ?? [],
  ) : undefined;
  console.log("[Pass Engine] DB route jump", { defender: target.defender, receiver: target.player, ...interceptionCheck,
    comparison: "<", routeJumpChecked: interceptionCheck?.beatRoll != null,
    routeJumpSkipReason: !defender ? "no-covering-defender" : interceptionCheck?.beatRoll === null ? "openness-90-plus" : null,
    pickChecked: interceptionCheck?.pickRoll != null,
    pickSkipReason: !defender ? "no-covering-defender" : interceptionCheck?.pickRoll === null ? "receiver-not-beaten" : null });
  if (interceptionCheck?.beatsWRtoBall) console.log("[Interception] Secondary check skipped", {
    checked: false, roll: null, receiver: target.player, defender: target.defender, reason: "route-jump-resolved" });
  if (interceptionCheck?.beatsWRtoBall) return {
    completed: false, intercepted: interceptionCheck.intercepted, deflected: interceptionCheck.deflected,
    defender: target.defender, yards: 0, airYards: target.airYards,
    caughtBy: interceptionCheck.intercepted ? target.defender : undefined, completionRoll: null, interceptionCheck,
  };
  const completionRoll = Math.random() * 100;
  console.log("[Pass Engine] Completion roll", { quarterback: _qbName, receiver: target.player, threshold: completionPct,
    roll: completionRoll, comparison: "<=", completed: completionRoll <= completionPct });
  if (completionRoll <= completionPct) {
    console.log("[Interception] Secondary check skipped", { checked: false, roll: null,
      receiver: target.player, defender: target.defender, reason: "pass-completed" });
    const receiver = byName(ctx, target.player);
    // Only completed catches use the new matrices. Actual openness 90+ keeps
    // the existing YAC method; perceived openness never enters this calculation.
    const yacDetails = throwCompletion && throwCompletion.actualOpenness < 90
      ? rollReceiverYAC(target.airYards, throwCompletion.actualOpenness, throwCompletion.throwType,
        Number(receiver?.speed ?? receiver?.Speed ?? 50), ctx.settings.yacBasis ?? [], ctx.settings.yacThrowMultipliers ?? [])
      : { method: "legacy" as const, yac: calcYAC(ctx, target.player, target.separation) };
    console.debug("[Pass Engine] YAC calculation", { receiver: target.player, airYards: target.airYards,
      actualOpenness: throwCompletion?.actualOpenness, throwType: throwCompletion?.throwType, ...yacDetails });
    return {
      completed: true,
      intercepted: false,
      yards: target.airYards + yacDetails.yac,
      yacDetails,
      airYards: target.airYards,
      caughtBy: target.player,
      completionRoll,
      interceptionCheck,
      deflected: false,
    };
  }
  const incompleteInterceptionCheck = defender ? rollIncompletePassInterception(
    Number(defender.ballHawk ?? defender.BallHawk ?? 50), throwCompletion.throwType,
    ctx.settings.pickAccuracyMultipliers ?? [],
  ) : undefined;
  console.log("[Pass Engine] Incomplete pass interception check", {
    defender: target.defender, receiver: target.player, ...incompleteInterceptionCheck,
    comparison: "<", ballHawkChecked: incompleteInterceptionCheck?.ballHawkRoll != null,
    pickChecked: incompleteInterceptionCheck?.pickRoll != null,
  });
  return {
    completed: false,
    intercepted: incompleteInterceptionCheck?.intercepted ?? false,
    caughtBy: incompleteInterceptionCheck?.intercepted ? target.defender : undefined,
    incompleteInterceptionCheck,
    yards: 0,
    airYards: target.airYards,
    completionRoll,
    interceptionCheck,
    deflected: false,
  };
}
export function passPlay(
  game: LeagueGame,
  ctx: EngineContext,
  options: PlayCallOptions = {},
) {
  const qb =
    byName(ctx, options.formation?.QB) ??
    choose(byPosition(ctx, offenseTeam(game), "QB"));
  const qbName = playerName(qb, `${offenseTeam(game)} QB`);
  const passState = runPassPlayPipeline(game, ctx, qbName, options);
  const lineMatchups = passState.lineConfrontation.map((battle) => ({
    slot: battle.slot, offensePlayer: battle.offensiveLineman, defensePlayer: battle.defensiveLineman, winner: battle.winner,
  }));
  const olWins = lineMatchups.filter((battle) => battle.winner === "OL").length;
  const dlWins = lineMatchups.length - olWins;
  // Persist observed pass facts without consuming any additional random rolls.
  // A called-but-blocked blitz does not automatically count as pressure or a hit.
  const instantSack = passState.blitzResult?.instantSack === true;
  const expiredPocket = passState.readLoop?.expirationDecision !== undefined;
  const availableTime = passState.finalTimeToThrow === null
    ? instantSack ? 0 : null : Math.max(0, passState.finalTimeToThrow);
  const passTracking = {
    blitz: passState.blitz,
    blitzBy: passState.blitzResult?.rusher ?? null,
    qbPressures: Number(instantSack || Boolean(passState.pressureHit) || passState.instantPressure || passState.pressure.length > 0 || expiredPocket),
    qbHits: Number(instantSack || passState.pressureHit?.hit === true),
    qbHitBy: instantSack ? passState.blitzResult!.rusher : passState.pressureHit?.hitter ?? null,
    timeToThrow: availableTime,
    qbReceiverPrioritization: passState.readLoop?.receiverPrioritization,
    qbReadTiming: passState.readLoop ? {
      ...passState.readLoop.timing,
      checks:passState.readLoop.snapshots.map(snapshot=>({time:snapshot.currentTime,interval:snapshot.opennessCheckInterval??null})),
      readChanges:passState.readLoop.decisions.filter(decision=>decision.readDelay!==undefined).map(decision=>({time:decision.currentTime,delay:decision.readDelay})),
    } : undefined,
    // A throwaway also releases the ball; sacks and tuck-and-runs do not.
    timeUntilThrow: ["throw", "throw-away"].includes(passState.decision)
      ? passState.readLoop?.currentTime ?? availableTime : null,
    coveringDefender: passState.target ? String(passState.target.defender ?? "") || null : null,
  };
  const passMetadata = { ...passTracking, lineMatchups, olWins, olLosses: dlWins, dlWins, dlLosses: olWins,
    blitz: passState.blitz, blitzRoll: passState.blitzRoll,
    stopReason: passState.decision === "sack" ? "Sack" : passState.readLoop?.stopReason ?? passState.decision };
  const sackResult = () => {
    console.log("[Interception] Checks skipped", { checked: false, roll: null, gameId: game.GameId, quarterback: qbName, reason: "sack" });
    const result = handleSack(game, ctx, qbName, options, passState.sacker, availableTime ?? 0);
    Object.assign(result.play, passMetadata, {
      animation: passPlayAnimationBuilder(game, ctx, options, passState, availableTime ?? 0,
        { completed: false, intercepted: false, throwaway: false, sack: true, safety: result.play.result === "Safety", tackler: String(result.play.tackler) }),
    });
    return result;
  };
  if (passState.decision === "sack")
    return sackResult();
  if (passState.decision === "scramble") {
    console.log("[Pass Engine] QB tucks and runs", { quarterback: qbName, time: passState.readLoop?.currentTime });
    const result = runPlay(game, ctx, { ...options, runner: qbName, qbScramble: true, qbDecisionTime: passState.readLoop?.currentTime ?? availableTime ?? 0, blitz: passState.blitz, blitzRoll: passState.blitzRoll });
    // Keep the run's own line results and clock length, but retain its pass origin.
    Object.assign(result.play, passTracking, { qbPressures: result.play.isSack ? 1 : passTracking.qbPressures });
    return result;
  }
  const target = passState.target as NonNullable<
    ReturnType<typeof choosePassTarget>
  > | undefined;
  if (!target && passState.decision !== "throw-away") return sackResult();
  const pct = passState.throwCompletion?.pct ?? 0;
  console.debug("[Pass Engine] Completion check", {
    quarterback: qbName,
    target: { ...target },
    completionChance: pct,
    throwCompletion: passState.throwCompletion,
  });
  if (!target) console.log("[Interception] Checks skipped", { checked: false, roll: null, gameId: game.GameId, quarterback: qbName, reason: "throw-away" });
  const outcome = target ? determinePassOutcome(ctx, qbName, target, pct, passState.throwCompletion)
    : { completed: false, intercepted: false, yards: 0, airYards: 0, caughtBy: undefined, deflected: false, defender: undefined };
  if (outcome.completed) {
    const yardsToGoal = game.Possession === "Home" ? 100 - n(game.BallOn) : n(game.BallOn);
    // Throw depth still drives completion inputs; credited air yards and gain
    // stop at the goal line, including any yards after the catch.
    outcome.airYards = Math.min(outcome.airYards, yardsToGoal);
    outcome.yards = Math.min(outcome.yards, yardsToGoal);
  }
  const rawYards = outcome.intercepted ? 0 : outcome.yards;
  // Picks gain no offensive yards, but possession changes at the catch depth.
  const newBall = advanceBall(game, outcome.intercepted ? outcome.airYards : rawYards);
  const td = outcome.completed && isTouchdown(game, newBall);
  const safety = outcome.completed && isSafety(game, newBall);
  const tackler =
    outcome.completed && !td
      ? determineTackler(ctx, defenseTeam(game), rawYards, options.defense ?? [])
      : outcome.intercepted || outcome.deflected
        ? String(outcome.caughtBy ?? target?.defender ?? "Defense")
        : "NA";
  if (tackler !== "NA") requireDefenderOnField(ctx, defenseTeam(game), options.defense ?? [], tackler);
  // Check once after the catch, YAC, goal-line cap and final tackler are resolved.
  // A touchdown/safety ends the play before a receiver can fumble.
  const fumble = outcome.completed && !td && !safety
    ? checkForFumble(ctx, target!.player, tackler)
    : { fumble: false, recoveredBy: "" };
  const fumbleLost = fumble.fumble && fumble.recoveredBy !== target?.player;
  if (outcome.completed && !td && !safety) console.log("[Pass Engine] Post-catch fumble check", {
    receiver: target!.player, tackler, airYards: outcome.airYards,
    yac: outcome.yards - outcome.airYards, yards: rawYards, ...fumble,
  });
  if (!outcome.completed || td || safety) console.log("[Fumble] Check skipped", { checked: false, roll: null,
    gameId: game.GameId, receiver: target?.player, tackler,
    reason: td ? "touchdown" : safety ? "safety" : outcome.intercepted ? "interception" : outcome.deflected ? "deflection" : !target ? "throw-away" : "incomplete" });
  const next = nextDownDistance(game, rawYards, newBall);
  const result = outcome.intercepted
    ? "Interception"
    : !outcome.completed
      ? next.turnover ? "TO on Downs" : "Incomplete"
      : td
        ? "Touchdown"
        : safety
          ? "Safety"
          : fumble.fumble
            ? "Fumble"
            : next.turnover
              ? "TO on Downs"
              : rawYards >= n(game.Distance)
                ? "First Down"
                : "Normal";
  console.debug("[Pass Engine] Pass outcome", {
    quarterback: qbName,
    target: target?.player,
    completionChance: pct,
    ...outcome,
    result,
  });
  let hs = n(game.HomeScore),
    as = n(game.AwayScore);
  if (td) {
    if (game.Possession === "Home") hs += 6;
    else as += 6;
  }
  if (safety) {
    if (game.Possession === "Home") as += 2;
    else hs += 2;
  }
  const possession =
    td || safety || next.turnover || outcome.intercepted || fumbleLost
      ? switchPoss(game)
      : game.Possession;
  const clock = advanceQuarter(
    game,
    clockRunoff(
      options.clockMode,
      passPlaySeconds(
        passTracking.timeUntilThrow ?? availableTime ?? 0,
        outcome.airYards,
        outcome.completed ? outcome.yards - outcome.airYards : 0,
        trait(byName(ctx, target?.player ?? ""), "speed"),
      ),
      [
        "Touchdown",
        "Safety",
        "TO on Downs",
        "Interception",
        "Incomplete",
        "Fumble",
      ].includes(result),
    ),
  );
  const updated = applyHalftimeRules(game, {
    ...game,
    HomeScore: hs,
    AwayScore: as,
    Qtr: clock.qtr,
    Time: clock.time,
    Down: fumbleLost ? 1 : result === "Incomplete" ? Math.min(4, n(game.Down) + 1) : next.down,
    Distance: fumbleLost ? 10 : result === "Incomplete" ? game.Distance : next.distance,
    BallOn: outcome.intercepted ? newBall : result === "Incomplete" ? game.BallOn : next.ballOn,
    Previous: game.BallOn,
    Possession: possession,
    ...(fumbleLost ? { DriveStart: newBall } : {}),
  });
  const playResult = buildResult(
    game,
    updated,
    "Pass",
    qbName,
    target?.player ?? "",
    rawYards,
    tackler,
    result,
    ctx.historyLength,
    {
      ...passMetadata,
      isSack: false,
      isComplete: outcome.completed,
      ...(outcome.deflected ? { defenseresult: "Deflection", isDeflected: true } : {}),
      // Store credited YAC after goal-line caps, rather than the uncapped roll.
      yac: outcome.completed ? outcome.yards - outcome.airYards : 0,
      airyards: outcome.airYards,
      recoveredby: outcome.intercepted
        ? String(outcome.caughtBy ?? "Defense")
        : fumble.recoveredBy,
      // An offensive recovery is a fumble, but not a possession turnover.
      ...(fumble.fumble ? { turnover: fumbleLost || next.turnover ? "Yes" : "" } : {}),
    },
  );
  Object.assign(playResult.play, {
    animation: passPlayAnimationBuilder(game, ctx, options, passState,
      passTracking.timeUntilThrow ?? availableTime ?? 0,
      { completed: outcome.completed, intercepted: outcome.intercepted, caughtBy: outcome.caughtBy,
        throwaway: passState.decision === "throw-away", yac: outcome.completed ? outcome.yards - outcome.airYards : 0,
        yards: rawYards, airYards: outcome.airYards, tackler, touchdown: td, safety: result === "Safety" }),
  });
  return playResult;
}
