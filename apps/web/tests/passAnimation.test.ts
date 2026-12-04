import { test } from "node:test";
import assert from "node:assert/strict";
import { passPlayAnimationBuilder, passRoutePosition, passRouteStopPosition, passCoverageAppearance } from "../src/components/league/gameplay/engine/passPlayAnimationBuilder.ts";
import { createPassPlayState } from "../src/components/league/gameplay/engine/passEngine.ts";
import type { EngineContext, PlayCallOptions } from "../src/components/league/gameplay/engine/types.ts";
import type { LeagueGame } from "../src/components/league/types.ts";
const game = { Home: "POR", Away: "TAL", Possession: "Home", BallOn: 40, Distance: 10 } as unknown as LeagueGame;
const context = { players: [] } as unknown as EngineContext;
const options: PlayCallOptions = { formation: { QB: "Quarterback", C: "Center", LT: "Tackle", WR1: "Wideout", WR2: "Other", RB1: "Blocking back" },
  defense: [{ player: "Corner", position: "DB1", align: "WR1" }, { player: "Lineman", position: "DL1", align: "LT" }] };
const windows = [{ phase: "Release", start: 0, end: .5 }, { phase: "Stem", start: .5, end: 1.5 }, { phase: "Break", start: 1.5, end: 2 }, { phase: "Sustain", start: 2, end: 3 }];
const route = { player: "Wideout", defender: "Corner", routeType: "Out", airYards: 12, opennessInputs: { phases: windows } };
const state = () => ({ ...createPassPlayState("Quarterback"), routes: [route, { ...route, player: "Other", defender: "", routeType: "Go" }], target: route, decision: "throw" as const });
const complete = { completed: true, intercepted: false, throwaway: false };

test("phase timing clips, turns, mirrors possession and holds completed routes", () => {
  const start = { x: 20, yard: 39 };
  assert.deepEqual(passRoutePosition(route, start, 40, 1, 1), { x: 20, yard: 46.5 });
  assert.deepEqual(passRoutePosition(route, start, 40, 1, 1.75), { x: 17, yard: 52 });
  assert.deepEqual(passRoutePosition(route, start, 40, 1, 9), { x: 14, yard: 52 });
  assert.deepEqual(passRoutePosition(route, { x: 20, yard: 41 }, 40, -1, 1.75), { x: 17, yard: 28 });
});

test("zero-duration phases do not teleport; negative-depth screens stay behind LOS", () => {
  const flat = { ...route, routeType: "Flat", airYards: 0, opennessInputs: { phases: [windows[0], { phase: "Stem", start: .5, end: .5 }, { phase: "Break", start: .5, end: 1 }, { phase: "Sustain", start: 1, end: 2 }] } };
  const start = { x: 30, yard: 39 };
  assert.ok(Math.abs(passRoutePosition(flat, start, 40, 1, .5 - 1e-8).x - passRoutePosition(flat, start, 40, 1, .5).x) < 1e-5);
  assert.equal(passRoutePosition({ ...route, routeType: "WR Screen", airYards: -3 }, start, 40, 1, 9).yard, 37);
});

test("animation uses release time without game rolls, trails guards and forms a pocket", t => {
  t.mock.method(Math, "random", () => { throw new Error("Animation consumed RNG"); });
  const plan = passPlayAnimationBuilder(game, context, options, state(), 4, complete);
  const running = plan.phases.slice(0, plan.phases.findIndex(phase => phase.caption?.includes("releases the pass")));
  assert.ok(Math.abs(running.reduce((sum, phase) => sum + phase.durationMs!, 0) - 4000) < 1e-8);
  const receiver = plan.players.find(player => player.name === "Wideout")!;
  const corner = plan.players.find(player => player.name === "Corner")!;
  assert.equal(running.at(-1)!.players!.find(move => move.playerId === receiver.id)!.yard, 52);
  assert.equal(running.at(-1)!.players!.find(move => move.playerId === corner.id)!.yard, 51.3);
  for (const name of ["Center", "Tackle"]) {
    const player = plan.players.find(player => player.name === name)!;
    assert.ok(plan.phases.some(phase => phase.players?.some(move => move.playerId === player.id && move.yard !== player.yard)));
  }
  const back = plan.players.find(player => player.name === "Blocking back")!;
  assert.ok(!plan.phases.some(phase => phase.players?.some(move => move.playerId === back.id)));
  assert.equal(plan.initialFootballCarrierId, plan.players.find(player => player.name === "Center")!.id);
  assert.equal(plan.phases.at(-1)!.football!.carrierId, receiver.id);
});

test("an early targeted throw waits for the credited catch depth instead of accelerating the receiver", () => {
  const plan = passPlayAnimationBuilder(game, context, options, state(), 1, complete);
  const receiver = plan.players.find(player => player.name === "Wideout")!;
  const expected = passRoutePosition(route, { x: receiver.x!, yard: receiver.yard! }, 40, 1, 3);
  const flight = plan.phases.find(phase => phase.football?.arcHeight === 32)!;
  assert.equal(flight.football!.yard, expected.yard);
  assert.equal(flight.football!.x, expected.x);
  const running = plan.phases.slice(0, plan.phases.findIndex(phase => phase.id === "throw-release"));
  assert.ok(Math.abs(running.reduce((sum, phase) => sum + phase.durationMs!, 0) - 3000) < 1e-7);
});

test("incompletions bounce, throwaways cross sideline and picks attach to the credited DB", () => {
  const plan = passPlayAnimationBuilder(game, context, options, state(), 3, { ...complete, completed: false });
  assert.deepEqual(plan.phases.slice(-2).map(phase => phase.football?.arcHeight), [12, 5]);
  const away = passPlayAnimationBuilder({ ...game, Possession: "Away" }, context, options, state(), 3, { ...complete, completed: false, throwaway: true });
  assert.equal(away.phases.find(phase => phase.football?.arcHeight === 32)!.football!.x, 100);
  assert.equal(away.players.find(player => player.name === "Quarterback")!.yard, 43.5);
  const picked = passPlayAnimationBuilder(game, context, options, state(), 3, { ...complete, completed: false, intercepted: true, caughtBy: "Corner" });
  assert.equal(picked.phases.at(-1)!.football!.carrierId, picked.players.find(player => player.name === "Corner")!.id);
});

test("instant sacks receive a snap without inventing a throw", () => {
  const plan = passPlayAnimationBuilder(game, context, options, { ...state(), routes: [] }, 0, { ...complete, completed: false, sack: true });
  assert.equal(plan.phases[0].durationMs, 250);
  assert.ok(plan.phases.at(-1)!.caption!.includes("sacked"));
  assert.ok(!plan.phases.some(phase => phase.football?.arcHeight));
});

const deep = { ...route, routeType: 'Go', airYards: 40, opennessInputs: { phases: [
  { phase: 'Release', start: 0, end: .6 }, { phase: 'Stem', start: .6, end: 1 },
  { phase: 'Break', start: 1, end: 1 }, { phase: 'Sustain', start: 1, end: 4 },
] } };
const battle = (wins = 2) => ({ slot: 'LT' as const, offensiveLineman: 'Tackle', defensiveLineman: 'Lineman', passRush: 70, passProtect: 70, defensiveWinChance: 50,
  contests: [], defensiveWins: wins, offensiveWins: 3 - wins, timeToThrowModifier: 0, winner: wins >= 2 ? 'DL' as const : 'OL' as const });
const currentPosition = (plan: ReturnType<typeof passPlayAnimationBuilder>, name: string, beforeId: string) => {
  const player = plan.players.find(player => player.name === name)!;
  let point = { x: player.x!, yard: player.yard! };
  for (const phase of plan.phases) {
    if (phase.id === beforeId) break;
    const move = phase.players?.find(move => move.playerId === player.id);
    const step = move?.path?.at(-1) ?? move;
    if (step) point = { x: step.x ?? point.x, yard: step.yard ?? point.yard };
  }
  return point;
};

test('a four-second Go only covers 1.5 seconds of distance on a quick throw to somebody else, then coasts to a stop', () => {
  const start = { x: 20, yard: 39 };
  assert.equal(passRoutePosition(deep, start, 40, 1, 1.5).yard, 54.375);
  const quick = { ...route, player: 'Other', defender: '', airYards: 2, opennessInputs: { phases: windows.map(phase => ({ ...phase, start: phase.start / 3, end: phase.end / 3 })) } };
  const plan = passPlayAnimationBuilder(game, context, options, { ...state(), routes: [deep, quick], target: quick }, 1.5, complete);
  const atRelease = currentPosition(plan, 'Wideout', 'throw-release');
  assert.ok(atRelease.yard < 60);
  const id = plan.players.find(player => player.name === 'Wideout')!.id;
  const slide = plan.phases.find(phase => phase.id === 'pass-flight')!.players!.find(move => move.playerId === id)!;
  assert.equal(slide.path![0].easing, 'ease-out');
  assert.ok(slide.path![0].yard! - atRelease.yard <= 1.5);
  assert.ok(slide.path![0].yard! < 60);
  assert.deepEqual(passRouteStopPosition(deep, start, 40, 1, 9), passRoutePosition(deep, start, 40, 1, 9));
});

test('clean throws form the pocket but never resolve line wins or pursue the QB', () => {
  const plan = passPlayAnimationBuilder(game, context, options, { ...state(), lineConfrontation: [battle()], finalTimeToThrow: 5 }, 1, complete);
  assert.ok(!plan.phases.some(phase => phase.id === 'pressure-breakthrough' || phase.id === 'qb-pursuit'));
  assert.ok(!plan.phases.some(phase => phase.players?.some(move => move.action === 'dl-win' || move.action === 'qb-hit')));
  const qb = currentPosition(plan, 'Quarterback', 'throw-release');
  assert.equal(qb.x, 50);
  assert.equal(qb.yard, 34.5);
});

test('a pressured QB rolls out while an early targeted deep route develops at its normal pace, then visibly gets hit', () => {
  const pressured = { ...state(), routes: [deep], target: deep, lineConfrontation: [battle()], finalTimeToThrow: 1.5,
    pressure: ['Lineman'], pressureHit: { candidates: [{ player: 'Lineman', weight: 9 }], totalWeight: 9, hitChance: 9, hitRoll: 0, hit: true, roll: 0, hitter: 'Lineman', responseRoll: 15, action: 'throw' as const } };
  const plan = passPlayAnimationBuilder(game, context, options, pressured, 1.5, complete);
  assert.ok(plan.phases.some(phase => phase.caption?.includes('rolls out')));
  assert.notEqual(currentPosition(plan, 'Quarterback', 'throw-release').x, 50);
  const hit = plan.phases.find(phase => phase.id === 'hit-and-throw')!;
  assert.ok(hit.players!.some(move => move.action === 'qb-hit'));
  assert.equal(hit.football!.mode, 'free');
  assert.equal(hit.football!.yard, 80);
});

test('pressure resolves winning DL matchups, pursues the QB, and shows the credited sack contact', () => {
  const pressured = { ...state(), target: undefined, routes: [], lineConfrontation: [battle(3)], pressure: ['Lineman'], sacker: 'Lineman',
    pressureHit: { candidates: [{ player: 'Lineman', weight: 27 }], totalWeight: 27, hitChance: 27, hitRoll: 0, hit: true, roll: 0, hitter: 'Lineman', responseRoll: 80, action: 'sack' as const } };
  const plan = passPlayAnimationBuilder(game, context, options, pressured, 1, { ...complete, completed: false, sack: true });
  assert.ok(plan.phases.find(phase => phase.id === 'pressure-breakthrough')!.players!.some(move => move.action === 'dl-win'));
  assert.ok(plan.phases.some(phase => phase.id === 'qb-pursuit'));
  assert.ok(plan.phases.find(phase => phase.id === 'qb-hit')!.players!.some(move => move.action === 'qb-hit'));
  assert.ok(plan.phases.at(-1)!.caption!.includes('Lineman'));
  assert.equal(plan.phases.at(-1)!.players![0].action, 'tackled');
});

test('catches hop and highlight green, then animate the actual YAC and the credited tackler', () => {
  for (const possession of ['Home', 'Away']) {
    const plan = passPlayAnimationBuilder({ ...game, Possession: possession }, context, options, state(), 3, { ...complete, yac: 7, airYards: 12, tackler: 'Corner' });
    const catchPhase = plan.phases.find(phase => phase.id === 'catch')!;
    assert.equal(catchPhase.players![0].action, 'catch');
    assert.ok(catchPhase.players![0].className!.includes('pass-catch-highlight'));
    const atCatch = currentPosition(plan, 'Wideout', 'catch');
    const receiverId = plan.players.find(player => player.name === 'Wideout')!.id;
    const run = plan.phases.find(phase => phase.id === 'yac-run')!;
    assert.equal(run.players!.find(move => move.playerId === receiverId)!.yard, atCatch.yard + (possession === 'Home' ? 7 : -7));
    const tackle = plan.phases.find(phase => phase.id === 'yac-tackle')!;
    assert.ok(tackle.caption!.includes('Corner tackles Wideout'));
    assert.ok(tackle.players!.some(move => move.action === 'tackled'));
  }
});

test('touchdowns finish without a tackle and negative YAC moves backwards', () => {
  const td = passPlayAnimationBuilder(game, context, options, state(), 3, { ...complete, yac: 2, touchdown: true });
  assert.ok(td.phases.some(phase => phase.id === 'touchdown-finish'));
  assert.ok(!td.phases.some(phase => phase.id === 'yac-tackle'));
  const loss = passPlayAnimationBuilder(game, context, options, state(), 3, { ...complete, yac: -2, tackler: 'Corner' });
  const atCatch = currentPosition(loss, 'Wideout', 'catch');
  const id = loss.players.find(player => player.name === 'Wideout')!.id;
  assert.equal(loss.phases.find(phase => phase.id === 'yac-run')!.players!.find(move => move.playerId === id)!.yard, atCatch.yard - 2);
});

test('the LB rushes at the snap, shows a back pickup, and never covers his vacated receiver', () => {
  const call = { ...options, defense: [...options.defense!, { player: 'Blitzer', position: 'LB1', align: 'WR2' as const }] };
  const backRoute = { ...route, player: 'Blocking back' };
  const snapState = { ...state(), routes: [...state().routes.map(route => route.player === 'Other' ? { ...route, defender: 'Blitzer' } : route), backRoute],
    blitzResult: { rusher: 'Blitzer', gap: 'C-RG' as const, pickedUpBy: 'Blocking back', backBlocked: true, lineBlocked: false, quarterbackPressured: false, instantSack: false } };
  const plan = passPlayAnimationBuilder(game, context, call, snapState, 3, complete);
  const lb = plan.players.find(player => player.name === 'Blitzer')!;
  const early = plan.phases[0].players!.find(move => move.playerId === lb.id)!;
  assert.notEqual(early.yard, lb.yard);
  assert.ok(plan.phases.some(phase => phase.caption?.includes('Blocking back picks him up')));
  const back = plan.players.find(player => player.name === 'Blocking back')!;
  assert.ok(!plan.phases.some(phase => phase.players?.some(move => move.playerId === back.id && move.className === 'route-running')));
  assert.ok(!plan.phases.some(phase => phase.players?.some(move => move.playerId === lb.id && move.className === 'route-coverage')));
});

test('OL blitz pickups keep the LB engaged with that lineman without canceling the back route', () => {
  const call = { ...options, defense: [...options.defense!, { player: 'Blitzer', position: 'LB1', align: 'WR2' as const }] };
  const backRoute = { ...route, player: 'Blocking back', defender: '' };
  const snapState = { ...state(), routes: [...state().routes, backRoute],
    blitzResult: { rusher: 'Blitzer', gap: 'outside-left' as const, pickedUpBy: 'Tackle', backBlocked: false, lineBlocked: true, quarterbackPressured: false, instantSack: false } };
  const plan = passPlayAnimationBuilder(game, context, call, snapState, 3, complete);
  assert.ok(plan.phases.some(phase => phase.labels?.some(label => label.text === 'OL pickup: Tackle')));
  const lb = plan.players.find(player => player.name === 'Blitzer')!;
  assert.ok(plan.phases.some(phase => phase.players?.some(move => move.playerId === lb.id && move.className === 'pass-blitzer')));
  assert.ok(!plan.phases.some(phase => phase.id === 'qb-pursuit'));
  const back = plan.players.find(player => player.name === 'Blocking back')!;
  assert.ok(plan.phases.some(phase => phase.players?.some(move => move.playerId === back.id && move.className === 'route-running')));
});

test('an instant blitz sack visibly rushes, hits and sacks with the actual LB, without fabricating DL wins', () => {
  const call = { ...options, defense: [...options.defense!, { player: 'Blitzer', position: 'LB1', align: 'WR2' as const }] };
  const sackState = { ...state(), routes: [], target: undefined, sacker: 'Blitzer',
    blitzResult: { rusher: 'Blitzer', gap: 'C-RG' as const, backBlocked: false, lineBlocked: false, quarterbackPressured: false, instantSack: true } };
  const plan = passPlayAnimationBuilder(game, context, call, sackState, 0, { ...complete, completed: false, sack: true });
  const lb = plan.players.find(player => player.name === 'Blitzer')!;
  const dl = plan.players.find(player => player.name === 'Lineman')!;
  assert.ok(plan.phases[0].players!.some(move => move.playerId === lb.id && move.yard !== lb.yard));
  assert.ok(plan.phases.some(phase => phase.id === 'qb-hit' && phase.caption?.includes('Blitzer')));
  assert.ok(plan.phases.at(-1)!.caption!.includes('Blitzer sacks'));
  assert.ok(!plan.phases.some(phase => phase.players?.some(move => move.playerId === dl.id && move.action === 'dl-win')));
});

test('all two- and three-win DLs break through on pressure, while a one-win DL stays blocked', () => {
  const call = { ...options, formation: { ...options.formation, RG: 'Right Guard', RT: 'Right Tackle' }, defense: [...options.defense!,
    { player: 'Right DL', position: 'DL2', align: 'RG' as const }, { player: 'Losing DL', position: 'DL3', align: 'RT' as const }] };
  const pressured = { ...state(), pressure: ['Lineman'], lineConfrontation: [battle(2),
    { ...battle(3), slot: 'RG' as const, offensiveLineman: 'Right Guard', defensiveLineman: 'Right DL' },
    { ...battle(1), slot: 'RT' as const, offensiveLineman: 'Right Tackle', defensiveLineman: 'Losing DL' }] };
  const plan = passPlayAnimationBuilder(game, context, call, pressured, 3, complete);
  const resolve = plan.phases.find(phase => phase.id === 'pressure-breakthrough')!;
  for (const name of ['Lineman', 'Right DL']) {
    const id = plan.players.find(player => player.name === name)!.id;
    assert.ok(resolve.players!.some(move => move.playerId === id && move.action === 'dl-win'));
  }
  const loserId = plan.players.find(player => player.name === 'Losing DL')!.id;
  assert.ok(!resolve.players!.some(move => move.playerId === loserId));
});

test('a selected hitter with one line win makes the recorded hit without being labeled a two-of-three line winner', () => {
  const pressured = { ...state(), routes: [], target: undefined, lineConfrontation: [battle(1)], pressure: ['Lineman'], sacker: 'Lineman',
    pressureHit: { candidates: [{ player: 'Lineman', weight: 3 }], totalWeight: 3, hitChance: 3, hitRoll: 0, hit: true, roll: 0, hitter: 'Lineman', responseRoll: 80, action: 'sack' as const } };
  const plan = passPlayAnimationBuilder(game, context, options, pressured, 1, { ...complete, completed: false, sack: true });
  const hitterId = plan.players.find(player => player.name === 'Lineman')!.id;
  assert.ok(!plan.phases.find(phase => phase.id === 'pressure-breakthrough')!.players!.some(move => move.playerId === hitterId && move.action === 'dl-win'));
  assert.ok(plan.phases.find(phase => phase.id === 'qb-pursuit')!.players!.some(move => move.playerId === hitterId));
  assert.ok(plan.phases.find(phase => phase.id === 'qb-hit')!.caption!.includes('Lineman'));
});

test('pass animation rejects off-field tackle credit instead of inserting a reserve into the scene', () => {
  assert.throws(() => passPlayAnimationBuilder(game, context, options, state(), 3,
    { ...complete, yac: 5, tackler: 'Bench Star' }), /off-field tackler/);
});


test("all nine openness bands set separation and overlap in both field directions", () => {
  const scores = [5, 15, 30, 45, 55, 65, 75, 85, 95];
  const appearances = scores.map(passCoverageAppearance);
  assert.ok(appearances[0].gapYards < 0);
  assert.equal(appearances[1].gapYards, 0);
  assert.equal(appearances[2].gapYards, 0);
  assert.equal(appearances[8].gapYards, appearances[7].gapYards * 1.5);
  for (let i = 0; i < appearances.length; i++) {
    const appearance = appearances[i];
    assert.equal(appearance.defenderZIndex > appearance.receiverZIndex, i < 2);
    if (i > 2) assert.ok(appearance.gapYards > appearances[i - 1].gapYards);
    for (const possession of ["Home", "Away"]) {
      const pass = state();
      pass.readLoop = { snapshots: [{ currentTime: 0, receivers: [{ player: "Wideout", openness: scores[i], perceivedOpenness: 100 - scores[i] }] }] } as unknown as import("../src/components/league/gameplay/engine/passReadLoop").PassReadLoopState;
      const plan = passPlayAnimationBuilder({ ...game, Possession: possession }, context, options, pass, 4, complete);
      const lastRoute = plan.phases.filter(phase => phase.id?.startsWith("routes-")).at(-1)!;
      const wr = lastRoute.players!.find(move => move.playerId === plan.players.find(player => player.name === "Wideout")!.id)!;
      const db = lastRoute.players!.find(move => move.playerId === plan.players.find(player => player.name === "Corner")!.id)!;
      assert.equal(db.x, wr.x);
      assert.ok(Math.abs((wr.yard! - db.yard!) * (possession === "Home" ? 1 : -1) - appearance.gapYards) < 1e-8);
      assert.equal(wr.zIndex, appearance.receiverZIndex);
      assert.equal(db.zIndex, appearance.defenderZIndex);
    }
  }
});

test("coverage follows each recorded read's actual openness without rolling again", t => {
  t.mock.method(Math, "random", () => { throw new Error("Animation consumed RNG"); });
  const pass = state();
  pass.readLoop = { snapshots: [
    { currentTime: 0, receivers: [{ player: "Wideout", openness: 5 }] },
    { currentTime: .25, receivers: [{ player: "Wideout", openness: 95 }] },
    { currentTime: .5, receivers: [{ player: "Wideout", openness: 15 }] },
  ] } as unknown as import("../src/components/league/gameplay/engine/passReadLoop").PassReadLoopState;
  const plan = passPlayAnimationBuilder(game, context, options, pass, 4, complete);
  const wrId = plan.players.find(player => player.name === "Wideout")!.id;
  const dbId = plan.players.find(player => player.name === "Corner")!.id;
  const at = (id: string) => plan.phases.find(phase => phase.id === id)!.players!;
  assert.ok(at("routes-250").find(move => move.playerId === wrId)!.zIndex! > at("routes-250").find(move => move.playerId === dbId)!.zIndex!);
  assert.ok(at("routes-500").find(move => move.playerId === wrId)!.zIndex! < at("routes-500").find(move => move.playerId === dbId)!.zIndex!);
});

test("covering linebackers wait at their depth until the route arrives, including backfield routes", () => {
  for (const possession of ["Home", "Away"]) for (const depth of [-3, 12]) {
    const pass = state();
    pass.routes = [{ ...route, routeType: "Go", airYards: depth }];
    const call = { ...options, defense: [{ player: "Corner", position: "LB1", align: "WR1" as const }] };
    const plan = passPlayAnimationBuilder({ ...game, Possession: possession }, context, call, pass, 4, complete);
    const lb = plan.players.find(player => player.name === "Corner")!;
    const wr = plan.players.find(player => player.name === "Wideout")!;
    const direction = possession === "Home" ? 1 : -1;
    for (const phase of plan.phases.filter(phase => phase.id === "snap" || phase.id?.startsWith("routes-"))) {
      const guard = phase.players!.find(move => move.playerId === lb.id)!;
      const receiver = phase.players!.find(move => move.playerId === wr.id)!;
      assert.ok(direction * (guard.yard! - lb.yard!) >= 0);
      if (direction * (receiver.yard! - lb.yard!) < 0) assert.equal(guard.yard, lb.yard);
    }
  }
});

test("pressure plays without read snapshots sample the stored openness curve at quarter-second intervals", () => {
  const pass = state();
  pass.routes = [{ ...route, TTO: 1, curveType: "test", phaseOpenness: [] }];
  const ctx = { players: [], settings: { routeOpennessSettings: { curves: { test: [{ time: 0, openness: 5 }, { time: 1, openness: 95 }] } } } } as unknown as EngineContext;
  const plan = passPlayAnimationBuilder(game, ctx, options, pass, 4, complete);
  const receiver = plan.players.find(player => player.name === "Wideout")!.id;
  const guard = plan.players.find(player => player.name === "Corner")!.id;
  for (const [time, score] of [[250, 27.5], [500, 50], [750, 72.5], [1000, 95]]) {
    const moves = plan.phases.find(phase => phase.id === `routes-${time}`)!.players!;
    assert.equal(moves.find(move => move.playerId === receiver)!.zIndex, passCoverageAppearance(score).receiverZIndex);
    const delta = moves.find(move => move.playerId === receiver)!.yard! - moves.find(move => move.playerId === guard)!.yard!;
    if (time >= 500) assert.ok(Math.abs(delta - passCoverageAppearance(score).gapYards) < 1e-8);
  }
});


test("every route and its release coast remain inside both sidelines at every sample", () => {
  const routes = ["Out", "In", "Dig", "Slant", "Drag", "Cross", "Post", "Corner", "Curl", "Hitch", "Comeback", "Flat", "Swing", "Wheel", "Screen", "WR Screen", "Fade", "Seam", "Sluggo", "Post Corner", "Go"];
  for (const name of routes) for (const x of [3, 16, 84, 97]) for (const direction of [1, -1]) {
    const current = { ...route, routeType: name };
    for (let elapsed = 0; elapsed <= 4; elapsed += .05) {
      for (const point of [passRoutePosition(current, { x, yard: 40 - direction }, 40, direction, elapsed),
        passRouteStopPosition(current, { x, yard: 40 - direction }, 40, direction, elapsed)]) {
        assert.ok(point.x >= 14 && point.x <= 86, `${name} at ${elapsed}: ${point.x}`);
      }
    }
  }
});

test("sideline completions, coasting players, coverage and YAC stay inbounds; throwaways still leave the field", () => {
  for (const slot of ["WR1", "WR2"]) for (const possession of ["Home", "Away"]) {
    const pass = state();
    pass.routes = [{ ...route, routeType: "Out" }];
    const call = { ...options, formation: { QB: "Quarterback", [slot]: "Wideout" } };
    for (const intercepted of [false, true]) {
      const plan = passPlayAnimationBuilder({ ...game, Possession: possession }, context, call, pass, 4,
        { ...complete, intercepted, caughtBy: intercepted ? "Corner" : undefined, yac: 15, tackler: "Corner" });
      for (const player of plan.players) assert.ok(player.x! >= 14 && player.x! <= 86);
      for (const phase of plan.phases) for (const move of phase.players ?? []) for (const point of [move, ...(move.path ?? [])])
        if (point.x !== undefined) assert.ok(point.x >= 14 && point.x <= 86, `${phase.id}: ${point.x}`);
      const flight = plan.phases.find(phase => phase.id === "pass-flight")!;
      assert.ok(flight.football!.x! >= 14 && flight.football!.x! <= 86);
    }
    const throwaway = passPlayAnimationBuilder({ ...game, Possession: possession }, context, call, pass, .5, { ...complete, completed: false, throwaway: true });
    assert.ok([0, 100].includes(throwaway.phases.find(phase => phase.id === "pass-flight")!.football!.x!));
  }
});

test("run safeties finish in the own end zone and celebrate without visiting the next possession spot", async () => {
  const { runPlayJSONAnimationBuilder } = await import("../src/components/league/gameplay/engine/runPlayJSONAnimationBuilder.ts");
  for (const possession of ["Home", "Away"]) {
    const before = { ...game, Possession: possession, BallOn: possession === "Home" ? 2 : 98 };
    const after = { ...before, BallOn: possession === "Home" ? 75 : 25 };
    const plan = runPlayJSONAnimationBuilder(before, after, context, options, "Blocking back", -2, [], undefined, undefined, null, [], "Corner");
    const end = possession === "Home" ? -1.5 : 101.5;
    assert.equal(plan.meta.endYard, end);
    assert.equal(plan.meta.retainBallAfterPlay, true);
    const phases = plan.phases as Array<any>;
    assert.ok(!phases.some(phase => phase.id === "reset-football-to-center"));
    assert.deepEqual(phases.slice(-3).map(phase => phase.id), ["safety-loss", "safety-tackle", "safety-celebration"]);
    const runner = plan.players.find((player: any) => player.name === "Blocking back")!;
    assert.equal(phases.find(phase => phase.id === "safety-tackle").players.find((move: any) => move.playerId === runner.id).yard, end);
    const defenders = new Set(plan.players.filter((player: any) => player.team === (possession === "Home" ? "TAL" : "POR")).map((player: any) => player.id));
    for (const move of phases.at(-1).players) { assert.ok(defenders.has(move.playerId)); assert.equal(move.action, "celebration"); }
  }
});

test("sack safeties hold the QB and ball in the own end zone through the defensive celebration", () => {
  for (const possession of ["Home", "Away"]) {
    const pass = state();
    pass.decision = "sack";
    pass.sacker = "Lineman";
    pass.pressure = ["Lineman"];
    const plan = passPlayAnimationBuilder({ ...game, Possession: possession, BallOn: possession === "Home" ? 3 : 97 }, context, options, pass, .5,
      { completed: false, intercepted: false, throwaway: false, sack: true, safety: true, tackler: "Lineman" });
    const qb = plan.players.find(player => player.name === "Quarterback")!;
    assert.equal(plan.phases.find(phase => phase.id === "sack")!.players!.find(move => move.playerId === qb.id)!.yard, possession === "Home" ? -1.5 : 101.5);
    assert.equal(plan.phases.at(-1)!.id, "safety-celebration");
    assert.equal(plan.meta!.retainBallAfterPlay, true);
    assert.ok(plan.phases.at(-1)!.players!.every(move => plan.players.find(player => player.id === move.playerId)!.unit === "defense"));
  }
});

test("touchdown runs stop two yards into either end zone before remaining pursuit", async () => {
  const { runPlayJSONAnimationBuilder } = await import("../src/components/league/gameplay/engine/runPlayJSONAnimationBuilder.ts");
  for (const possession of ["Home", "Away"]) for (const challenge of [false, true]) for (const gain of [4, 40]) {
    const before = { ...game, Possession: possession, BallOn: possession === "Home" ? 100 - gain : gain };
    const plan = runPlayJSONAnimationBuilder(before, { ...before, BallOn: possession === "Home" ? 75 : 25 }, context, options,
      "Blocking back", gain, [], undefined, undefined, null,
      challenge ? [{ defender: "Corner", position: "DB1", accelerationYards: gain + 20, wrapped: false, moveSucceeded: true }] : [],
      "NA", true, [{ stage: "secondary", chaser: "Corner", startYards: gain + 11, endYards: gain + 26, escaped: true },
        { stage: "breakaway", chaser: "Corner", startYards: gain + 26, endYards: gain + 56, escaped: true }], () => .5);
    const runner = plan.players.find(player => player.name === "Blocking back")!;
    const end = possession === "Home" ? 102 : -2;
    assert.equal(plan.meta.endYard, end);
    assert.equal(plan.meta.yardsGained, gain);
    const phases = plan.phases as Array<any>;
    assert.equal(phases.at(-1).id, "touchdown-celebration");
    assert.equal(phases.at(-1).players.find((move: any) => move.playerId === runner.id).yard, end);
    let reached = false;
    for (const phase of phases) for (const move of phase.players ?? []) if (move.playerId === runner.id) {
      for (const point of [...(move.path ?? []), move]) if (typeof point.yard === "number") {
        assert.ok(possession === "Home" ? point.yard <= end : point.yard >= end);
        if (reached) assert.equal(point.yard, end);
        if (point.yard === end) reached = true;
      }
    }
    assert.ok(reached);
    assert.ok(!phases.some(phase => phase.id.startsWith("breakaway-pursuit")));
  }
});

test("interceptions animate the defender and ball at pass depth with no return", () => {
  for (const possession of ["Home", "Away"]) {
    const plan = passPlayAnimationBuilder({ ...game, Possession: possession }, context, options, state(), 1,
      { completed: false, intercepted: true, throwaway: false, caughtBy: "Corner", airYards: 24 });
    const corner = plan.players.find(player => player.name === "Corner")!;
    const flight = plan.phases.find(phase => phase.id === "pass-flight")!;
    const spot = possession === "Home" ? 64 : 16;
    assert.equal(flight.football!.yard, spot);
    assert.equal(flight.players!.find(move => move.playerId === corner.id)!.yard, spot);
    assert.equal(plan.phases.at(-1)!.football!.carrierId, corner.id);
    assert.ok(!plan.phases.some(phase => phase.id.includes("yac")));
  }
});


test("touchdowns after a catch also end two yards into the end zone", () => {
  for (const possession of ["Home", "Away"]) {
    const before = { ...game, Possession: possession, BallOn: possession === "Home" ? 80 : 20 };
    const plan = passPlayAnimationBuilder(before, context, options, state(), 3,
      { ...complete, yac: 8, airYards: 12, touchdown: true });
    const receiver = plan.players.find(player => player.name === "Wideout")!;
    const end = possession === "Home" ? 102 : -2;
    assert.equal(plan.phases.find(phase => phase.id === "yac-run")!.players!.find(move => move.playerId === receiver.id)!.yard, end);
    assert.equal(plan.phases.at(-1)!.players!.find(move => move.playerId === receiver.id)!.yard, end);
    assert.equal(plan.phases.at(-1)!.players!.find(move => move.playerId === receiver.id)!.action, "celebration");
  }
});

test("pass saves contain every route runner's actual/perceived openness timeline without rerolling", t => {
  t.mock.method(Math, "random", () => { throw new Error("Animation consumed RNG"); });
  const pass = state();
  pass.readLoop = { snapshots: [
    { currentTime: 0, receivers: [{ player: "Wideout", openness: 5, perceivedOpenness: 90 }, { player: "Other", openness: 95, perceivedOpenness: 10 }] },
    { currentTime: .25, receivers: [{ player: "Wideout", openness: 80, perceivedOpenness: 20 }, { player: "Other", openness: 15, perceivedOpenness: 90 }] },
    { currentTime: .5, receivers: [{ player: "Wideout", openness: 35, perceivedOpenness: 70 }, { player: "Other", openness: 65, perceivedOpenness: 40 }] },
  ] } as unknown as import("../src/components/league/gameplay/engine/passReadLoop").PassReadLoopState;
  const plan = passPlayAnimationBuilder(game, context, options, pass, .5, complete);
  const timeline = plan.meta!.receiverOpenness!;
  assert.equal(timeline.version, 1);
  assert.equal(timeline.decisionTime, .5);
  assert.equal(timeline.animationReleaseTime, 3);
  assert.deepEqual(timeline.routes.map(route => route.player), ["Wideout", "Other"]);
  assert.equal(timeline.routes[0].defender, "Corner");
  const quarter = timeline.samples.find(sample => sample.time === .25)!;
  assert.deepEqual(quarter.receivers.map(receiver => [receiver.actualOpenness, receiver.perceivedOpenness, receiver.source]), [[80, 20, "read"], [15, 90, "read"]]);
  assert.deepEqual(timeline.samples.at(-1)!.receivers.map(receiver => receiver.actualOpenness), [35, 65]);
  assert.equal(timeline.samples.at(-1)!.sampledTime, .5);
  assert.deepEqual(JSON.parse(JSON.stringify(plan)).meta.receiverOpenness, timeline);
});

test("pressure timeline saves deterministic openness readings when there is no QB read loop", () => {
  const pass = state();
  pass.routes = [{ ...route, TTO: 1, curveType: "test", phaseOpenness: [] }];
  const ctx = { players: [], settings: { routeOpennessSettings: { curves: { test: [{ time: 0, openness: 5 }, { time: 1, openness: 95 }] } } } } as unknown as EngineContext;
  const plan = passPlayAnimationBuilder(game, ctx, options, pass, 4, complete);
  const atHalf = plan.meta!.receiverOpenness!.samples.find(sample => sample.time === .5)!.receivers[0];
  assert.equal(atHalf.actualOpenness, 50);
  assert.equal(atHalf.perceivedOpenness, null);
  assert.equal(atHalf.source, "curve");
});
