import type { AnimationPlan } from "../../GameField";
import type { LeagueGame } from "../../types";
import { LANES } from "../../fieldLanes";
import type { EngineContext, PassPlayState, PlayCallOptions } from "./types";
import { defenseTeam, offenseTeam, playerName } from "./utils";
import { defensiveInitialCoordinate, domId, imageOf, INITIAL_COORDINATES_BY_POSITION, jerseyOf } from "./runPlayJSONAnimationBuilder";

type Point = { x: number; yard: number };
type Timing = { phase: string; start: number; end: number };
type Route = Record<string, unknown>;
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, yard: a.yard + (b.yard - a.yard) * t });
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const phasesOf = (route: Route): Timing[] => (route.opennessInputs as { phases?: Timing[] } | undefined)?.phases ?? [];

/** Spatial landmarks are traversed using the simulation's four phase windows.
 * No timing, target, coverage, or outcome rolls are made by this renderer. */
export function passRoutePosition(route: Route, start: Point, los: number, direction: number, elapsed: number): Point {
  const depth = Number(route.airYards) || 0;
  const outside = start.x < 50 ? -1 : 1;
  const point = (lateral: number, yards: number): Point => ({ x: clamp(start.x + lateral, 3, 97), yard: clamp(los + direction * yards, -5, 105) });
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
  const landmarks = [start, release, stem, turn, end];
  const phases = phasesOf(route);
  if (!phases.length) return start;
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

type PassAnimationOutcome = { completed: boolean; intercepted: boolean; caughtBy?: string; throwaway: boolean; sack?: boolean };
export function passPlayAnimationBuilder(game: LeagueGame, ctx: EngineContext, options: PlayCallOptions, state: PassPlayState,
  releaseSeconds: number, outcome: PassAnimationOutcome): AnimationPlan {
  const los = Number(game.BallOn), direction = game.Possession === "Away" ? -1 : 1;
  const roster = new Map(ctx.players.map(player => [playerName(player), player]));
  const players: AnimationPlan["players"] = [];
  for (const [slot, name] of Object.entries(options.formation ?? {})) {
    if (!name) continue;
    const setup = INITIAL_COORDINATES_BY_POSITION[slot] ?? { lane: "C", yardOffsetFromLos: -1 };
    players.push({ id: domId("off", slot, name), name, team: offenseTeam(game), unit: "offense", position: slot,
      lane: setup.lane, x: LANES[setup.lane] ?? 50, yard: los + direction * setup.yardOffsetFromLos,
      headUrl: imageOf(roster.get(name)), jerseyUrl: jerseyOf(roster.get(name)) });
  }
  // Autoselected QBs still receive the snap without an explicit formation QB.
  let qb = players.find(player => player.name === state.qb);
  if (!qb) {
    qb = { id: domId("off", "QB", state.qb), name: state.qb, team: offenseTeam(game), unit: "offense", position: "QB", x: LANES.C, yard: los - direction * 3.5,
      headUrl: imageOf(roster.get(state.qb)), jerseyUrl: jerseyOf(roster.get(state.qb)) };
    players.push(qb);
  }
  for (const assignment of options.defense ?? []) {
    const setup = defensiveInitialCoordinate(assignment.position ?? "");
    const lane = (assignment.align && INITIAL_COORDINATES_BY_POSITION[assignment.align]?.lane) || setup?.lane || "C";
    players.push({ id: domId("def", assignment.position, assignment.player), name: assignment.player, team: defenseTeam(game), unit: "defense", position: assignment.position,
      alignmentSlot: assignment.align, lane, x: LANES[lane] ?? 50, yard: los + direction * (setup?.yardOffsetFromLos ?? 0),
      headUrl: imageOf(roster.get(assignment.player)), jerseyUrl: jerseyOf(roster.get(assignment.player)) });
  }
  const positionOf = (player: AnimationPlan["players"][number]): Point => ({ x: player.x ?? 50, yard: player.yard ?? los });
  const center = players.find(player => player.position === "C" && player.unit === "offense");
  const release = Math.max(0, Number.isFinite(releaseSeconds) ? releaseSeconds : 0);
  const runners = state.routes.flatMap(route => {
    const player = players.find(player => player.unit === "offense" && player.name === route.player);
    if (!player || player === qb) return [];
    const start = positionOf(player);
    const defender = players.find(player => player.unit === "defense" && player.name === route.defender);
    return [{ route, player, defender, start }];
  });
  const trailPosition = (runner: typeof runners[number], time: number): Point => {
    const receiver = passRoutePosition(runner.route, runner.start, los, direction, Math.max(0, time - .18));
    const trailing = { x: clamp(receiver.x + (receiver.x < 50 ? 1.5 : -1.5), 3, 97), yard: receiver.yard - direction * .7 };
    return mix(positionOf(runner.defender!), trailing, Math.min(1, time / .35));
  };
  // Slice at every route boundary, including coverage lag, to retain turns and
  // hold finished routes rather than stretching them to the release time.
  const boundaries = new Set([0, release, Math.min(.25, release), Math.min(.35, release), Math.min(.18, release)]);
  for (const runner of runners) for (const phase of phasesOf(runner.route)) {
    for (const time of [phase.start, phase.end, phase.start + .18, phase.end + .18])
      if (time > 0 && time < release) boundaries.add(time);
  }
  const times = [...boundaries].sort((a, b) => a - b);
  const phases: AnimationPlan["phases"] = [];
  const snap = { mode: "free", x: qb.x, yard: qb.yard, durationMs: 250 };
  for (let i = 1; i < times.length; i++) {
    const from = times[i - 1], to = times[i], durationMs = Math.max(1, (to - from) * 1000);
    const moves: NonNullable<AnimationPlan["phases"][number]["players"]> = [];
    const movedDefenders = new Set<string>();
    for (const runner of runners) {
      moves.push({ playerId: runner.player.id, ...passRoutePosition(runner.route, runner.start, los, direction, to), action: "idle" });
      if (runner.defender && !movedDefenders.has(runner.defender.id)) {
        movedDefenders.add(runner.defender.id);
        moves.push({ playerId: runner.defender.id, ...trailPosition(runner, to), action: "idle" });
      }
    }
    phases.push({ durationMs, caption: from === 0 ? `${state.qb} receives the snap` : "Receivers run their routes",
      football: from === 0 ? { ...snap, durationMs: Math.min(.25, release) * 1000 } : from >= .25 ? { mode: "carrier", carrierId: qb.id } : undefined, players: moves });
  }
  if (!phases.length) phases.push({ durationMs: 250, caption: `${state.qb} receives the snap`, football: snap });
  phases.push({ durationMs: 120, caption: outcome.sack ? `${state.qb} is sacked` : `${state.qb} releases the pass`,
    football: { mode: "carrier", carrierId: qb.id }, players: outcome.sack ? [{ playerId: qb.id, action: "tackled" }] : [] });
  if (!outcome.sack) {
    const targetRunner = runners.find(runner => runner.route.player === state.target?.player);
    const target = targetRunner ? passRoutePosition(targetRunner.route, targetRunner.start, los, direction, release) : { x: qb.x ?? 50, yard: los };
    const interceptor = outcome.intercepted ? players.find(player => player.unit === "defense" && player.name === outcome.caughtBy) : undefined;
    const guardRunner = interceptor && runners.find(runner => runner.defender?.id === interceptor.id);
    const destination = outcome.throwaway ? { x: (qb.x ?? 50) < 50 ? 0 : 100, yard: los + direction * 5 }
      : guardRunner ? trailPosition(guardRunner, release) : interceptor ? positionOf(interceptor) : target;
    phases.push({ durationMs: 550, caption: outcome.throwaway ? `${state.qb} throws the ball out of bounds` : `Pass to ${String(state.target?.player ?? "receiver")}`,
      football: { mode: "free", ...destination, durationMs: 550, arcHeight: 32 } });
    const catcher = outcome.intercepted ? interceptor : outcome.completed ? targetRunner?.player : undefined;
    if (catcher) phases.push({ durationMs: 400, caption: outcome.intercepted ? `Intercepted by ${catcher.name}` : `${catcher.name} makes the catch`, football: { mode: "carrier", carrierId: catcher.id } });
    else {
      phases.push({ durationMs: 240, caption: outcome.throwaway ? "Throwaway — incomplete" : "Incomplete pass",
        football: { mode: "free", x: clamp(destination.x + 1.5, 0, 100), yard: destination.yard + direction * .7, durationMs: 240, arcHeight: 12 } });
      phases.push({ durationMs: 300, football: { mode: "free", x: clamp(destination.x + 2.5, 0, 100), yard: destination.yard + direction, durationMs: 300, arcHeight: 5 } });
    }
  }
  return { meta: { playType: "Pass", homeTeam: String(game.Home), awayTeam: String(game.Away), startYard: los, direction: direction > 0 ? "up" : "down" },
    initialFootballCarrierId: center?.id ?? qb.id, players,
    lines: [{ id: "los", label: "LOS", yard: los, type: "los" }, { id: "firstDown", label: "1st", yard: clamp(los + direction * Number(game.Distance), 0, 100), type: "firstDown" }], phases };
}
