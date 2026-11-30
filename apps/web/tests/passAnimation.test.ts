import { test } from "node:test";
import assert from "node:assert/strict";
import { passPlayAnimationBuilder, passRoutePosition } from "../src/components/league/gameplay/engine/passPlayAnimationBuilder.ts";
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
  assert.deepEqual(passRoutePosition(route, start, 40, 1, 1.75), { x: 16, yard: 52 });
  assert.deepEqual(passRoutePosition(route, start, 40, 1, 9), { x: 5, yard: 52 });
  assert.deepEqual(passRoutePosition(route, { x: 20, yard: 41 }, 40, -1, 1.75), { x: 16, yard: 28 });
});

test("zero-duration phases do not teleport; negative-depth screens stay behind LOS", () => {
  const flat = { ...route, routeType: "Flat", airYards: 0, opennessInputs: { phases: [windows[0], { phase: "Stem", start: .5, end: .5 }, { phase: "Break", start: .5, end: 1 }, { phase: "Sustain", start: 1, end: 2 }] } };
  const start = { x: 30, yard: 39 };
  assert.ok(Math.abs(passRoutePosition(flat, start, 40, 1, .5 - 1e-8).x - passRoutePosition(flat, start, 40, 1, .5).x) < 1e-5);
  assert.equal(passRoutePosition({ ...route, routeType: "WR Screen", airYards: -3 }, start, 40, 1, 9).yard, 37);
});

test("animation uses release time without game rolls, trails guards and leaves blockers still", t => {
  t.mock.method(Math, "random", () => { throw new Error("Animation consumed RNG"); });
  const plan = passPlayAnimationBuilder(game, context, options, state(), 4, complete);
  const running = plan.phases.slice(0, plan.phases.findIndex(phase => phase.caption?.includes("releases the pass")));
  assert.ok(Math.abs(running.reduce((sum, phase) => sum + phase.durationMs!, 0) - 4000) < 1e-8);
  const receiver = plan.players.find(player => player.name === "Wideout")!;
  const corner = plan.players.find(player => player.name === "Corner")!;
  assert.equal(running.at(-1)!.players!.find(move => move.playerId === receiver.id)!.yard, 52);
  assert.equal(running.at(-1)!.players!.find(move => move.playerId === corner.id)!.yard, 51.3);
  for (const name of ["Center", "Tackle", "Lineman", "Blocking back"]) {
    const id = plan.players.find(player => player.name === name)!.id;
    assert.ok(!plan.phases.some(phase => phase.players?.some(move => move.playerId === id)));
  }
  assert.equal(plan.initialFootballCarrierId, plan.players.find(player => player.name === "Center")!.id);
  assert.equal(plan.phases.at(-1)!.football!.carrierId, receiver.id);
});

test("early throw flies to the partial route position", () => {
  const plan = passPlayAnimationBuilder(game, context, options, state(), 1, complete);
  const receiver = plan.players.find(player => player.name === "Wideout")!;
  const expected = passRoutePosition(route, { x: receiver.x!, yard: receiver.yard! }, 40, 1, 1);
  const flight = plan.phases.find(phase => phase.football?.arcHeight === 32)!;
  assert.equal(flight.football!.yard, expected.yard);
  assert.equal(flight.football!.x, expected.x);
  assert.notEqual(expected.yard, 52);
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
