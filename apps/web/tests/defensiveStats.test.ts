import test from "node:test";
import assert from "node:assert/strict";
import type { PlayerGame } from "../src/api/client";
import { defensiveGameStats, defensiveSeasonStats, defensiveStatGroups, defensiveStatValue } from "../src/components/league/defensiveStats";
import { gameLogGroups, gameLogTotals } from "../src/components/league/gameLogStats";
import { careerStatGroups } from "../src/components/league/careerStatColumns";

test("every player gets all defensive groups; position changes priority rather than availability", () => {
  for (const position of ["DB", "LB", "DL", "QB", "RB", "WR", "TE", "OL", "", "DEF"]) {
    const log = gameLogGroups(position, "defense"), career = careerStatGroups(position, "defense");
    assert.equal(log.length, 4);
    assert.deepEqual(log.map(g => g.label), career.map(g => g.label.toUpperCase()));
    const fields = log.flatMap(g => g.columns.map(c => c.label));
    for (const field of ["TKL", "TFL", "SACK", "DEFL", "INT", "INT YDS", "INT TD", "FF", "FR", "FR YDS", "FR TD", "SAFE", "DL W", "DL L", "WIN%"]) assert.ok(fields.includes(field), `${position}: ${field}`);
    assert.equal(fields.includes("CMP"), false);
  }
  assert.equal(defensiveStatGroups("DB")[0].label, "Pass Defense");
  assert.equal(defensiveStatGroups("LB")[0].label, "Tackling & Pass Rush");
  assert.equal(defensiveStatGroups("DL")[0].label, "Defensive Line");
});
test("defensive game totals retain every field and calculate a weighted line win percentage", () => {
  const game = (wins: number, losses: number) => ({ defense: { dlWins: wins, dlLosses: losses, dlAttempts: wins + losses, tackles: 4, tacklesForLoss: 1, sacks: 1.5, deflections: 3, interceptions: 1, forcedFumbles: 1, fumbleRecoveries: 1, fumbleReturnYards: 6, fumbleReturnTouchdowns: 1, interceptionReturnYards: 20, interceptionReturnTouchdowns: 1, safetiesForced: 1 } }) as PlayerGame;
  const total = gameLogTotals([game(1, 1), game(9, 1)]);
  const values = defensiveGameStats(total);
  assert.equal(values.defensive_sacks, 3);
  assert.equal(values.deflections, 6);
  assert.equal(values.interception_return_yards, 40);
  assert.equal(values.fumble_return_touchdowns, 2);
  assert.equal(defensiveStatValue(values, "dl_win_percentage"), 10 / 12 * 100);
  const career = careerStatGroups("DL", "defense").flatMap(g => g.columns);
  assert.equal(career.find(c => c.label === "WIN%")!.value({ gamesPlayed: 2, stats: values }), 10 / 12 * 100);
  const legacy = game(3, 1); delete (legacy.defense as Partial<PlayerGame["defense"]>).dlLosses;
  assert.equal(defensiveGameStats(legacy).dl_losses, 1);
  const mixed = defensiveGameStats(gameLogTotals([legacy, game(9, 1)]));
  assert.equal(mixed.dl_losses, 2);
  assert.equal(defensiveStatValue(mixed, "dl_win_percentage"), 12 / 14 * 100);
  assert.equal(defensiveStatValue({}, "dl_win_percentage"), 0);
});
test("overview maps defensive fields without reading offensive picks, sack yards or fumbles", () => {
  const values = defensiveSeasonStats({ Sacks: "2.5", Sacked: "9", Interceptions: "3", "Interceptions Thrown": "88", "Forced Fumbles": "2", "Receiving Fumbles": "99", "Fum Ret yds": "10", "DL W": "7", "DL L": "3" });
  assert.equal(values.defensive_sacks, 2.5);
  assert.equal(values.defensive_interceptions, 3);
  assert.equal(values.forced_fumbles, 2);
  assert.equal(values.fumble_return_yards, 10);
  assert.equal(defensiveStatValue(values, "dl_win_percentage"), 70);
});
test("coverage and pressure columns share the same values in game logs and career tables", () => {
  const game = { defense: { qbHits: 2, blitzes: 3, targetsAgainst: 5, completionsAgainst: 2, yardsAgainst: 30 } } as PlayerGame;
  const stats = defensiveGameStats(game);
  const career = careerStatGroups("DB", "defense").flatMap(g => g.columns);
  const log = gameLogGroups("DB", "defense").flatMap(g => g.columns);
  for (const [label, value] of [["QB HITS", 2], ["BLITZ", 3], ["TGTS AG", 5], ["CMP AG", 2], ["YDS AG", 30]] as const) {
    assert.equal(career.find(c => c.label === label)!.value({ gamesPlayed: 1, stats }), value);
    assert.equal(log.find(c => c.label === label)!.value(game), value);
  }
});
