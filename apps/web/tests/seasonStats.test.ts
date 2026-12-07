import test from "node:test";
import assert from "node:assert/strict";
import { hasSeasonActivity, seasonStatField, seasonStatValue } from "../src/components/league/seasonStats.ts";
import { parsePlayerStats } from "../../api/src/services/playerStats.ts";

test("the Stats tab reads the compact receiving and passing sheet headers directly", () => {
  const row = { Player: "WR", Tgt: "12", Rec: "8", RecYds: "1,200", RecTD: "3", YAC: "220", Comp: "5", Att: "9", "Pass Yds": "100" };
  for (const [field, value] of [["Targets", 12], ["Receptions", 8], ["Receiving Yards", 1200], ["Receiving TD", 3],
    ["Yards After Catch", 220], ["Completions", 5], ["Passing Attempts", 9], ["Passing Yards", 100]] as const)
    assert.equal(seasonStatValue(row, [field]), value);
  assert.equal(seasonStatField(row, ["Receiving Yards"]), "1,200");
});

test("receiving eligibility comes from receiving activity, not rushing totals or position", () => {
  assert.equal(hasSeasonActivity({ Player: "Runner", Yards: 932, TD: 4, Fum: 1, "First Down": 36, Rec: 0, RecYds: 0 }, "receiving"), false);
  assert.equal(hasSeasonActivity({ Player: "QB", RecYds: 12 }, "receiving"), true);
  assert.equal(hasSeasonActivity({ Player: "Target", Tgt: 1, Rec: 0 }, "receiving"), true);
  assert.equal(hasSeasonActivity({ Player: "Runner", Yards: 932, Carries: 10 }, "passing"), false);
  assert.equal(hasSeasonActivity({ Player: "WR", Att: 1 }, "passing"), true);
  assert.equal(seasonStatValue({ "First Down": 36 }, ["Receiving First Downs", "Rec First Downs"]), 0);
});

test("canonical API rows and raw sheet rows produce the same descending yardage leaders", () => {
  const headers = ["Player", "Yards", "Tgt", "Rec", "RecYds", "RecTD", "YAC", "Comp", "Att", "Pass Yds"];
  const values = [["Runner", 932, 0, 0, 0, 0, 0, 0, 0, 0], ["Receiver", 0, 10, 8, 120, 2, 40, 0, 0, 0],
    ["QB", 5, 2, 2, 20, 0, 5, 12, 20, 230]];
  const raw = values.map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index]])));
  for (const rows of [raw, parsePlayerStats([headers, ...values])]) {
    const receiving = rows.filter((row) => hasSeasonActivity(row, "receiving"))
      .sort((a, b) => seasonStatValue(b, ["Receiving Yards"]) - seasonStatValue(a, ["Receiving Yards"]));
    assert.deepEqual(receiving.map((row) => row.Player), ["Receiver", "QB"]);
    assert.equal(seasonStatValue(receiving[0], ["Targets"]), 10);
    assert.equal(seasonStatValue(receiving[0], ["Receptions"]), 8);
    assert.equal(seasonStatValue(receiving[0], ["Receiving TD"]), 2);
  }
});

test("zero-valued raw aliases cannot hide populated canonical receiving totals", () => {
  const row = { Rec: "0", Tgt: "0", RecYds: "0", RecTD: "0", YAC: "0",
    Receptions: "5", Targets: "8", "Receiving Yards": "58", "Receiving TD": "1", "Yards After Catch": "12" };
  assert.equal(seasonStatValue(row, ["Receptions", "REC"]), 5);
  assert.equal(seasonStatValue(row, ["Receiving Yards", "Rec Yards", "RecYards"]), 58);
  assert.equal(seasonStatValue(row, ["Yards After Catch", "YAC"]), 12);
  assert.equal(hasSeasonActivity(row, "receiving"), true);
});

test("rushing thresholds resolve canonical, table and SQL names without losing plus signs", () => {
  for (const mark of [5, 10, 20, 30, 50]) {
    assert.equal(seasonStatValue({ [`Rush ${mark}+`]: 7 }, [`${mark}+`]), 7);
    assert.equal(seasonStatValue({ [`rushes_${mark}_plus`]: 3 }, [`Rush ${mark}+`]), 3);
    assert.equal(seasonStatValue({ [`${mark}+`]: 2 }, [`rush${mark}+`]), 2);
  }
});
test("yards per game derives each category from totals and games rather than stale rate cells", () => {
  const row = { GP: 4, "Passing Yards": 800, "Rushing Yards": 100, "Receiving Yards": 200,
    "Passing Yards Per Game": 0, "Rushing Yards Per Game": 0, "Receiving Yards Per Game": 0 };
  assert.equal(seasonStatValue(row, ["Passing Yards Per Game"]), 200);
  assert.equal(seasonStatValue(row, ["Rushing Yards Per Game"]), 25);
  assert.equal(seasonStatValue(row, ["Receiving Yards Per Game"]), 50);
  assert.equal(seasonStatValue({ "Games Played": 2, "Pass Yds": 300 }, ["Passing Yards Per Game"]), 150);
  assert.equal(seasonStatValue({ GP: 0, "Rushing Yards": 0 }, ["Rushing Yards Per Game"]), 0);
});
