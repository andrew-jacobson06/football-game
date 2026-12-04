import type { AnimationPlan } from "../../GameField";
import type { LeagueGame } from "../../types";
import { LANES, clampPassPlayerX } from "../../fieldLanes";
import type { EngineContext, PassPlayState, PlayCallOptions } from "./types";
import { getRouteOpenness, type RouteWithPhaseOpenness } from "./routeOpenness";
import { defenseTeam, offenseTeam, playerName } from "./utils";
import { breakawayDurationMs, defensiveInitialCoordinate, domId, imageOf, INITIAL_COORDINATES_BY_POSITION, jerseyOf } from "./runPlayJSONAnimationBuilder";

type Point = { x: number; yard: number };
type Timing = { phase: string; start: number; end: number };
type Route = Record<string, unknown>;
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, yard: a.yard + (b.yard - a.yard) * t });
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const phasesOf = (route: Route): Timing[] => (route.opennessInputs as { phases?: Timing[] } | undefined)?.phases ?? [];

// A 54px token on the 2200px field occupies about 2.94 painted yards.
const BODY_YARDS = 54 / (2200 * .00836);
/** Center-to-center offsets and explicit paint order for the actual openness. */
export function passCoverageAppearance(openness: number) {
  const bands = [10, 20, 35, 49, 59, 69, 79, 89, Infinity];
  const index = bands.findIndex(max => openness <= max);
  const lengths = [-.15, 0, 0, .15, .4, .65, .85, 1, 1.5];
  const dbOnTop = index < 2;
  return { gapYards: lengths[index] * BODY_YARDS, receiverZIndex: dbOnTop ? 200 : 201,
    defenderZIndex: dbOnTop ? 201 : 200 };
}

/** Spatial landmarks are traversed using the simulation's four phase windows.
 * No timing, target, coverage, or outcome rolls are made by this renderer. */
export function passRoutePosition(route: Route, start: Point, los: number, direction: number, elapsed: number): Point {
  start = { ...start, x: clampPassPlayerX(start.x) };
  const depth = Number(route.airYards) || 0;
  const outside = start.x < 50 ? -1 : 1;
  const point = (lateral: number, yards: number): Point => ({ x: clampPassPlayerX(start.x + lateral), yard: clamp(los + direction * yards, -5, 105) });
  const routeName = String(route.routeType).toLowerCase().replace(/[\s-]/g, "");
  let release = point(0, Math.min(1, Math.abs(depth) * .1));
  let stem = point(0, depth * .65), turn = point(0, depth * .9), end = point(0, depth);
  switch (routeName) {
    case "out": stem = point(0, depth); turn = point(outside * 8, depth); end = point(outside * 15, depth); break;
    case "in": case "dig": stem = point(0, depth); turn = point(-outside * 8, depth); end = point(-outside * 17, depth); break;
    case "slant": stem = point(0, depth * .4); turn = point(-outside * 7, depth * .7); end = point(-outside * 14, depth); break;
    case "drag": case "cross": stem = point(0, depth * .8); turn = point(-outside * 10, depth); end = point(-outside * 22, depth); break;
    case "post": case "corner": {
      const side = routeName === "post" ? -outside : outside;
      stem = point(0, depth * .5); turn = point(side * 7, depth * .75); end = point(side * 15, depth); break;
    }
    case "curl": case "hitch": case "comeback":
      stem = point(0, depth * 1.1); turn = point((routeName === "comeback" ? outside : -outside) * 3, depth * 1.05);
      end = point((routeName === "comeback" ? outside : -outside) * 5, depth); break;
    case "flat": release = point(outside * 3, depth * .2); stem = point(outside * 8, depth * .5); turn = point(outside * 14, depth); end = point(outside * 20, depth); break;
    case "swing": release = point(outside * 4, -3); stem = point(outside * 10, -2); turn = point(outside * 17, depth * .5); end = point(outside * 23, depth); break;
    case "wheel": release = point(outside * 4, -2); stem = point(outside * 12, depth * .15); turn = point(outside * 17, depth * .4); end = point(outside * 17, depth); break;
    case "screen": case "wrscreen": release = point(-outside, depth); stem = point(-outside * 2, depth); turn = point(-outside * 3, depth); end = turn; break;
    case "fade": stem = point(outside * 2, depth * .65); turn = point(outside * 4, depth * .9); end = point(outside * 5, depth); break;
    case "seam": stem = point(-outside * 2, depth * .65); turn = point(-outside * 3, depth * .9); end = point(-outside * 4, depth); break;
    case "sluggo": stem = point(-outside * 8, depth * .35); turn = point(-outside * 9, depth * .5); end = point(-outside * 9, depth); break;
    case "postcorner": stem = point(0, depth * .4); turn = point(-outside * 8, depth * .65); end = point(outside * 8, depth); break;
  }
  const phases = phasesOf(route);
  if (!phases.length) return start;
  // Go/Fade/Seam spend most of their time sustaining the vertical route. Do
  // not put 90% of their yards into the first 25% of their allotted time.
  if (["go", "fade", "seam", "streak", "fly"].includes(routeName)) {
    const totalTime = phases.at(-1)!.end;
    return mix(start, end, totalTime > 0 ? clamp(elapsed / totalTime, 0, 1) : 1);
  }
  const landmarks = [start, release, stem, turn, end];
  // Fold zero-duration phase landmarks into their neighbor so a route with
  // no stem (e.g. Flat) never teleports at the skipped phase boundary.
  for (let i = phases.length - 1; i > 0; i--)
    if (phases[i].end === phases[i].start) landmarks[i] = landmarks[i + 1];
  for (let i = 0; i < phases.length && phases[i].end === 0; i++) landmarks[i + 1] = start;
  for (let i = 0; i < phases.length; i++) {
    const phase = phases[i];
    if (elapsed < phase.end && phase.end > phase.start)
      return mix(landmarks[Math.min(i, 3)], landmarks[Math.min(i + 1, 4)], clamp((elapsed - phase.start) / (phase.end - phase.start), 0, 1));
  }
  return end;
}

/** Integrate a short deceleration using the receiver's velocity at release.
 * This adds a small coast, never the unrun remainder of the route. */
export function passRouteStopPosition(route: Route, start: Point, los: number, direction: number, release: number): Point {
  const now = passRoutePosition(route, start, los, direction, release);
  if (release >= (phasesOf(route).at(-1)?.end ?? 0)) return now;
  const before = passRoutePosition(route, start, los, direction, Math.max(0, release - .1));
  const scale = release > 0 ? .15 / Math.min(.1, release) : 0;
  return { x: clampPassPlayerX(now.x + clamp((now.x - before.x) * scale, -2, 2)),
    yard: clamp(now.yard + clamp((now.yard - before.yard) * scale, -1.5, 1.5), -5, 105) };
}

type Player = AnimationPlan["players"][number];
type Phase = AnimationPlan["phases"][number];
type Move = NonNullable<Phase["players"]>[number];
export type PassAnimationOutcome = {
  completed: boolean; intercepted: boolean; caughtBy?: string; throwaway: boolean; sack?: boolean;
  yac?: number; yards?: number; airYards?: number; tackler?: string; touchdown?: boolean; safety?: boolean;
};
export function passPlayAnimationBuilder(game: LeagueGame, ctx: EngineContext, options: PlayCallOptions, state: PassPlayState,
  releaseSeconds: number, outcome: PassAnimationOutcome): AnimationPlan {
  const los = Number(game.BallOn), direction = game.Possession === "Away" ? -1 : 1;
  const roster = new Map(ctx.players.map(player => [playerName(player), player]));
  const players: Player[] = [];
  const addPlayer = (name: string, slot: string, unit: "offense" | "defense", lane: string, offset: number, alignmentSlot?: Player["alignmentSlot"]) => {
    const player: Player = { id: domId(unit === "offense" ? "off" : "def", slot, name), name,
      team: unit === "offense" ? offenseTeam(game) : defenseTeam(game), unit, position: slot, alignmentSlot,
      lane, x: clampPassPlayerX(LANES[lane] ?? 50), yard: los + direction * offset,
      headUrl: imageOf(roster.get(name)), jerseyUrl: jerseyOf(roster.get(name)) };
    players.push(player);
    return player;
  };
  for (const [slot, name] of Object.entries(options.formation ?? {})) {
    if (!name) continue;
    const setup = INITIAL_COORDINATES_BY_POSITION[slot] ?? { lane: "C", yardOffsetFromLos: -1 };
    addPlayer(name, slot, "offense", setup.lane, setup.yardOffsetFromLos);
  }
  const qb = players.find(player => player.name === state.qb && player.unit === "offense") ?? addPlayer(state.qb, "QB", "offense", "C", -3.5);
  for (const assignment of options.defense ?? []) {
    const setup = defensiveInitialCoordinate(assignment.position ?? "");
    const lane = (assignment.align && INITIAL_COORDINATES_BY_POSITION[assignment.align]?.lane) || setup?.lane || "C";
    addPlayer(assignment.player, assignment.position, "defense", lane, setup?.yardOffsetFromLos ?? 0, assignment.align);
  }
  const offensePlayer = (name?: string) => players.find(player => player.unit === "offense" && player.name === name);
  const defensePlayer = (name?: string) => players.find(player => player.unit === "defense" && player.name === name);
  const pointOf = (player: Player): Point => ({ x: player.x ?? 50, yard: player.yard ?? los });
  const center = players.find(player => player.position === "C" && player.unit === "offense");
  const decisionTime = Math.max(0, Number.isFinite(releaseSeconds) ? releaseSeconds : 0);
  const selectedRoute = state.routes.find(route => route.player === state.target?.player);
  const targetReady = selectedRoute ? phasesOf(selectedRoute).at(-1)?.end ?? 0 : 0;
  // Credited throw depth is unchanged: let an early target develop at normal
  // pace rather than compressing its whole route into the QB's decision time.
  const release = outcome.sack || outcome.throwaway ? decisionTime : Math.max(decisionTime, targetReady);
  const blitz = state.blitzResult;
  const blitzer = defensePlayer(blitz?.rusher);
  const pickup = offensePlayer(blitz?.pickedUpBy);
  const pressured = Boolean(blitz?.instantSack || state.instantPressure || state.pressure.length || state.pressureHit || state.readLoop?.expirationDecision);
  const hitterName = blitz?.instantSack ? blitz.rusher : state.pressureHit?.hit ? state.pressureHit.hitter : undefined;
  const hitter = defensePlayer(hitterName);
  const rollout = pressured && release > decisionTime + .001 && !outcome.sack;
  const rollStart = Math.max(.25, decisionTime);
  const rollSide = ((hitter ?? blitzer)?.x ?? 50) <= 50 ? 1 : -1;
  const runners = state.routes.flatMap(route => {
    const player = offensePlayer(String(route.player));
    if (!player || player === qb || (blitz?.backBlocked && player === pickup)) return [];
    const defender = route.uncovered || route.defender === blitz?.rusher ? undefined : defensePlayer(String(route.defender));
    const animatedRoute = outcome.completed && route.player === state.target?.player && Number.isFinite(outcome.airYards)
      ? { ...route, airYards: outcome.airYards } : route;
    return [{ route: animatedRoute, player, defender, start: pointOf(player) }];
  });
  const blockers = players.filter(player => player.unit === "offense" && /^(LT|LG|C|RG|RT)$/.test(player.position ?? "") && !runners.some(runner => runner.player === player));
  const pocketQbAt = (time: number): Point => {
    const snap = { x: qb.x ?? 50, yard: los - direction * 3.15 };
    return time <= .25 ? mix(pointOf(qb), snap, clamp(time / .25, 0, 1))
      : mix(snap, { x: qb.x ?? 50, yard: los - direction * 5.5 }, clamp((time - .25) / .6, 0, 1));
  };
  const qbAt = (time: number): Point => rollout && time > rollStart
    ? mix(pocketQbAt(rollStart), { x: clamp((qb.x ?? 50) + rollSide * 14, 15, 85), yard: los - direction * 4.8 },
      clamp((time - rollStart) / 1.1, 0, 1)) : pocketQbAt(time);
  const blockerAt = (player: Player, time: number): Point => {
    const start = pointOf(player), width = Math.abs(start.x - (qb.x ?? 50));
    const depth = player.position === "C" ? 1.5 : width > 10 ? 3.3 : 2.4;
    const pocket = { x: start.x + (start.x - 50) * .1, yard: los - direction * depth };
    const formed = mix(start, pocket, clamp(time / .7, 0, 1));
    return { x: formed.x, yard: formed.yard + direction * Math.sin(time * 10) * .16 * Math.min(1, time / .7) };
  };
  const lineBattles = state.lineConfrontation.flatMap(battle => {
    const ol = offensePlayer(battle.offensiveLineman), dl = defensePlayer(battle.defensiveLineman);
    return ol && dl && blockers.includes(ol) && dl !== blitzer ? [{ ol, dl, wins: battle.defensiveWins }] : [];
  });
  if (!state.lineConfrontation.length) {
    // Instant blitz sacks skip the engine's line contests. Still show the
    // remaining front engaging; do not fabricate a winner or a simulation roll.
    for (const assignment of options.defense ?? []) {
      const ol = offensePlayer(assignment.align ? options.formation?.[assignment.align] : undefined);
      const dl = defensePlayer(assignment.player);
      if (ol && dl && blockers.includes(ol) && dl !== blitzer) lineBattles.push({ ol, dl, wins: 0 });
    }
  }
  const gapX = blitz ? ({ "outside-left": LANES.LT - 5, "LT-LG": (LANES.LT + LANES.LG) / 2,
    "LG-C": (LANES.LG + LANES.C) / 2, "C-RG": (LANES.C + LANES.RG) / 2,
    "RG-RT": (LANES.RG + LANES.RT) / 2, "outside-right": LANES.RT + 5 }[blitz.gap]) : LANES.C;
  const backAt = (time: number): Point => pickup ? mix(pointOf(pickup), { x: gapX, yard: los - direction * 3.8 }, clamp(time / .65, 0, 1)) : qbAt(time);
  const blitzAt = (time: number): Point => {
    if (!blitzer) return qbAt(time);
    const entry = { x: gapX, yard: los + direction * .2 };
    const contact = pickup ? blitz?.backBlocked ? backAt(time) : blockerAt(pickup, time) : qbAt(time);
    const finish = { x: contact.x + (pickup ? .6 : 0), yard: contact.yard + direction * (pickup ? .35 : .9) };
    if (rollout && blitzer === hitter && time > rollStart)
      return mix(finish, { x: qbAt(Math.max(rollStart, time - .2)).x, yard: qbAt(Math.max(rollStart, time - .2)).yard + direction * .7 }, clamp((time - rollStart) / .6, 0, 1));
    return time <= .4 ? mix(pointOf(blitzer), entry, clamp(time / .4, 0, 1)) : mix(entry, finish, clamp((time - .4) / .5, 0, 1));
  };
  const opennessAt = (runner: typeof runners[number], time: number): number | undefined => {
    // Use actual openness, never the QB's perceived score. Preserve recorded
    // reads; pressure plays without reads can query the same deterministic curve.
    const sampledTime = Math.min(time, decisionTime);
    const snapshot = state.readLoop?.snapshots.filter(read => read.currentTime <= sampledTime + 1e-7).at(-1);
    const observed = snapshot?.receivers.find(receiver => receiver.player === runner.route.player)?.openness;
    if (Number.isFinite(observed)) return observed;
    const route = runner.route as Route & RouteWithPhaseOpenness & { TTO: number; curveType: string };
    if (ctx.settings?.routeOpennessSettings && route.phaseOpenness && route.TTO > 0 && route.curveType)
      return getRouteOpenness(ctx.settings.routeOpennessSettings, route, Math.floor((sampledTime + 1e-7) * 4) / 4).openness;
    return undefined; // Older saved plans without openness inputs retain their trail.
  };
  const appearanceAt = (runner: typeof runners[number], time: number) => {
    const openness = opennessAt(runner, time);
    return openness === undefined ? undefined : passCoverageAppearance(openness);
  };
  const guardAt = (runner: typeof runners[number], time: number, receiver: Point): Point => {
    const start = pointOf(runner.defender!);
    const appearance = appearanceAt(runner, time);
    const desired = appearance
      ? { x: receiver.x, yard: receiver.yard - direction * appearance.gapYards }
      : (() => {
        const trail = passRoutePosition(runner.route, runner.start, los, direction, Math.max(0, time - .18));
        return { x: clamp(trail.x + (trail.x < 50 ? 1.5 : -1.5), 3, 97), yard: trail.yard - direction * .7 };
      })();
    const guardingLB = /^LB/i.test(runner.defender!.position ?? "");
    if (guardingLB) {
      // Covering LBs shuffle at their original depth and receive the route.
      // Blitzers are excluded from runners, so their rush is unaffected.
      const reached = direction * (receiver.yard - start.yard) >= 0;
      return { x: mix(start, desired, Math.min(1, time / .35)).x,
        yard: reached ? start.yard + direction * Math.max(0, direction * (desired.yard - start.yard)) : start.yard };
    }
    return mix(start, desired, Math.min(1, time / .35));
  };
  const trailAt = (runner: typeof runners[number], time: number): Point =>
    guardAt(runner, time, passRoutePosition(runner.route, runner.start, los, direction, time));
  const phases: Phase[] = [];
  const current = new Map(players.map(player => [player.id, pointOf(player)]));
  const push = (phase: Phase) => {
    // Clamp every player endpoint, including coast, coverage, YAC and tackle
    // paths. Linear/ease-out interpolation between these points stays inbounds.
    const bound = <T extends Point | Partial<Point>>(step: T): T =>
      step.x === undefined ? step : { ...step, x: clampPassPlayerX(step.x) };
    const unique = new Map((phase.players ?? []).map(move => {
      const bounded = { ...bound(move), path: move.path?.map(bound) };
      return [move.playerId, bounded];
    }));
    phase.players = [...unique.values()];
    for (const move of phase.players) {
      const end = move.path?.at(-1) ?? move, before = current.get(move.playerId) ?? { x: 50, yard: los };
      current.set(move.playerId, { x: end.x ?? before.x, yard: end.yard ?? before.yard });
    }
    phases.push(phase);
  };
  const pocketMoves = (time: number): Move[] => {
    const underPressure = rollout && time > rollStart;
    const escape = clamp((time - rollStart) / .6, 0, 1);
    const moves: Move[] = [
      { playerId: qb.id, ...qbAt(time), action: "idle", className: underPressure ? "qb-rollout" : "pass-pocket-qb" },
      ...blockers.map(player => {
        const losing = underPressure && lineBattles.some(battle => battle.ol === player && battle.wins >= 2);
        const block = blockerAt(player, time);
        return { playerId: player.id, x: block.x + (losing ? (block.x < 50 ? -2 : 2) * escape : 0), yard: block.yard,
          action: losing ? "dl-loss" : "idle", className: losing ? "ol-lost" : "line-battle" };
      }),
      ...lineBattles.map(({ ol, dl, wins }) => {
        const contact = blockerAt(ol, time);
        const engaged = mix(pointOf(dl), { x: contact.x, yard: contact.yard + direction * .45 }, clamp(time / .7, 0, 1));
        const winning = underPressure && wins >= 2;
        const chasing = underPressure && (wins >= 2 || dl === hitter);
        const chase = qbAt(Math.max(rollStart, time - .25));
        return { playerId: dl.id, ...(chasing ? mix(engaged, { x: chase.x - rollSide * 1.2, yard: chase.yard + direction * .8 }, escape) : engaged),
          action: winning && time - rollStart < .6 ? "dl-win" : "idle", className: winning ? "dl-win qb-pressure" : chasing ? "qb-pressure" : "line-battle" };
      }),
      ...(blitzer ? [{ playerId: blitzer.id, ...blitzAt(time), action: "idle", className: "pass-blitzer" }] : []),
      ...(pickup && blitz?.backBlocked ? [{ playerId: pickup.id, ...backAt(time), action: "idle", className: "blitz-pickup" }] : []),
    ];
    return moves;
  };
  const boundaries = new Set([0, release]);
  for (let time = .25; time < release; time += .25) boundaries.add(time);
  for (const read of state.readLoop?.snapshots ?? []) if (read.currentTime > 0 && read.currentTime < release) boundaries.add(read.currentTime);
  for (const time of [.18, .25, .35, .4, .65, .7, .85, .9, decisionTime, rollStart, rollStart + .6]) if (time < release) boundaries.add(time);
  for (let time = .2; time < release; time += .2) boundaries.add(time);
  for (const runner of runners) for (const phase of phasesOf(runner.route)) {
    for (const time of [phase.start, phase.end, phase.start + .18, phase.end + .18]) if (time > 0 && time < release) boundaries.add(time);
  }
  const times = [...boundaries].sort((a, b) => a - b).filter((time, i, list) => i === 0 || time - list[i - 1] > 1e-7);
  // Persist the same observed/deterministic values used by the choreography.
  // Never reroll receiver matchups or QB perceptions for animation/replay.
  const receiverOpenness: NonNullable<NonNullable<AnimationPlan["meta"]>["receiverOpenness"]> = {
    version: 1, decisionTime, animationReleaseTime: release,
    routes: runners.map(runner => ({ player: runner.player.name, defender: runner.defender?.name ?? null, routeType: String(runner.route.routeType ?? "") })),
    samples: times.map(time => {
      const sampledTime = Math.min(time, decisionTime);
      const read = state.readLoop?.snapshots.filter(snapshot => snapshot.currentTime <= sampledTime + 1e-7).at(-1);
      return { time, sampledTime, receivers: runners.map(runner => {
        const observed = read?.receivers.find(receiver => receiver.player === runner.player.name);
        const actualOpenness = opennessAt(runner, time) ?? null;
        return { player: runner.player.name, actualOpenness,
          perceivedOpenness: Number.isFinite(observed?.perceivedOpenness) ? observed!.perceivedOpenness : null,
          source: Number.isFinite(observed?.openness) ? "read" : actualOpenness !== null ? "curve" : "unavailable" };
      }) };
    }),
  };
  for (let i = 1; i < times.length; i++) {
    const from = times[i - 1], to = times[i], durationMs = (to - from) * 1000;
    const moves = pocketMoves(to);
    for (const runner of runners) {
      moves.push({ playerId: runner.player.id, ...passRoutePosition(runner.route, runner.start, los, direction, to), action: "idle", className: "route-running", zIndex: runner.defender ? appearanceAt(runner, to)?.receiverZIndex : undefined });
      if (runner.defender) moves.push({ playerId: runner.defender.id, ...trailAt(runner, to), action: "idle", className: "route-coverage", zIndex: appearanceAt(runner, to)?.defenderZIndex });
    }
    push({ id: from === 0 ? "snap" : `routes-${Math.round(to * 1000)}`, durationMs,
      caption: from === 0 ? `${state.qb} receives the snap` : rollout && to > rollStart ? `${qb.name} rolls out to buy time for ${String(state.target?.player)}` : blitz && to >= .9 ? `${blitz.rusher} blitzes — ${pickup ? `${pickup.name} picks him up` : "closing on the QB"}` : "Pocket forms; receivers run their routes",
      labels: blitzer ? [{ id: "pass-blitz", text: to < .9 ? "BLITZ" : pickup ? `${blitz!.backBlocked ? "RB" : "OL"} pickup: ${pickup.name}` : "Blitzer reaches QB",
        ...blitzAt(to), yard: blitzAt(to).yard + direction * 2, visible: true, className: "pass-event-label" }] : [],
      football: from === 0 ? { mode: "free", ...qbAt(Math.min(.25, release)), durationMs: Math.min(.25, release) * 1000 }
        : from >= .25 ? { mode: "carrier", carrierId: qb.id } : undefined, players: moves });
  }
  if (!phases.length) push({ id: "snap", durationMs: 250, caption: `${state.qb} receives the snap`,
    football: { mode: "free", ...qbAt(.25), durationMs: 250 }, players: pocketMoves(.25) });
  const qbPoint = outcome.safety && outcome.sack
    ? { ...current.get(qb.id)!, yard: direction === 1 ? -1.5 : 101.5 } : current.get(qb.id)!;
  if (pressured) {
    const winners = lineBattles.filter(battle => battle.wins >= 2);
    if (!rollout) push({ id: "pressure-breakthrough", durationMs: 350, caption: "Pressure reaches the pocket",
      football: { mode: "carrier", carrierId: qb.id }, players: [
        ...winners.flatMap(({ ol, dl }) => {
          const block = current.get(ol.id)!;
          return [{ playerId: ol.id, x: block.x + (block.x < 50 ? -2 : 2), yard: block.yard, action: "dl-loss", className: "ol-lost" },
            { playerId: dl.id, x: block.x + (block.x < 50 ? 1 : -1), yard: block.yard - direction * 1.4, action: "dl-win", className: "dl-win" }];
        }),
        ...(blitzer && (!pickup || blitzer === hitter) ? [{ playerId: blitzer.id, x: gapX, yard: qbPoint.yard + direction * 1.5, action: "dl-win", className: "dl-win pass-blitzer" }] : []),
      ] });
    const pursuers = [...new Set([...winners.map(battle => battle.dl), ...(blitzer && (!pickup || blitzer === hitter) ? [blitzer] : []), ...(hitter ? [hitter] : [])])];
    push({ id: "qb-pursuit", durationMs: 420, caption: `${pursuers.map(player => player.name).join(", ") || "The rush"} pursues ${qb.name}`,
      labels: blitzer ? [{ id: "pass-blitz", text: "QB pressure", x: qbPoint.x, yard: qbPoint.yard + direction * 2, visible: true, className: "pass-event-label" }] : [],
      football: { mode: "carrier", carrierId: qb.id }, players: pursuers.map((player, index) => ({ playerId: player.id,
        x: clamp(qbPoint.x + (player === hitter ? .5 : index % 2 ? -4.5 : 4.5), 3, 97), yard: qbPoint.yard + direction * (player === hitter ? .1 : 2.2), action: "idle", className: "qb-pressure" })) });
  }
  if (outcome.sack) {
    if (hitter) push({ id: "qb-hit", durationMs: 400, caption: `${hitter.name} hits ${qb.name}`,
      labels: [{ id: "pass-blitz", visible: false }, { id: "qb-contact", text: "QB HIT", x: qbPoint.x, yard: qbPoint.yard + direction * 2, visible: true, className: "pass-event-label" }], football: { mode: "carrier", carrierId: qb.id },
      players: [{ playerId: qb.id, action: "qb-hit", className: "qb-hit" }, { playerId: hitter.id, ...qbPoint, action: "tackle" }] });
    push({ id: "sack", durationMs: 650, caption: `${state.sacker ?? hitter?.name ?? outcome.tackler ?? "Defense"} sacks ${qb.name} — ${qb.name} is sacked`,
      labels: [{ id: "pass-blitz", visible: false }, { id: "qb-contact", text: "SACK", x: qbPoint.x, yard: qbPoint.yard + direction * 2, visible: true, className: "pass-event-label" }],
      football: { mode: "carrier", carrierId: qb.id }, players: [{ playerId: qb.id, ...qbPoint, action: "tackled", className: "qb-sacked" }] });
  } else {
    push({ id: "throw-release", durationMs: 100, caption: `${state.qb} releases the pass`, football: { mode: "carrier", carrierId: qb.id } });
    const stops = new Map(runners.map(runner => [runner.player.id, passRouteStopPosition(runner.route, runner.start, los, direction, release)]));
    const targetRunner = runners.find(runner => runner.route.player === state.target?.player);
    const target = targetRunner ? stops.get(targetRunner.player.id)! : { x: qbPoint.x, yard: los };
    const interceptor = outcome.intercepted ? defensePlayer(outcome.caughtBy) : undefined;
    const destination = outcome.throwaway ? { x: qbPoint.x < 50 ? 0 : 100, yard: los + direction * 5 } : interceptor ? { x: target.x, yard: clamp(los + direction * Number(outcome.airYards ?? state.target?.airYards ?? 0), 0, 100) } : target;
    const flightMs = 600;
    const slide: Move[] = runners.flatMap(runner => {
      const stop = stops.get(runner.player.id)!;
      const moves: Move[] = [{ playerId: runner.player.id, path: [
        { ...stop, durationMs: 300, easing: "ease-out", action: "idle", className: "route-stopping", zIndex: runner.defender ? appearanceAt(runner, release)?.receiverZIndex : undefined },
        { ...stop, durationMs: flightMs - 300, action: "idle", className: "route-stopped", zIndex: runner.defender ? appearanceAt(runner, release)?.receiverZIndex : undefined },
      ] }];
      if (runner.defender && runner.defender !== interceptor) {
        const guardStop = { ...guardAt(runner, release, stop), zIndex: appearanceAt(runner, release)?.defenderZIndex };
        moves.push({ playerId: runner.defender.id, path: [{ ...guardStop, durationMs: 300, easing: "ease-out", action: "idle" }, { ...guardStop, durationMs: flightMs - 300, action: "idle" }] });
      }
      return moves;
    });
    if (interceptor) slide.push({ playerId: interceptor.id, ...destination, action: "idle", className: "route-running" });
    if (hitter) slide.push({ playerId: qb.id, action: "qb-hit", className: "qb-hit" }, { playerId: hitter.id, ...qbPoint, action: "tackle" });
    push({ id: hitter ? "hit-and-throw" : "pass-flight", durationMs: flightMs,
      caption: `${hitter ? `${hitter.name} hits ${qb.name} as he throws. ` : ""}${outcome.throwaway ? "Throwaway out of bounds" : `Pass to ${String(state.target?.player ?? "receiver")}`}`,
      labels: [{ id: "pass-blitz", visible: false }, ...(hitter ? [{ id: "qb-contact", text: "QB HIT", x: qbPoint.x, yard: qbPoint.yard + direction * 2, visible: true, className: "pass-event-label" }] : [])],
      football: { mode: "free", ...destination, durationMs: flightMs, arcHeight: 32 }, players: slide });
    const catcher = interceptor ?? (outcome.completed ? targetRunner?.player : undefined);
    if (catcher) {
      push({ id: "catch", labels: [{ id: "qb-contact", visible: false }], durationMs: 450, caption: interceptor ? `Intercepted by ${catcher.name}` : `${catcher.name} makes the catch`,
        football: { mode: "carrier", carrierId: catcher.id }, players: [{ playerId: catcher.id, action: "catch", className: "pass-catch-highlight ball-carrier" }] });
      if (outcome.completed && !interceptor) {
        const yac = Number(outcome.yac) || 0;
        const catchPoint = current.get(catcher.id)!;
        const end = { x: clamp(catchPoint.x + (catchPoint.x < 50 ? 1 : -1), 3, 97), yard: outcome.touchdown ? (direction === 1 ? 102 : -2) : outcome.safety ? (direction === 1 ? -1.5 : 101.5) : clamp(catchPoint.yard + direction * yac, -5, 105) };
        const tackler = defensePlayer(outcome.tackler);
        if (!outcome.touchdown && outcome.tackler && !/^(na|none|defense)$/i.test(outcome.tackler) && !tackler) {
          throw new Error(`Cannot animate off-field tackler: ${outcome.tackler}.`);
        }
        const speed = Number(roster.get(catcher.name)?.speed ?? roster.get(catcher.name)?.Speed ?? 50);
        if (yac !== 0) push({ id: "yac-run", durationMs: Math.max(350, breakawayDurationMs(yac, speed)), caption: `${catcher.name} gains ${yac} yards after the catch`,
          football: { mode: "carrier", carrierId: catcher.id }, players: [
            { playerId: catcher.id, ...end, action: "idle", className: "ball-carrier active-runner" },
            ...(targetRunner?.defender && targetRunner.defender !== tackler ? [{ playerId: targetRunner.defender.id, x: end.x + 1.5, yard: end.yard - direction * 1, action: "idle", className: "yac-pursuit" }] : []),
            ...(tackler ? [{ playerId: tackler.id, x: end.x + (end.x < 50 ? 1 : -1), yard: end.yard + direction * .3, action: "idle", className: "yac-pursuit" }] : []),
          ] });
        if (outcome.touchdown) push({ id: "touchdown-finish", durationMs: 650, caption: `TOUCHDOWN ${catcher.name}!`, football: { mode: "carrier", carrierId: catcher.id },
          players: [{ playerId: catcher.id, ...end, action: "celebration", className: "ball-carrier" }], fieldEffects: { touchdownFlash: true } });
        else if (tackler) push({ id: "yac-tackle", durationMs: 650, caption: `${tackler.name} tackles ${catcher.name}`,
          football: { mode: "carrier", carrierId: catcher.id }, players: [
            { playerId: catcher.id, action: "tackled", className: "ball-carrier" },
            { playerId: tackler.id, x: current.get(catcher.id)!.x + .4, yard: current.get(catcher.id)!.yard + direction * .1, action: "tackle", className: "yac-tackler" },
          ] });
      }
    } else {
      push({ id: "incomplete-bounce", durationMs: 240, caption: outcome.throwaway ? "Throwaway — incomplete" : "Incomplete pass",
        football: { mode: "free", x: clamp(destination.x + 1.5, 0, 100), yard: destination.yard + direction * .7, durationMs: 240, arcHeight: 12 } });
      push({ id: "incomplete-settle", durationMs: 300, football: { mode: "free", x: clamp(destination.x + 2.5, 0, 100), yard: destination.yard + direction, durationMs: 300, arcHeight: 5 } });
    }
  }
  if (outcome.safety) push({ id: "safety-celebration", durationMs: 1100, caption: `${defenseTeam(game)} celebrates the SAFETY!`,
    players: players.filter(player => player.unit === "defense").map(player => ({ playerId: player.id, action: "celebration" })) });
  return { meta: { playType: "Pass", receiverOpenness, retainBallAfterPlay: outcome.safety, homeTeam: String(game.Home), awayTeam: String(game.Away), startYard: los, direction: direction > 0 ? "up" : "down" },
    initialFootballCarrierId: center?.id ?? qb.id, players,
    lines: [{ id: "los", label: "LOS", yard: los, type: "los" }, { id: "firstDown", label: "1st", yard: clamp(los + direction * Number(game.Distance), 0, 100), type: "firstDown" }], phases };
}
