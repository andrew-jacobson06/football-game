import test from "node:test";
import assert from "node:assert/strict";
import { teamComparison } from "./teamComparison.js";
const games = [{ id: "g", home_team_id: "H", away_team_id: "A", home_score: 21, away_score: 10 }];
const row = (extra: Record<string, unknown>) => ({ game_id: "g", offense_team_id: "H", defense_team_id: "A", play_type: "Pass", yards: 0, ...extra });
const value = (result: ReturnType<typeof teamComparison>, label: string) => result.sections.flatMap(s => s.rows).find(r => r.label === label)!;
test("team/opponent comparison counts real snaps once and weights throw/line rates by samples", () => {
  const result = teamComparison("H", games, [
    row({ yards: 20, is_complete: 1, is_first_down: 1, down_before: 3, time_until_throw: 2, qb_pressures: 1, qb_hits: 1, ol_wins: 3, ol_losses: 1, dl_wins: 1, dl_losses: 3, lead_blocks: 1, play_length: 5 }),
    row({ yards: 0, is_complete: 0, result: "Incomplete", down_before: 4, time_until_throw: 4, play_length: 5 }),
    row({ yards: -5, is_sack: 1, qb_pressures: 1, qb_hits: 1, time_until_throw: null, play_length: 6 }),
    row({ play_type: "Clock Runoff", play_length: 30 }),
    row({ play_type: "Two Point", is_conversion: 1, yards: 2, is_touchdown: 1, play_length: 0, ol_wins: 100 }),
    row({ offense_team_id: "A", defense_team_id: "H", play_type: "Run", yards: 10, is_first_down: 1, dl_wins: 2, dl_losses: 1, ol_wins: 1, ol_losses: 2, play_length: 4 }),
  ]);
  assert.equal(value(result, "Net Passing Yards").team, "15");
  assert.equal(value(result, "Comp-Att").team, "1-2");
  assert.equal(value(result, "Sacks - Yards Lost").team, "1-5");
  assert.equal(value(result, "Pressures Allowed").team, "2");
  assert.equal(value(result, "QB Hits Allowed").team, "2");
  assert.equal(value(result, "Avg Time to Throw").team, "3.0 s");
  assert.equal(value(result, "OL Win Rate").team, "75.0%");
  assert.equal(value(result, "DL Won").team, "2");
  assert.equal(value(result, "OL Won").opponent, "1");
  assert.equal(value(result, "DL Won").opponent, "1");
  assert.equal(value(result, "Lead Blocks").team, "1");
  assert.equal(value(result, "Total Offensive Plays").team, "3");
  assert.equal(value(result, "Average Possession Time").team, "0:46");
  assert.equal(value(result, "Total Points").team, "21");
  assert.equal(value(result, "Total Points").opponent, "10");
  assert.equal(value(result, "3rd Down Efficiency").team, "1-1");
  assert.equal(value(result, "4th Down Efficiency").team, "0-1");
  assert.ok(result.sections.findIndex(s => s.title === "RUSHING") < result.sections.findIndex(s => s.title === "TRENCHES"));
  assert.equal(result.sections.findIndex(s => s.title === "OFFENSE"), result.sections.findIndex(s => s.title === "TRENCHES") + 1);
  assert.ok(!result.sections.some(s => /penalt/i.test(JSON.stringify(s))));
});
test("turnovers distinguish own fumble recoveries and historical unknown throw times", () => {
  const result = teamComparison("H", games, [
    row({ is_fumble: 1, is_complete: 1, actor: "QB", receiver: "WR", recoverer: "WR", fumble_lost: 1 }),
    row({ is_fumble: 1, is_complete: 1, receiver: "WR", recoverer: "DB" }),
    row({ offense_team_id: "A", defense_team_id: "H", result: "Interception" }),
  ]);
  assert.equal(value(result, "Fumbles-Lost").team, "2-1");
  assert.equal(value(result, "Turnover Ratio").team, "0");
  assert.equal(value(result, "Turnover Ratio").opponent, "0");
  assert.equal(value(result, "Avg Time to Throw").team, "—");
  assert.equal(value(teamComparison("H", [], []), "OL Win Rate").team, "0.0%");
});
