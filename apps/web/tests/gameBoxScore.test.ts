import test from "node:test";
import assert from "node:assert/strict";
import { calcStats, gamePassFacts } from "../src/components/league/gameBoxScore";
const pass = { possession: "Home", playtype: "Pass", player: "QB", receiver: "WR", tackler: "Corner", yards: 0, result: "Incomplete", defenseresult: "Deflection", isComplete: false };

test("live deflections credit the defender and team without awarding a tackle or completion", () => {
  const stats = calcStats([pass, { ...pass, result: "TO on Downs", down: 4 }]);
  assert.equal(stats.def.find(p => p.playername === "Corner")!.deflections, 2);
  assert.equal(stats.def.reduce((n, p) => n + (p.deflections ?? 0), 0), 2);
  assert.equal(stats.def[0].team, "Away");
  assert.equal(stats.def[0].tackles ?? 0, 0);
  assert.equal(stats.def[0].tfl ?? 0, 0);
  assert.equal(stats.def[0].sacks ?? 0, 0);
  assert.equal(stats.pass[0].attempts, 2);
  assert.equal(stats.pass[0].completions ?? 0, 0);
  assert.equal(stats.recs[0].targets, 2);
  assert.equal(stats.recs[0].receptions ?? 0, 0);
});
test("legacy casing, missing completion flags and deflection flags remain incompletions", () => {
  const rows = [
    { Possession: "Away", PlayType: "Pass", Player: "QB", Receiver: "WR", Tackler: "Home DB", Yards: 0, Result: "TO on Downs", DefenseResult: "Deflection" },
    { ...pass, isDeflected: "TRUE", defenseresult: "", isComplete: true },
  ];
  for (const row of rows) {
    assert.equal(gamePassFacts(row).isDeflection, true);
    assert.equal(gamePassFacts(row).isComplete, false);
  }
  const stats = calcStats(rows);
  assert.equal(stats.def.find(p => p.playername === "Home DB")!.team, "Home");
  assert.equal(stats.def.find(p => p.playername === "Home DB")!.deflections, 1);
});
test("ordinary tackles and interceptions retain credit while conversions add no normal stats", () => {
  const stats = calcStats([
    { ...pass, result: "Complete", defenseresult: "", isComplete: true, yards: 12 },
    { ...pass, result: "Interception", defenseresult: "Interception", recoveredby: "Safety", tackler: "Safety" },
    { ...pass, time: "2pt", playtype: "Two Point", isConversion: true },
  ]);
  assert.equal(stats.def.find(p => p.playername === "Corner")!.tackles, 1);
  assert.equal(stats.def.find(p => p.playername === "Safety")!.ints, 1);
  assert.equal(stats.def.find(p => p.playername === "Safety")!.tackles ?? 0, 0);
  assert.equal(stats.pass[0].attempts, 2);
  assert.equal(stats.pass[0].completions, 1);
  assert.equal(stats.pass[0].yards, 12);
  assert.equal(stats.pass[0].ints, 1);
});
test("pressures, hits, blitzes and coverage stats follow recorded roles rather than the tackler", () => {
  const tracking = { qbPressures: 1, qbHits: 1, qbHitBy: "Hitman", blitz: true, blitzBy: "Blitzer", coveringDefender: "Guard" };
  const stats = calcStats([
    { ...pass, ...tracking, result: "Normal", defenseresult: "", isComplete: true, yards: 15, tackler: "Other Tackler" },
    { ...pass, ...tracking, qbPressures: 0, qbHits: 0, tackler: "Guard" },
    { ...pass, playtype: "Run", receiver: "", result: "Normal", defenseresult: "", qbPressures: 1, yards: 5 },
    { ...pass, receiver: "", result: "Sack", defenseresult: "Sack", isSack: true, yards: -5, qbPressures: 1, qbHits: 1, qbHitBy: "Hitman", tackler: "Hitman" },
    { ...pass, ...tracking, isConversion: true, time: "2pt" },
  ]);
  assert.equal(stats.pass[0].qbPressures, 3);
  assert.equal(stats.pass[0].qbHitsTaken, 2);
  assert.equal(stats.pass[0].attempts, 2);
  assert.equal(stats.def.find(p => p.playername === "Hitman")!.qbHits, 2);
  assert.equal(stats.def.find(p => p.playername === "Blitzer")!.blitzes, 2);
  const guard = stats.def.find(p => p.playername === "Guard")!;
  assert.equal(guard.targetsAgainst, 2); assert.equal(guard.completionsAgainst, 1); assert.equal(guard.yardsAgainst, 15);
  assert.equal(stats.def.find(p => p.playername === "Other Tackler")!.targetsAgainst ?? 0, 0);
});
