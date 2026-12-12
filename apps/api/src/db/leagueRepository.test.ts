import { PlayAdministration } from "./playAdministration.js";
import { ConfigurationAdministration } from "./configurationAdministration.js";
import test from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "./connection.js";
import { migrateDatabase, loadMigrations } from "./migrations.js";
import { LeagueRepository } from "./leagueRepository.js";
import { closeRuntimeDatabase } from "./runtime.js";
import { createApp } from "../app.js";
const league = "36c6e53f-7be2-5a94-84a8-0df871aae9fd";
function fixture(t: { after: (fn: () => void) => void }, file = false, through?: number) {
  const directory = mkdtempSync(path.join(tmpdir(), "football-repository-"));
  const filename = path.join(directory, "test.sqlite");
  const db = openDatabase({ filename: file ? filename : ":memory:" });
  t.after(() => {
    closeRuntimeDatabase();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  migrateDatabase(db, through ? loadMigrations().slice(0, through) : undefined);
  db.prepare("INSERT INTO leagues(id,name) VALUES(?,?)").run(league, "AFL");
  for (const f of [
    "01-divisions.sql",
    "02-teams.sql",
    "03-settings-versions.sql",
    "04-configuration-tables.sql",
  ])
    db.exec(
      readFileSync(
        new URL(`../../../../docs/imports/core/${f}`, import.meta.url),
        "utf8",
      ),
    );
  const repo = new LeagueRepository(db),
    version = (db.prepare("SELECT id FROM settings_versions").get() as any).id;
  repo.insert("seasons", {
    id: "s",
    league_id: league,
    season_number: 1,
    display_name: "Season 1",
    status: "regular",
    current_stage: "regular",
    current_week: 1,
    settings_version_id: version,
  });
  db.exec(
    readFileSync(
      new URL(
        "../../../../docs/imports/remaining/19-normalized-route-settings.sql",
        import.meta.url,
      ),
      "utf8",
    ).replaceAll("97808f43-a0d5-5251-bf8d-fae1643c8258", "s"),
  );
  const teams = db
    .prepare("SELECT id FROM teams ORDER BY legacy_team_id")
    .all() as any[];
  const east = (
      db.prepare("SELECT id FROM divisions WHERE name='East'").get() as any
    ).id,
    west = (
      db.prepare("SELECT id FROM divisions WHERE name='West'").get() as any
    ).id;
  for (let i = 0; i < teams.length; i++)
    repo.insert("team_seasons", {
      id: `ts${i}`,
      team_id: teams[i].id,
      season_id: "s",
      division_id: i < 5 ? east : west,
      abbreviation: `T${i}`,
      nickname: `Team ${i}`,
      primary_color: "#f00",
    });
  for (const [i, name] of ["QB", "Receiver", "Defender", "Blocker"].entries()) {
    repo.insert("players", {
      id: `p${i}`,
      league_id: league,
      display_name: name,
    });
    repo.insert("player_season_ratings", {
      id: `rating${i}`,
      season_id: "s",
      player_id: `p${i}`,
      version: 1,
      offense_position: i === 0 ? "QB" : "WR",
      defense_position: "DB",
      accuracy: 80,
      speed: 70,
    });
    repo.insert("player_team_assignments", {
      id: `a${i}`,
      season_id: "s",
      player_id: `p${i}`,
      team_id: teams[i === 2 ? 1 : 0].id,
      effective_from: "2020-01-01",
      status: "active",
    });
  }
  repo.insert("games", {
    id: "g",
    season_id: "s",
    legacy_game_number: 1,
    stage: "regular",
    regular_week: 1,
    home_team_id: teams[0].id,
    away_team_id: teams[1].id,
    status: "scheduled",
  });
  repo.insert("game_state", { game_id: "g", phase: "awaiting_toss" });
  return { repo, db, filename, teams, version };
}
function play(id: string, extra: Record<string, unknown> = {}) {
  return {
    gameid: 1,
    playid: id,
    time: 900,
    qtr: 1,
    possession: "Home",
    down: 1,
    distance: 10,
    ballon: 25,
    playtype: "Pass",
    player: "QB",
    receiver: "Receiver",
    yards: 15,
    result: "Normal",
    description: "15-yard completion",
    tackler: "Defender",
    isComplete: true,
    isSack: false,
    newdown: 1,
    newdist: 10,
    newballon: 40,
    drivestart: 25,
    homescore: 0,
    awayscore: 0,
    airyards: 10,
    yac: 5,
    lineMatchups: [
      {
        slot: "C",
        offensePlayer: "Blocker",
        defensePlayer: "Defender",
        winner: "OL",
      },
    ],
    ...extra,
  };
}
const snapshot = {
  gameId: 1,
  quarter: 1,
  time: 890,
  down: 1,
  distance: 10,
  ballOn: 40,
  homeScore: 0,
  awayScore: 0,
  possession: "Home",
  driveStart: 25,
};
test("native reads use current assignments, latest rating versions, normalized routes and configuration JSON", (t) => {
  const { repo, db, teams } = fixture(t);
  assert.equal(repo.players().length, 4);
  assert.equal(repo.players()[0].Team, "T0");
  db.prepare(
    "UPDATE player_team_assignments SET team_id=? WHERE player_id=?",
  ).run(teams[1].id, "p1");
  assert.equal(repo.players().find((p) => p.Name === "Receiver")!.Team, "T1");
  repo.insert("player_season_ratings", {
    id: "new",
    season_id: "s",
    player_id: "p1",
    version: 2,
    speed: 99,
  });
  assert.equal(repo.players().find((p) => p.Name === "Receiver")!.Speed, 99);
  const settings = repo.frontendSettings();
  assert.equal(settings.routeTypeAirYards[0].minAirYards, -3);
  assert.ok(settings.routesByDepth.Quick.includes("WR Screen"));
  assert.equal(
    settings.routeOpennessSettings.routeTree.Screen.curveType,
    "Quick",
  );
  assert.equal(settings.accuracyModifiers.length, 5);
  assert.equal(settings.yacBasis.length, 7);
  db.prepare(
    "UPDATE route_depths SET min_air_yards=-5 WHERE display_name='Quick'",
  ).run();
  assert.equal(repo.frontendSettings().routeTypeAirYards[0].minAirYards, -5);
  db.exec(
    "UPDATE configuration_tables SET values_json=json_set(values_json,'$.data[0].multiplier',0.25) WHERE table_key='pick_accuracy_multipliers'",
  );
  assert.equal(
    repo.frontendSettings().pickAccuracyMultipliers[0].multiplier,
    0.25,
  );
});
test("a completed pass atomically persists every history field, state and game/player/team statistics; retries do not rewind", (t) => {
  const { repo, db } = fixture(t);
  const p = play("play1", {
    defensepredicted: "Pass",
    predictioncorrect: true,
    olWins: 1,
    olLosses: 0,
    dlWins: 0,
    dlLosses: 1,
    runlog: ["test"],
    fatigueRecovery: { Receiver: 2 },
    stopReason: "Tackle",
  });
  const saved = repo.savePlayAndGame(
    {
      expectedVersion: 0,
      play: p,
      game: { ...snapshot, quarter: "FINAL", homeScore: 7 },
    },
    "1",
  );
  assert.equal(saved.version, 1);
  const history = repo.history("1")[0];
  assert.equal(history.receiver, "Receiver");
  assert.equal(history.isComplete, true);
  assert.equal(history.YAC, 5);
  assert.equal(history.stopReason, "Tackle");
  assert.deepEqual(JSON.parse(history.runlog), ["test"]);
  assert.equal(repo.games()[0].HomeScore, 7);
  assert.equal(
    repo.playerStats().find((p) => p.Player === "Receiver")!["Receiving Yards"],
    "15",
  );
  assert.equal(
    repo.playerStats().find((p) => p.Player === "Blocker")!["OL W"],
    "1",
  );
  assert.equal(repo.playerGames("Receiver", "T0")[0].receiving.yac, 5);
  assert.equal(
    repo.defenseStats().find((t) => t.team === "T1")!.passingYardsAllowed,
    15,
  );
  assert.equal(
    repo.savePlayAndGame(
      { expectedVersion: 0, play: p, game: { ...snapshot, homeScore: 0 } },
      "1",
    ).duplicate,
    true,
  );
  assert.equal(repo.games()[0].HomeScore, 7);
  assert.equal(
    (db.prepare("SELECT count(*) AS n FROM plays").get() as any).n,
    1,
  );
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});
test("unknown players, stale versions and invalid game payloads roll back the complete save", (t) => {
  const { repo, db } = fixture(t);
  assert.throws(
    () =>
      repo.savePlayAndGame(
        { play: play("bad", { receiver: "Unknown" }), game: snapshot },
        "1",
      ),
    /Unknown/,
  );
  assert.equal(repo.history("1").length, 0);
  assert.equal(repo.games()[0].StateVersion, 0);
  assert.throws(
    () =>
      repo.savePlayAndGame(
        { expectedVersion: 9, play: play("stale"), game: snapshot },
        "1",
      ),
    /Game changed/,
  );
  assert.throws(
    () =>
      repo.savePlayAndGame(
        { play: play("wrong", { gameid: 2 }), game: snapshot },
        "1",
      ),
    /different game/,
  );
  assert.equal(
    (db.prepare("SELECT version FROM game_state").get() as any).version,
    0,
  );
});
test("sacks, interceptions, deflections and post-catch fumbles retain definitive flags and player credit", (t) => {
  const { repo, db } = fixture(t);
  repo.savePlayAndGame(
    {
      play: play("sack", {
        yards: -5,
        result: "Sack",
        isComplete: false,
        isSack: true,
        receiver: "",
        newballon: 20,
      }),
      game: snapshot,
    },
    "1",
  );
  repo.savePlayAndGame(
    {
      play: play("pick", {
        yards: 0,
        result: "Interception",
        defenseresult: "Interception",
        isComplete: false,
        turnover: true,
        recoveredby: "Defender",
      }),
      game: snapshot,
    },
    "1",
  );
  repo.savePlayAndGame(
    {
      play: play("deflect", {
        yards: 0,
        result: "Incomplete",
        defenseresult: "Deflection",
        isComplete: false,
      }),
      game: snapshot,
    },
    "1",
  );
  repo.savePlayAndGame(
    {
      play: play("fum", {
        result: "Fumble",
        defenseresult: "Fumble",
        turnover: true,
        recoveredby: "Defender",
      }),
      game: { ...snapshot, quarter: "FINAL" },
    },
    "1",
  );
  const defender = repo.playerStats().find((p) => p.Player === "Defender")!;
  assert.equal(defender.Sacks, "1");
  assert.equal(defender.Interceptions, "1");
  assert.equal(defender["Passes Defended"], "1");
  assert.equal(defender["Fumble Recoveries"], "1");
  const qb = repo.playerStats().find((p) => p.Player === "QB")!;
  assert.equal(qb.Sacked, "1");
  assert.equal(qb["Passing Attempts"], "3");
  assert.equal(qb.Completions, "1");
  assert.equal(repo.history("1")[3].isComplete, true);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});
test("team-only timeouts and spikes save without inventing a player; overtime survives reload", (t) => {
  const { repo } = fixture(t);
  repo.savePlayAndGame(
    {
      play: play("timeout", {
        playtype: "Timeout",
        player: "Home",
        receiver: "",
        tackler: "",
        isComplete: false,
        yards: 0,
        lineMatchups: [],
      }),
      game: {
        ...snapshot,
        quarter: 5,
        overtime: {
          period: 1,
          phase: "playing",
          firstPossession: "Away",
          completed: ["Home"],
        },
      },
    },
    "1",
  );
  assert.deepEqual(repo.games()[0].Overtime, {
    period: 1,
    phase: "playing",
    firstPossession: "Away",
    completed: ["Home"],
  });
  assert.equal(repo.history("1")[0].player, "Home");
});
test("preference changes, playoff seeds and advancement are transactional and winners populate scheduled rounds", async (t) => {
  const { repo, db } = fixture(t);
  db.prepare(
    "INSERT INTO app_preferences VALUES('Visual_Mode','\"Dark\"',datetime('now'))",
  ).run();
  await repo.writeUpdates([
    { range: "GamePlaySettings!B2", values: [["Light"]] },
  ]);
  assert.equal(repo.table("GamePlaySettings")[1][1], "Light");
  await repo.writeUpdates([
    {
      range: "'Playoff Bracket'!C2:C7",
      values: [["T0"], ["T1"], ["T2"], ["T5"], ["T6"], ["T7"]],
    },
    { range: "Season!B2", values: [["Divisionals"]] },
  ]);
  assert.equal(repo.season().current_stage, "Divisionals");
  const first = repo.games().find((g) => g.GameId === 66)!;
  assert.equal(first.Home, "T1");
  assert.equal(first.Away, "T2");
  assert.equal(first.Qtr, "PREGAME");
  repo.savePlayAndGame(
    {
      game: {
        gameId: 66,
        quarter: "FINAL",
        homeScore: 14,
        awayScore: 7,
        time: 0,
      },
    },
    "66",
  );
  assert.equal(repo.games().find((g) => g.GameId === 68)!.Away, "T1");
  assert.equal(repo.games().find((g) => g.GameId === 70)!.NeutralSite, true);
});
test("all public reads and preferences work through HTTP with no Google credentials", async (t) => {
  const { filename, db } = fixture(t, true);
  db.exec("UPDATE player_season_ratings SET leg_strength=94,kick_accuracy=98,clutch=99 WHERE player_id='p0'");
  const before = process.env.DATABASE_PATH;
  process.env.DATABASE_PATH = filename;
  t.after(() => {
    if (before === undefined) delete process.env.DATABASE_PATH;
    else process.env.DATABASE_PATH = before;
  });
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as any).port}/api`;
  for (const endpoint of [
    "health",
    "players",
    "player-traits",
    "teams",
    "games",
    "standings",
    "player-stats",
    "team-defense-stats",
    "articles",
    "season",
    "gameplay-settings",
    "frontend-settings",
    "awards",
    "playoff-bracket",
    "teams/T0/players",
    "players/Receiver/games",
    "games/1/state",
    "games/1/play-history",
    "game-state",
  ]) {
    const response = await fetch(`${base}/${endpoint}`);
    assert.equal(
      response.status,
      200,
      `${endpoint}: ${await response.clone().text()}`,
    );
  }
  const traits = await (await fetch(`${base}/player-traits`)).json();
  const qb = traits.players.find((p: any) => p.name === "QB");
  assert.deepEqual([qb.legStrength,qb.kickAccuracy,qb.clutch],[94,98,99]);
  const settings = await (await fetch(`${base}/frontend-settings`)).json();
  assert.equal(settings.kicking.rules.extraPointDistance,27);
  const old = await fetch(`${base}/plays`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(old.status, 410);
});
test("125 real ranked ballots use stored award weights, persist results and cannot be voted twice", (t) => {
  const { repo, db, version } = fixture(t);
  repo.insert("award_definitions", {
    id: "mvp",
    code: "MVP",
    display_name: "MVP",
    nominee_count: 8,
    eligibility_json: "{}",
    sort_order: 0,
  });
  const names = [
    "QB",
    "Receiver",
    "Defender",
    "Blocker",
    "Five",
    "Six",
    "Seven",
    "Eight",
  ];
  names.forEach((name, i) => {
    if (i >= 4)
      repo.insert("players", {
        id: `p${i}`,
        league_id: league,
        display_name: name,
      });
    repo.insert("award_nominations", {
      id: `n${i}`,
      season_id: "s",
      award_id: "mvp",
      player_id: `p${i}`,
      nomination_order: i + 1,
      selection_source: "test",
    });
    repo.insert("award_weights", {
      award_id: "mvp",
      settings_version_id: version,
      place: i + 1,
      points: 10 - i,
    });
  });
  repo.insert("award_vote_runs", {
    id: "vote",
    season_id: "s",
    award_id: "mvp",
    settings_version_id: version,
    status: "not_started",
  });
  const original = repo.awardsRows();
  repo.saveBallots(
    "MVP",
    Array.from({ length: 125 }, () => names),
    original,
  );
  const winner = repo.one("SELECT * FROM award_results WHERE is_winner=1")!;
  assert.equal(winner.nomination_id, "n0");
  assert.equal(winner.total_points, 1250);
  assert.equal(repo.awardsRows()[2][2], 125);
  assert.equal(repo.awardsRows()[2][10], 1250);
  assert.equal(repo.one("SELECT count(*) AS n FROM ballot_rankings")!.n, 1000);
  assert.throws(
    () =>
      repo.saveBallots(
        "MVP",
        Array.from({ length: 125 }, () => names),
        repo.awardsRows(),
      ),
    /already exist/,
  );
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});
test("season selection cannot leak a different league and newer seasons remain isolated", (t) => {
  const { repo, db } = fixture(t);
  repo.insert("seasons", {
    id: "s2",
    league_id: league,
    season_number: 2,
    display_name: "Season 2",
    current_week: 1,
  });
  assert.equal(repo.season().id, "s2");
  assert.equal(repo.games().length, 0);
  assert.equal(repo.playerStats().length, 0);
  const before = process.env.SEASON_ID;
  process.env.SEASON_ID = "s";
  try {
    assert.equal(repo.games().length, 1);
  } finally {
    if (before === undefined) delete process.env.SEASON_ID;
    else process.env.SEASON_ID = before;
  }
  db.prepare("INSERT INTO leagues(id,name) VALUES('other','Other')").run();
  repo.insert("seasons", {
    id: "os",
    league_id: "other",
    season_number: 1,
    display_name: "Other Season",
  });
  assert.throws(() => repo.season(), /Multiple leagues/);
});

test('pass facts save to dedicated columns and link the covering DB independently of the tackler',t=>{
  const {repo,db}=fixture(t);
  repo.insert('players',{id:'tackler',league_id:league,display_name:'Different Tackler'});
  const p=play('tracked',{tackler:'Different Tackler',blitz:true,blitzBy:'Defender',qbPressures:1,qbHits:1,qbHitBy:'Defender',timeToThrow:2.675,timeUntilThrow:1.375,coveringDefender:'Defender',playLength:10});
  repo.savePlayAndGame({play:p,game:snapshot},'1');
  const row=repo.one("SELECT * FROM plays WHERE id='tracked'")!;
  assert.equal(row.blitz,1);assert.equal(row.blitz_by,'Defender');assert.equal(row.qb_pressures,1);assert.equal(row.qb_hits,1);assert.equal(row.qb_hit_by,'Defender');assert.equal(row.time_to_throw,2.675);assert.equal(row.time_until_throw,1.375);assert.equal(row.covering_defender,'Defender');assert.equal(row.play_length,10);
  const reloaded=repo.history('1')[0];assert.equal(reloaded.coveringDefender,'Defender');assert.equal(reloaded.tackler,'Different Tackler');assert.equal(reloaded.timeUntilThrow,1.375);assert.equal(reloaded.playLength,10);
  assert.equal(repo.one("SELECT player_id FROM play_participants WHERE play_id='tracked' AND role='covering_defender'")!.player_id,'p2');
  assert.equal(repo.one("SELECT possession_seconds FROM team_game_stats WHERE game_id='g' AND team_id=(SELECT home_team_id FROM games WHERE id='g')")!.possession_seconds,10);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
});
test('clock length crosses quarters and belongs to the pre-play possession, including turnovers',t=>{
  const {repo}=fixture(t);
  repo.savePlayAndGame({play:play('boundary',{qtr:1,time:3,result:'Interception',isComplete:false,turnover:true,recoveredby:'Defender'}),game:{...snapshot,quarter:2,time:900,possession:'Away'}},'1');
  assert.equal(repo.history('1')[0].playLength,3);
  const rows=repo.all('SELECT * FROM team_game_stats');assert.equal(rows.find(r=>r.team_id===repo.game('1').home_team_id)!.possession_seconds,3);assert.equal(rows.find(r=>r.team_id===repo.game('1').away_team_id)!.possession_seconds,0);
});
test('unknown old tracking remains NULL; invalid names, durations and tracking flags roll back',t=>{
  const {repo}=fixture(t);
  repo.savePlayAndGame({play:play('legacy')},'1');
  const old=repo.history('1')[0];assert.equal(old.blitz,null);assert.equal(old.qbHits,null);assert.equal(old.timeToThrow,null);assert.equal(old.playLength,null);
  assert.equal(repo.one('SELECT possession_seconds FROM team_game_stats WHERE team_id=(SELECT home_team_id FROM games WHERE id=\'g\')')!.possession_seconds,null);
  for(const [id,extra] of [['bad-name',{coveringDefender:'Not a real player'}],['bad-flag',{qbHits:3}],['bad-time',{timeUntilThrow:-1}],['bad-length',{playLength:2}]] as const)
    assert.throws(()=>repo.savePlayAndGame({play:play(id,extra),game:snapshot},'1'));
  assert.equal(repo.history('1').length,1);assert.equal(repo.games()[0].StateVersion,1);
});

test("pass-tracking stats credit the QB, hitter, blitzer and covering defender separately", t => {
  const { repo } = fixture(t);
  for (const [id, name] of [["hit", "Hit Guy"], ["blitz", "Blitz Guy"], ["tackle", "Different Tackler"]]) repo.insert("players", { id, league_id: league, display_name: name });
  const save = (id: string, data: Record<string, unknown>, final = false) => repo.savePlayAndGame({ play: play(id, data), game: final ? { ...snapshot, quarter: "FINAL" } : snapshot }, "1");
  save("tracked-catch", { qbPressures: 1, qbHits: 1, qbHitBy: "Hit Guy", blitz: true, blitzBy: "Blitz Guy", coveringDefender: "Defender", tackler: "Different Tackler" });
  save("blocked-blitz", { qbPressures: 0, qbHits: 0, qbHitBy: null, blitz: true, blitzBy: "Blitz Guy", coveringDefender: "Defender", tackler: "Defender", result: "Incomplete", defenseresult: "Deflection", isComplete: false, yards: 0 });
  save("tracked-sack", { qbPressures: 1, qbHits: 1, qbHitBy: "Hit Guy", blitz: false, receiver: "", coveringDefender: null, result: "Sack", isSack: true, isComplete: false, yards: -5, tackler: "Hit Guy" });
  save("pressured-scramble", { qbPressures: 1, qbHits: 0, blitz: false, playtype: "Run", receiver: "", coveringDefender: null, yards: 5, isComplete: false });
  save("unknown-guard", { qbPressures: 0, qbHits: 0, blitz: false, coveringDefender: null, tackler: "Different Tackler", yards: 7 }, true);
  const stats = repo.playerStats();
  const qb = stats.find(p => p.Player === "QB")!;
  assert.equal(qb["QB Pressures Taken"], "3"); assert.equal(qb["QB Hits Taken"], "2");
  const guard = stats.find(p => p.Player === "Defender")!;
  assert.equal(guard["Targets Against"], "2"); assert.equal(guard["Completions Against"], "1"); assert.equal(guard["Yards Against"], "15");
  assert.equal(guard["Passes Defended"], "1");
  assert.equal(stats.find(p => p.Player === "Hit Guy")!["QB Hits"], "2");
  assert.equal(stats.find(p => p.Player === "Blitz Guy")!.Blitzes, "2");
  assert.equal(stats.find(p => p.Player === "Different Tackler")!["Targets Against"], "0");
  assert.equal(repo.playerGames("QB", "")[0].passing.pressures, 3);
  assert.equal(repo.playerGames("Defender", "")[0].defense.yardsAgainst, 15);
  assert.equal(repo.playerCareer("QB").career.stats.qb_pressures_taken, 3);
  assert.equal(repo.one("SELECT qb_hits FROM player_season_stats WHERE player_id='hit' AND scope='regular'")!.qb_hits, 2);
});
test("tracking migration backfills existing summaries from observed roles without changing old totals", t => {
  const { repo, db, teams } = fixture(t, false, 8);
  const home = teams[0].id, away = teams[1].id;
  for (const [sequence, id, complete, conversion] of [[1,"catch",1,0],[2,"blocked",0,0],[3,"conversion",1,1]] as const) {
    repo.insert("plays", { id, game_id: "g", sequence, period_before: 1, offense_team_id: home, defense_team_id: away,
      play_type: "Pass", yards: complete ? 15 : 0, is_complete: complete, is_sack: 0, qb_pressures: complete, qb_hits: complete, blitz: 1, is_conversion: conversion,
      qb_hit_by: "Defender", blitz_by: "Defender", covering_defender: "Defender" });
    for (const [player, team, role] of [["p0",home,"passer"],["p1",home,"target"],["p2",away,"covering_defender"],["p2",away,"qb_hitter"],["p2",away,"blitz_rusher"]]) repo.insert("play_participants", { id: `${id}-${role}`, play_id: id, player_id: player, team_id: team, role });
  }
  for (const [player, team] of [["p0",home],["p2",away]]) repo.insert("player_game_stats", { player_id: player, game_id: "g", team_id: team, passing_yards: 123, deflections: 4, metric_availability_json: "{}", calculation_version: "import" });
  migrateDatabase(db);
  const qb = repo.one("SELECT * FROM player_game_stats WHERE player_id='p0'")!;
  assert.equal(qb.qb_pressures_taken, 1); assert.equal(qb.qb_hits_taken, 1); assert.equal(qb.passing_yards, 123);
  const guard = repo.one("SELECT * FROM player_game_stats WHERE player_id='p2'")!;
  assert.equal(guard.qb_hits, 1); assert.equal(guard.blitzes, 2); assert.equal(guard.targets_against, 2); assert.equal(guard.completions_against, 1); assert.equal(guard.yards_against, 15); assert.equal(guard.deflections, 4);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test('engine Yes fumble turnovers credit the recoverer to defense without cloning their receiving stats', t => {
  const { repo, teams } = fixture(t);
  // Defender catches a pass for their own team before recovering an opponent's fumble.
  repo.savePlayAndGame({ play: play('defender-catch', { possession: 'Away', player: 'Defender', receiver: 'Defender', tackler: 'Receiver', yards: 75, lineMatchups: [] }), game: snapshot }, '1');
  repo.savePlayAndGame({ play: play('lost-fumble', { result: 'Fumble', turnover: 'Yes', recoveredby: 'Defender' }), game: { ...snapshot, quarter: 'FINAL' } }, '1');
  const facts = repo.one("SELECT fumble_lost,is_turnover,turnover_type FROM plays WHERE id='lost-fumble'")!;
  assert.deepEqual(facts, { fumble_lost: 1, is_turnover: 1, turnover_type: 'fumble' });
  assert.equal(repo.one("SELECT team_id FROM play_participants WHERE play_id='lost-fumble' AND role='recoverer'")!.team_id, teams[1].id);
  const rows = repo.all("SELECT * FROM player_game_stats WHERE game_id='g' AND player_id='p2'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].receiving_yards, 75);
  assert.equal(repo.playerCareer('Defender').career.stats.receiving_yards, 75);
  assert.equal(repo.playerStats().find(p => p.Player === 'Defender')!['Receiving Yards'], '75');
});

test('offensive fumble recovery on fourth down remains on offense and records turnover on downs, not a lost fumble', t => {
  const { repo, teams } = fixture(t);
  repo.savePlayAndGame({ play: play('own-recovery', { down: 4, distance: 20, yards: 5, result: 'Fumble', turnover: 'Yes', recoveredby: 'Receiver' }), game: snapshot }, '1');
  assert.equal(repo.one("SELECT team_id FROM play_participants WHERE role='recoverer'")!.team_id, teams[0].id);
  const row = repo.one("SELECT fumble_lost,is_turnover,turnover_type FROM plays WHERE id='own-recovery'")!;
  assert.deepEqual(row, { fumble_lost: 0, is_turnover: 1, turnover_type: 'downs' });
});

test('fumble repair removes only the phantom summary, preserves historical stats and is repeatable', t => {
  const { repo, db, teams } = fixture(t);
  repo.savePlayAndGame({ play: play('real-catch', { possession: 'Away', player: 'Defender', receiver: 'Defender', tackler: 'Receiver', yards: 75, lineMatchups: [] }), game: snapshot }, '1');
  repo.savePlayAndGame({ play: play('broken-fumble', { result: 'Fumble', turnover: 'Yes', recoveredby: 'Defender' }), game: { ...snapshot, quarter: 'FINAL' } }, '1');
  // Reproduce the old Yes-parsing defect and the duplicated whole-game row.
  db.prepare("UPDATE play_participants SET team_id=? WHERE play_id='broken-fumble' AND role='recoverer'").run(teams[0].id);
  db.exec("UPDATE plays SET fumble_lost=0,is_turnover=0,turnover_type=NULL WHERE id='broken-fumble'");
  const correct = repo.one("SELECT * FROM player_game_stats WHERE player_id='p2'")!;
  repo.insert('player_game_stats', { ...correct, team_id: teams[0].id });
  assert.equal(repo.playerCareer('Defender').career.stats.receiving_yards, 150);
  assert.throws(() => repo.rebuildGameStats('g'), /Conflicting game teams/);
  const before = repo.one("SELECT original_payload_json FROM play_details WHERE play_id='broken-fumble'");
  const repair = readFileSync(new URL('../../../../docs/repairs/fumble-stat-duplicates.sql', import.meta.url), 'utf8');
  // DB Browser may already own a transaction; the repair must support nesting.
  db.transaction(() => db.exec(repair))();
  assert.equal(repo.playerCareer('Defender').career.stats.receiving_yards, 75);
  assert.equal(repo.playerCareer('Defender').seasons.length, 1);
  assert.deepEqual(repo.one("SELECT * FROM player_game_stats WHERE player_id='p2'"), correct);
  assert.deepEqual(repo.one("SELECT original_payload_json FROM play_details WHERE play_id='broken-fumble'"), before);
  assert.equal(repo.one("SELECT fumbles_lost FROM team_game_stats WHERE team_id=?", teams[0].id)!.fumbles_lost, 1);
  assert.equal(repo.one("SELECT fumbles_recovered FROM team_game_stats WHERE team_id=?", teams[1].id)!.fumbles_recovered, 1);
  db.exec(repair);
  assert.equal(repo.playerCareer('Defender').career.stats.receiving_yards, 75);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  repo.rebuildGameStats('g');
  assert.equal(repo.all("SELECT * FROM player_game_stats WHERE player_id='p2'").length, 1);
});

test('season 2 team turnovers count picks and LOST fumbles for the right sides, excluding own recoveries and downs', t => {
  const { repo, db, teams } = fixture(t);
  db.exec("UPDATE seasons SET season_number=2,display_name='Season 2',display_year=2027");
  repo.savePlayAndGame({ play: play('lost', { result: 'Fumble', turnover: 'Yes', recoveredby: 'Defender' }), game: snapshot }, '1');
  repo.savePlayAndGame({ play: play('home-pick', { result: 'Interception', isComplete: false, turnover: 'Yes', recoveredby: 'Defender' }), game: snapshot }, '1');
  repo.savePlayAndGame({ play: play('away-pick', { possession: 'Away', player: 'Defender', receiver: '', tackler: 'Receiver', lineMatchups: [], result: 'Interception', isComplete: false, turnover: 'Yes', recoveredby: 'Receiver' }), game: snapshot }, '1');
  repo.savePlayAndGame({ play: play('own-on-downs', { down: 4, distance: 20, yards: 5, result: 'Fumble', turnover: 'Yes', recoveredby: 'Receiver' }), game: snapshot }, '1');
  repo.savePlayAndGame({ play: play('own-away', { possession: 'Away', player: 'Defender', receiver: 'Defender', tackler: 'Receiver', lineMatchups: [], result: 'Fumble', turnover: '', recoveredby: 'Defender' }), game: { ...snapshot, quarter: 'FINAL' } }, '1');
  const rows = repo.teamSeasonStats();
  const home = rows.find(row => row.teamId === teams[0].id)!;
  const away = rows.find(row => row.teamId === teams[1].id)!;
  assert.equal(home.interceptionsThrown, 1);
  assert.equal(home.fumblesLost, 1);
  assert.equal(home.interceptions, 1);
  assert.equal(home.fumbleRecoveries, 0);
  assert.equal(away.interceptionsThrown, 1);
  assert.equal(away.fumblesLost, 0);
  assert.equal(away.interceptions, 1);
  assert.equal(away.fumbleRecoveries, 1);
  assert.equal(home.interceptions + home.fumbleRecoveries - home.interceptionsThrown - home.fumblesLost, -1);
  assert.equal(away.interceptions + away.fumbleRecoveries - away.interceptionsThrown - away.fumblesLost, 1);
});


test('repair-stats CLI backs up the original database before repairing duplicated fumble rows', t => {
  const { repo, db, filename, teams } = fixture(t, true);
  repo.savePlayAndGame({ play: play('cli-fumble', { result: 'Fumble', turnover: 'Yes', recoveredby: 'Defender' }), game: { ...snapshot, quarter: 'FINAL' } }, '1');
  db.prepare("UPDATE play_participants SET team_id=? WHERE play_id='cli-fumble' AND role='recoverer'").run(teams[0].id);
  db.exec("UPDATE plays SET fumble_lost=0,is_turnover=0,turnover_type=NULL WHERE id='cli-fumble'");
  repo.insert('player_game_stats', { ...repo.one("SELECT * FROM player_game_stats WHERE player_id='p2'"), team_id: teams[0].id });
  const backup = path.join(path.dirname(filename), 'before-repair.sqlite');
  const result = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./cli.ts', import.meta.url)), 'repair-stats', '--path', filename, '--output', backup], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.backup, backup);
  assert.deepEqual(report.remainingDuplicatePlayerGames, []);
  assert.equal(repo.all("SELECT * FROM player_game_stats WHERE player_id='p2'").length, 1);
  const original = openDatabase({ filename: backup, readonly: true });
  try {
    assert.equal((original.prepare("SELECT count(*) AS n FROM player_game_stats WHERE player_id='p2'").get() as { n: number }).n, 2);
  } finally { original.close(); }
});

test('team season turnovers read saved plays even if caches are zero, flags are stale, or summaries are absent', t => {
  const { repo, db, teams } = fixture(t);
  db.exec("UPDATE seasons SET season_number=2,display_name='Season 2'");
  repo.savePlayAndGame({ play: play('observed-fumble', { result: 'Fumble', turnover: 'Yes', recoveredby: 'Defender' }), game: snapshot }, '1');
  repo.savePlayAndGame({ play: play('observed-pick', { result: 'Interception', isComplete: false, recoveredby: 'Defender' }), game: { ...snapshot, quarter: 'FINAL' } }, '1');
  db.exec("UPDATE team_game_stats SET interceptions_made=0,interceptions_thrown=0,fumbles_lost=0,fumbles_recovered=0");
  db.exec("UPDATE plays SET fumble_lost=0,is_turnover=0,turnover_type=NULL");
  db.prepare("UPDATE play_participants SET team_id=? WHERE play_id='observed-fumble' AND role='recoverer'").run(teams[0].id);
  const verify = () => {
    const rows = repo.teamSeasonStats();
    const home = rows.find(row => row.teamId === teams[0].id)!;
    const away = rows.find(row => row.teamId === teams[1].id)!;
    assert.equal(home.interceptionsThrown, 1);
    assert.equal(home.fumblesLost, 1);
    assert.equal(away.interceptions, 1);
    assert.equal(away.fumbleRecoveries, 1);
  };
  verify();
  db.exec("DELETE FROM team_game_stats");
  verify();
});

test('team turnover API supplies nonzero values with the same team IDs used by the Stats tab', async t => {
  const { repo, db, teams, filename } = fixture(t, true);
  repo.savePlayAndGame({ play: play('api-pick', { result: 'Interception', isComplete: false, recoveredby: 'Defender' }), game: { ...snapshot, quarter: 'FINAL' } }, '1');
  db.exec('UPDATE team_game_stats SET interceptions_made=0,interceptions_thrown=0');
  const before = process.env.DATABASE_PATH;
  process.env.DATABASE_PATH = filename;
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => { server.close(); if (before === undefined) delete process.env.DATABASE_PATH; else process.env.DATABASE_PATH = before; });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const get = async (route: string) => {
    const response = await fetch(base + route, { headers: { 'X-League-Id': league } });
    assert.equal(response.status, 200);
    return response.json();
  };
  const [statistics, teamResponse] = await Promise.all([get('/team-season-stats?seasonId=s'), get('/teams?seasonId=s')]);
  assert.equal(statistics.teamStats.find((row: { teamId: string }) => row.teamId === teams[0].id).interceptionsThrown, 1);
  assert.equal(statistics.teamStats.find((row: { teamId: string }) => row.teamId === teams[1].id).interceptions, 1);
  for (const row of statistics.teamStats) assert.ok(teamResponse.teams.some((team: { id: string }) => team.id === row.teamId));
});

test('summary-only historical games retain imported team turnover totals', t => {
  const { repo, db, teams } = fixture(t);
  db.exec("UPDATE games SET status='final'");
  repo.insert('team_game_stats', { game_id: 'g', team_id: teams[0].id, opponent_team_id: teams[1].id,
    interceptions_thrown: 3, interceptions_made: 2, fumbles_lost: 1, fumbles_recovered: 4,
    metric_availability_json: '{}', calculation_version: 'import' });
  const row = repo.teamSeasonStats().find(row => row.teamId === teams[0].id)!;
  assert.equal(row.interceptionsThrown, 3);
  assert.equal(row.interceptions, 2);
  assert.equal(row.fumblesLost, 1);
  assert.equal(row.fumbleRecoveries, 4);
});


test("team metadata supplies season records from final regular-season games only", t => {
  const { repo, db, teams, version } = fixture(t);
  db.exec("UPDATE games SET status='final' WHERE id='g'; UPDATE game_state SET phase='final',home_score=30,away_score=6 WHERE game_id='g'");
  let records = repo.teams();
  assert.equal(records.find(team => team.id === teams[0].id)!.Record, "1-0");
  assert.equal(records.find(team => team.id === teams[1].id)!.Record, "0-1");
  assert.equal(records.find(team => team.id === teams[2].id)!.Record, "0-0");
  for (const [id, stage, status, phase, home, away] of [
    ["live", "regular", "live", "playing", 0, 30],
    ["playoff", "playoffs", "final", "final", 0, 30],
    ["tie", "regular", "final", "final", 20, 20],
  ] as const) {
    repo.insert("games", { id, season_id: "s", legacy_game_number: id === "live" ? 2 : id === "playoff" ? 66 : 3,
      stage, regular_week: stage === "regular" ? 2 : null, playoff_round: stage === "playoffs" ? "Divisionals" : null,
      home_team_id: teams[0].id, away_team_id: teams[1].id, status });
    repo.insert("game_state", { game_id: id, phase, home_score: home, away_score: away });
  }
  records = repo.teams();
  const winner = records.find(team => team.id === teams[0].id)!;
  assert.equal(winner.Record, "1-0-1");
  assert.deepEqual([winner.Wins, winner.Losses, winner.Ties], [1, 0, 1]);
  assert.equal(records.find(team => team.id === teams[1].id)!.Record, "0-1-1");
  repo.insert("seasons", { id: "new-season", league_id: league, season_number: 2, display_name: "Season 2", status: "regular", current_stage: "regular", current_week: 1, settings_version_id: version });
  db.exec("INSERT INTO team_seasons(id,team_id,season_id,division_id,abbreviation,nickname) SELECT 'new-'||id,team_id,'new-season',division_id,abbreviation,nickname FROM team_seasons WHERE season_id='s'");
  assert.ok(repo.teams().every(team => team.Record === "0-0"));
});

test("between-play clock state is versioned and persistent; runoff adds possession time without player or play statistics", t => {
  const { repo, db, teams } = fixture(t);
  db.prepare("UPDATE games SET status='live' WHERE id='g'").run();
  db.prepare("UPDATE game_state SET phase='playing',possession_team_id=?,clock_running=1,ball_on=25,down=1,distance=10 WHERE game_id='g'").run(teams[0].id);
  const state = { quarter: 1, time: 870, down: 1, distance: 10, ballOn: 25, possession: "Home", homeScore: 0, awayScore: 0,
    clockRunning: true, clockMode: "No Huddle", preparedPlay: "pass" };
  const runoff = play("clock-1", { playtype: "Clock Runoff", result: "Clock Runoff", description: "No Huddle between-play runoff", yards: 0,
    player: "Home", receiver: "", tackler: "", isComplete: false, newballon: 25, lineMatchups: [] });
  repo.savePlayAndGame({ expectedVersion: 0, play: runoff, game: state }, "1");
  assert.deepEqual([repo.games()[0].ClockRunning, repo.games()[0].ClockMode, repo.games()[0].PreparedPlay], [true, "No Huddle", "pass"]);
  assert.equal((db.prepare("SELECT count(*) n FROM player_game_stats").get() as any).n, 0);
  let stats = db.prepare("SELECT * FROM team_game_stats WHERE team_id=?").get(teams[0].id) as any;
  assert.equal(stats.plays, 0);
  assert.equal(stats.possession_seconds, 30);
  repo.savePlayAndGame({ expectedVersion: 1, game: { ...state, preparedPlay: "run" } }, "1");
  assert.equal((db.prepare("SELECT count(*) n FROM plays").get() as any).n, 1);
  assert.equal(repo.games()[0].Time, 870);
  repo.savePlayAndGame({ expectedVersion: 2, play: play("clock-timeout", { playtype: "Timeout", result: "Timeout", time: 870,
    yards: 0, player: "Away", receiver: "", tackler: "", newballon: 25, isComplete: false, lineMatchups: [] }),
    game: { ...state, clockRunning: false, preparedPlay: "run", awayTimeouts: 2 } }, "1");
  assert.equal(repo.games()[0].ClockRunning, false);
  assert.equal(repo.games()[0].AwayTimeouts, 2);
  repo.savePlayAndGame({ expectedVersion: 3, play: play("clock-snap", { time: 870 }),
    game: { ...state, time: 865, ballOn: 40, clockRunning: true, preparedPlay: null } }, "1");
  stats = db.prepare("SELECT * FROM team_game_stats WHERE team_id=?").get(teams[0].id) as any;
  assert.equal(stats.plays, 1);
  assert.equal(stats.passing_attempts, 1);
  assert.equal(stats.possession_seconds, 35);
  const durations = db.prepare("SELECT play_length FROM plays ORDER BY sequence").all() as any[];
  assert.deepEqual(durations.map(row => row.play_length), [30, 0, 5]);
  repo.savePlayAndGame({ expectedVersion: 4, game: { ...state, time: 865, possession: "Away", clockRunning: true, clockMode: "Chew Clock", preparedPlay: "run" } }, "1");
  assert.deepEqual([repo.games()[0].ClockMode, repo.games()[0].ClockRunning, repo.games()[0].PreparedPlay], ["Normal", false, null]);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("clock migration preserves legacy elapsed time instead of charging an old bundled runoff again", t => {
  const { db, teams } = fixture(t, false, 9);
  db.prepare("UPDATE games SET status='live' WHERE id='g'").run();
  db.prepare("UPDATE game_state SET phase='playing',seconds_remaining=865,possession_team_id=?,period=5,home_timeouts=3,away_timeouts=2 WHERE game_id='g'").run(teams[0].id);
  migrateDatabase(db);
  const state = db.prepare("SELECT * FROM game_state WHERE game_id='g'").get() as any;
  assert.equal(state.seconds_remaining, 865);
  assert.equal(state.clock_running, 0);
  assert.equal(state.clock_mode, "Normal");
  assert.equal(state.prepared_play_type, null);
  assert.deepEqual([state.home_timeouts, state.away_timeouts], [1, 1]);
});

test("replay reads saved animations and canonical clocks in play order without altering game data", async t => {
  const { repo, db, filename } = fixture(t, true);
  const animation = { meta: { receiverOpenness: { version: 1, decisionTime: .5, animationReleaseTime: .5,
    routes: [{ player: 'Receiver', defender: 'Defender', routeType: 'Go' }],
    samples: [{ time: .25, sampledTime: .25, receivers: [{ player: 'Receiver', actualOpenness: 72, perceivedOpenness: 68, source: 'read' }] }] } },
    players: [{ id: 'runner', name: 'Receiver', unit: 'offense' }, { id: 'db', name: 'Defender', unit: 'defense' }], lines: [], phases: [{ id: 'catch', durationMs: 400 }] };
  repo.savePlayAndGame({ play: play('z-first', { animation }), game: snapshot }, '1');
  repo.savePlayAndGame({ play: play('a-second', { time: 895, ballon: 40, newballon: 55, offensivePlayers: ['Runner', 'Blocker'] }), game: { ...snapshot, time: 890, ballOn: 55 } }, '1');
  const before = db.prepare('SELECT * FROM game_state WHERE game_id=?').get('g');
  const replay = repo.replay('1');
  assert.deepEqual(replay.map(row => row.playid), ['z-first', 'a-second']);
  assert.deepEqual(replay[0].animation, animation);
  assert.equal(replay[1].animation, null);
  assert.equal(replay[1].secondsBefore, 895);
  assert.equal(replay[1].secondsAfter, 890);
  assert.equal('animation' in repo.history('1')[0], false);
  assert.deepEqual(repo.history('1')[0].offensivePlayers, ['Receiver']);
  assert.deepEqual(repo.history('1')[1].offensivePlayers, ['Runner', 'Blocker']);
  assert.deepEqual(db.prepare('SELECT * FROM game_state WHERE game_id=?').get('g'), before);
  assert.equal((db.prepare('SELECT count(*) AS n FROM plays').get() as { n: number }).n, 2);
  assert.throws(() => repo.replay('not-this-season'), /Game not found/);
  const oldPath = process.env.DATABASE_PATH;
  process.env.DATABASE_PATH = filename;
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => { server.close(); if (oldPath === undefined) delete process.env.DATABASE_PATH; else process.env.DATABASE_PATH = oldPath; });
  const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/api/games/1/replay`, { headers: { 'X-League-Id': league } });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).plays, JSON.parse(JSON.stringify(replay)));
  assert.deepEqual(db.prepare('SELECT * FROM game_state WHERE game_id=?').get('g'), before);
});

test("team statistics restrict opponent totals to selected team's completed season games", t => {
  const { repo, db, teams } = fixture(t);
  repo.savePlayAndGame({ play: play("comparison", { qbPressures: 1, qbHits: 1, timeUntilThrow: 2.5, olWins: 3, olLosses: 1, dlWins: 1, dlLosses: 3, leadblocker: "Blocker" }), game: snapshot }, "1");
  // Live games must not leak into completed season totals.
  assert.equal(repo.teamStatistics(teams[0].id).gamesPlayed, 0);
  db.prepare("UPDATE games SET status='final' WHERE id='g'").run();
  repo.insert("games", { id: "other", season_id: "s", legacy_game_number: 2, stage: "regular", regular_week: 2,
    home_team_id: teams[1].id, away_team_id: teams[2].id, status: "final" });
  repo.insert("game_state", { game_id: "other", phase: "final", home_score: 99, away_score: 99 });
  repo.insert("plays", { id: "unrelated", game_id: "other", sequence: 1, period_before: 1, seconds_before: 900,
    offense_team_id: teams[1].id, defense_team_id: teams[2].id, play_type: "Pass", yards: 999, is_complete: 1, qb_pressures: 1 });
  const stats = repo.teamStatistics("T0");
  const field = (label: string) => stats.sections.flatMap(s => s.rows).find(r => r.label === label)!;
  assert.equal(stats.gamesPlayed, 1);
  assert.equal(field("Net Passing Yards").opponent, "0");
  assert.equal(field("Pressures Allowed").team, "1");
  assert.equal(field("Pressures Allowed").opponent, "0");
  assert.equal(field("Avg Time to Throw").team, "2.5 s");
  assert.equal(field("OL Won").team, "3");
  assert.equal(field("DL Won").opponent, "1");
  assert.equal(field("Lead Blocks").team, "1");
  assert.equal(repo.teamStatistics(teams[0].id, "playoffs").gamesPlayed, 0);
  assert.throws(() => repo.teamStatistics("not-a-team"), /Team not found/);
});

test("team statistics HTTP endpoint accepts seasonId and keeps the selected season scoped", async t => {
  const { repo, db, filename, version, teams } = fixture(t, true);
  repo.savePlayAndGame({ play: play("team-stat-http", { qbPressures: 1, timeUntilThrow: 2.5 }), game: { ...snapshot, quarter: "FINAL" } }, "1");
  repo.insert("seasons", { id: "s2", league_id: league, season_number: 2, display_name: "Season 2", status: "regular", current_stage: "regular", current_week: 1, settings_version_id: version });
  const team = repo.one("SELECT * FROM team_seasons WHERE season_id='s' AND team_id=?", teams[0].id)!;
  repo.insert("team_seasons", { ...team, id: "ts-new", season_id: "s2" });
  const oldPath = process.env.DATABASE_PATH;
  process.env.DATABASE_PATH = filename;
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  t.after(() => { server.close(); if (oldPath === undefined) delete process.env.DATABASE_PATH; else process.env.DATABASE_PATH = oldPath; });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const get = async (query: string) => {
    const response = await fetch(`${base}/teams/T0/statistics?${query}`, { headers: { "X-League-Id": league } });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const seasonOne = await get("seasonId=s&scope=regular");
  assert.equal(seasonOne.gamesPlayed, 1);
  assert.equal(seasonOne.sections.flatMap((section: any) => section.rows).find((row: any) => row.label === "Pressures Allowed").team, "1");
  assert.equal((await get("seasonId=s2&scope=regular")).gamesPlayed, 0);
  assert.equal((await get("seasonId=s&scope=playoffs")).gamesPlayed, 0);
  // seasonId still cannot be used for writes or unrelated endpoints.
  const write = await fetch(`${base}/teams/T0/statistics?seasonId=s`, { method: "POST", headers: { "X-League-Id": league } });
  assert.equal(write.status, 400);
  const blank = await fetch(`${base}/teams/T0/statistics?seasonId=`, { headers: { "X-League-Id": league } });
  assert.equal(blank.status, 400);
  assert.equal(repo.one("SELECT count(*) AS n FROM plays")!.n, 1);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("player season reads expose cumulative rush distances and category-specific yards per game", t => {
  const { repo, teams } = fixture(t);
  for (const [index, yards] of [4, 5, 10, 20, 30, 50, -5].entries()) {
    repo.savePlayAndGame({ play: play(`distance-${index}`, { playtype: "Run", player: "QB", receiver: "", isComplete: false, yards, lineMatchups: [] }), game: snapshot }, "1");
  }
  repo.savePlayAndGame({ play: play("distance-pass-1", { yards: 24 }), game: { ...snapshot, quarter: "FINAL" } }, "1");
  repo.insert("games", { id: "g2", season_id: "s", legacy_game_number: 2, stage: "regular", regular_week: 2, home_team_id: teams[0].id, away_team_id: teams[1].id });
  repo.insert("game_state", { game_id: "g2", phase: "awaiting_toss" });
  repo.savePlayAndGame({ play: play("distance-second-run", { gameid: 2, playtype: "Run", receiver: "", isComplete: false, yards: 6, lineMatchups: [] }), game: { ...snapshot, gameId: 2 } }, "2");
  repo.savePlayAndGame({ play: play("distance-pass-2", { gameid: 2, yards: 76 }), game: { ...snapshot, gameId: 2, quarter: "FINAL" } }, "2");
  const stats = repo.playerStats().find(row => row.Player === "QB")!;
  assert.equal(stats.GP, "2");
  assert.equal(stats["Passing Yards Per Game"], "50");
  assert.equal(stats["Rushing Yards Per Game"], "60");
  for (const [mark, expected] of [[5, 6], [10, 4], [20, 3], [30, 2], [50, 1]])
    assert.equal(stats[`Rush ${mark}+`], String(expected));
  assert.equal(repo.playerStats().find(row => row.Player === "Receiver")!["Receiving Yards Per Game"], "50");
  const log = repo.playerGames("QB", "");
  assert.equal(log[0].rushing.rushes50Plus, 1);
  assert.equal(log[1].rushing.rushes5Plus, 1);
  assert.equal(repo.playerCareer("QB").career.stats.rushes_5_plus, 6);
});

test("undo clock runoff restores exact halftime state and monotonically advances version", t => {
  const { repo, db, teams } = fixture(t);
  db.prepare("UPDATE games SET status='live' WHERE id='g'").run();
  db.prepare("UPDATE game_state SET phase='playing',period=2,seconds_remaining=1,home_timeouts=0,away_timeouts=1,possession_team_id=?,down=2,distance=6,ball_on=40,drive_start=25,clock_running=1,clock_mode='Chew Clock' WHERE game_id='g'").run(teams[0].id);
  const before = repo.one("SELECT * FROM game_state WHERE game_id='g'")!;
  repo.savePlayAndGame({ expectedVersion: 0, play: play("undo-runoff", { qtr: 2, time: 1, playtype: "Clock Runoff", result: "Clock Runoff", player: "Home", receiver: "", tackler: "", yards: 0, down: 2, distance: 6, ballon: 40, isComplete: false, lineMatchups: [], playLength: 1 }),
    game: { ...snapshot, quarter: 3, time: 900, homeTimeouts: 3, awayTimeouts: 3, clockRunning: false } }, "1");
  const admin = new PlayAdministration(repo), preview = admin.preview("1");
  assert.equal(preview.canUndo, true);
  assert.equal(preview.entry!.play_type, "Clock Runoff");
  admin.undo("1", { expectedVersion: preview.version, playId: preview.entry!.id });
  const restored = repo.one("SELECT * FROM game_state WHERE game_id='g'")!;
  assert.equal(restored.version, 2);
  for (const field of Object.keys(before).filter(key => !["version", "updated_at"].includes(key))) assert.equal(restored[field], before[field], field);
  assert.equal(repo.history("1").length, 0);
  assert.equal(repo.one("SELECT count(*) AS n FROM audit_log WHERE action='undo_last_entry'")!.n, 1);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("undo removes only the last snap, repairs summaries, rejects stale previews and preserves prior entries", t => {
  const { repo, db } = fixture(t);
  repo.savePlayAndGame({ play: play("keep-pass"), game: snapshot }, "1");
  const admin = new PlayAdministration(repo), stale = admin.preview("1");
  const priorState = repo.one("SELECT * FROM game_state WHERE game_id='g'")!;
  repo.savePlayAndGame({ play: play("remove-pass", { yards: 40 }), game: { ...snapshot, time: 880, quarter: "FINAL" } }, "1");
  assert.throws(() => admin.undo("1", { expectedVersion: stale.version, playId: stale.entry!.id }), /changed/);
  assert.equal(repo.history("1").length, 2);
  const preview = admin.preview("1");
  admin.undo("1", { expectedVersion: preview.version, playId: preview.entry!.id });
  assert.deepEqual(repo.history("1").map(p => p.playid), ["keep-pass"]);
  assert.equal(repo.one("SELECT passing_yards FROM player_game_stats WHERE player_id='p0'")!.passing_yards, 15);
  assert.equal(repo.one("SELECT status FROM games WHERE id='g'")!.status, "live");
  assert.equal(repo.one("SELECT last_play_id FROM game_state WHERE game_id='g'")!.last_play_id, priorState.last_play_id);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("old clock runoff without a snapshot can still be undone from recorded before-fields", t => {
  const { repo, db, teams } = fixture(t);
  db.prepare("UPDATE game_state SET phase='playing',period=2,seconds_remaining=1,possession_team_id=?,down=1,distance=10,ball_on=40,clock_running=1 WHERE game_id='g'").run(teams[0].id);
  repo.savePlayAndGame({ play: play("legacy-timeout", { qtr: 2, time: 6, playtype: "Timeout", result: "Timeout", player: "Home", receiver: "", tackler: "", yards: 0, lineMatchups: [], isComplete: false }), game: { ...snapshot, quarter: 2, time: 6, homeTimeouts: 2, awayTimeouts: 3 } }, "1");
  db.prepare("UPDATE game_state SET seconds_remaining=1,clock_running=1 WHERE game_id='g'").run();
  repo.savePlayAndGame({ play: play("legacy-runoff", { qtr: 2, time: 1, playtype: "Clock Runoff", result: "Clock Runoff", player: "Home", receiver: "", tackler: "", yards: 0, lineMatchups: [], isComplete: false, clockMode: "Hurry Up", playLength: 1 }), game: { ...snapshot, quarter: 3, time: 900 } }, "1");
  db.prepare("DELETE FROM play_undo_snapshots WHERE play_id='legacy-runoff'").run();
  const admin = new PlayAdministration(repo), preview = admin.preview("1");
  assert.equal(preview.restoration, "recorded before-fields");
  assert.equal(preview.canUndo, true);
  admin.undo("1", { expectedVersion: preview.version, playId: preview.entry!.id });
  const state = repo.one("SELECT * FROM game_state WHERE game_id='g'")!;
  assert.deepEqual([state.period,state.seconds_remaining,state.clock_running,state.prepared_play_type,state.clock_mode], [2,1,1,null,"Hurry Up"]);
  assert.deepEqual([state.home_timeouts,state.away_timeouts], [2,3]);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("configuration edits clone season settings, update engine data, preserve history, and reject stale or invalid edits", t => {
  const { repo, db, version } = fixture(t);
  db.exec("UPDATE seasons SET season_number=2,display_name='Season 2' WHERE id='s'");
  repo.insert("seasons", { id: "past-season", league_id: league, season_number: 1, display_name: "Season 1", settings_version_id: version });
  const admin = new ConfigurationAdministration(repo);
  const original = admin.list(), table = original.tables.find(row => row.key === "pick_accuracy_multipliers")!;
  const values = structuredClone(table.values); values.data[0].multiplier = .99;
  const result = admin.update(table.id, values, table.revision);
  assert.notEqual(result.version, version);
  assert.equal(repo.one("SELECT settings_version_id FROM seasons WHERE id='past-season'")!.settings_version_id, version);
  assert.equal(repo.frontendSettings().pickAccuracyMultipliers[0].multiplier, .99);
  assert.equal(repo.one("SELECT version FROM game_state WHERE game_id='g'")!.version, 1);
  assert.throws(() => repo.savePlayAndGame({ expectedVersion: 0, play: play("stale-after-tuning"), game: snapshot }, "1"), /changed/);
  assert.equal(JSON.parse(repo.one("SELECT values_json FROM configuration_tables WHERE id=?", table.id)!.values_json).data[0].multiplier, table.values.data[0].multiplier);
  assert.throws(() => admin.update(table.id, values, table.revision), /changed/);
  const next = admin.list().tables.find(row => row.key === table.key)!;
  const count = repo.one("SELECT count(*) AS n FROM settings_versions")!.n;
  const bad = structuredClone(next.values); bad.data[0].multiplier = "bad";
  assert.throws(() => admin.update(next.id, bad, next.revision), /must remain number/);
  assert.equal(repo.one("SELECT count(*) AS n FROM settings_versions")!.n, count);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("admin HTTP endpoints include runoff in preview and require the exact last entry and version", async t => {
  const { repo, filename } = fixture(t, true);
  repo.savePlayAndGame({ play: play("http-undo", { playtype: "Clock Runoff", result: "Clock Runoff", player: "Home", receiver: "", tackler: "", yards: 0, isComplete: false, lineMatchups: [] }), game: snapshot }, "1");
  const oldPath = process.env.DATABASE_PATH; process.env.DATABASE_PATH = filename;
  const server = createApp().listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  t.after(() => { server.close(); if (oldPath === undefined) delete process.env.DATABASE_PATH; else process.env.DATABASE_PATH = oldPath; });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const headers = { "X-League-Id": league, "Content-Type": "application/json" };
  const previewResponse = await fetch(`${base}/games/1/last-entry`, { headers }); assert.equal(previewResponse.status, 200);
  const preview = await previewResponse.json(); assert.equal(preview.entry.play_type, "Clock Runoff");
  const stale = await fetch(`${base}/games/1/undo-last-entry`, { method: "POST", headers, body: JSON.stringify({ expectedVersion: 0, playId: preview.entry.id }) }); assert.equal(stale.status, 409);
  const undo = await fetch(`${base}/games/1/undo-last-entry`, { method: "POST", headers, body: JSON.stringify({ expectedVersion: preview.version, playId: preview.entry.id }) }); assert.equal(undo.status, 200);
  assert.equal(repo.history("1").length, 0);
  const config = await fetch(`${base}/configuration-tables`, { headers }); assert.equal(config.status, 200);
  const table = (await config.json()).tables.find((row: any) => row.key === "pick_accuracy_multipliers");
  table.values.data[0].multiplier = .88;
  const saved = await fetch(`${base}/configuration-tables/${table.id}`, { method: "PUT", headers, body: JSON.stringify({ expectedRevision: table.revision, values: table.values }) });
  assert.equal(saved.status, 200, await saved.clone().text());
  const engine = await fetch(`${base}/frontend-settings`, { headers });
  assert.equal((await engine.json()).pickAccuracyMultipliers[0].multiplier, .88);
});

test("undo XP restores its pending touchdown, then undo touchdown restores score and stats", t => {
  const { repo, db } = fixture(t);
  const pending = { team: "Home", choice: "choose", touchdownPlayId: "undo-td", resume: { Possession: "Away", BallOn: 25 } };
  repo.savePlayAndGame({ play: play("undo-td", { result: "Touchdown", yards: 75 }), game: { ...snapshot, homeScore: 6, ballOn: 98, pendingConversion: pending } }, "1");
  repo.savePlayAndGame({ play: play("undo-xp", { playtype: "Extra Point", player: "Blocker", receiver: "", tackler: "", time: "xp", yards: 0, result: "Kick XP", isComplete: false, isConversion: true, conversionType: "xp", touchdownPlayId: "undo-td", lineMatchups: [] }),
    game: { ...snapshot, homeScore: 7, possession: "Away", pendingConversion: null } }, "1");
  const admin = new PlayAdministration(repo);
  let preview = admin.preview("1"); admin.undo("1", { expectedVersion: preview.version, playId: preview.entry!.id });
  const state = repo.one("SELECT * FROM game_state WHERE game_id='g'")!;
  assert.equal(state.home_score, 6);
  assert.equal(JSON.parse(state.pending_action).touchdownPlayId, "undo-td");
  assert.equal(repo.history("1").length, 1);
  preview = admin.preview("1"); admin.undo("1", { expectedVersion: preview.version, playId: preview.entry!.id });
  assert.equal(repo.one("SELECT home_score FROM game_state WHERE game_id='g'")!.home_score, 0);
  assert.equal(repo.one("SELECT count(*) AS n FROM player_game_stats")!.n, 0);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("failed undo rolls back state, related records and snapshots together", t => {
  const { repo, db } = fixture(t);
  repo.savePlayAndGame({ play: play("protected"), game: snapshot }, "1");
  const admin = new PlayAdministration(repo), preview = admin.preview("1");
  const before = repo.one("SELECT * FROM game_state WHERE game_id='g'");
  db.exec("CREATE TRIGGER refuse_undo BEFORE DELETE ON plays BEGIN SELECT RAISE(ABORT,'test rollback'); END;");
  assert.throws(() => admin.undo("1", { expectedVersion: preview.version, playId: preview.entry!.id }), /test rollback/);
  assert.deepEqual(repo.one("SELECT * FROM game_state WHERE game_id='g'"), before);
  assert.equal(repo.history("1").length, 1);
  assert.equal(repo.one("SELECT count(*) AS n FROM play_undo_snapshots")!.n, 1);
  assert.ok(repo.one("SELECT * FROM play_participants WHERE play_id='protected'"));
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("undo an overtime-boundary runoff restores the original OT possession and timeout state", t => {
  const { repo, db, teams } = fixture(t);
  db.prepare("UPDATE games SET status='live',stage='playoffs',regular_week=NULL,playoff_round='National Championship' WHERE id='g'").run();
  db.prepare(`UPDATE game_state SET phase='playing',period=5,seconds_remaining=1,home_score=7,away_score=7,
    possession_team_id=?,down=2,distance=5,ball_on=60,home_timeouts=0,away_timeouts=1,clock_running=1,
    overtime_period=1,overtime_phase='playing',overtime_first_receiving_team_id=?,overtime_home_initial_possession_completed=1 WHERE game_id='g'`).run(teams[1].id, teams[0].id);
  const before = repo.one("SELECT * FROM game_state WHERE game_id='g'")!;
  repo.savePlayAndGame({ play: play("ot-runoff", { qtr: 5, time: 1, possession: "Away", playtype: "Clock Runoff", player: "Away", receiver: "", tackler: "", result: "Clock Runoff", yards: 0, lineMatchups: [], isComplete: false, playLength: 1 }),
    game: { ...snapshot, quarter: 6, time: 900, homeScore: 7, awayScore: 7, homeTimeouts: 1, awayTimeouts: 1, possession: "Away", overtime: { period: 2, phase: "toss", completed: [] } } }, "1");
  const admin = new PlayAdministration(repo), preview = admin.preview("1");
  admin.undo("1", { expectedVersion: preview.version, playId: preview.entry!.id });
  const after = repo.one("SELECT * FROM game_state WHERE game_id='g'")!;
  for (const key of ["period", "seconds_remaining", "overtime_period", "overtime_phase", "overtime_first_receiving_team_id", "overtime_home_initial_possession_completed", "home_timeouts", "away_timeouts", "possession_team_id"])
    assert.equal(after[key], before[key], key);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("kicking configuration edits reject invalid probabilities and version valid distance/trait settings", t => {
  const {repo} = fixture(t);
  const administration = new ConfigurationAdministration(repo);
  const table=administration.list().tables.find(table=>table.key==="kicking_model")!;
  const invalid=structuredClone(table.values);invalid.data.distanceCurve[0].accuracyWeight=1.2;
  assert.throws(()=>administration.update(table.id,invalid,table.revision),/accuracy weights/);
  assert.equal(administration.list().version,table.id.replace(/^kicking-/,""));
  const valid=structuredClone(table.values);valid.data.distanceCurve[4].baselinePercent=92;
  administration.update(table.id,valid,table.revision);
  assert.equal(repo.frontendSettings().kicking.distanceCurve[4].baselinePercent,92);
  assert.equal(repo.frontendSettings().kicking.rules.extraPointDistance,27);
});

test('trait editing creates audited revisions only in the selected season, with stale-write protection', t => {
  const { repo } = fixture(t);
  const old = repo.one("SELECT * FROM player_season_ratings WHERE player_id='p0'")!;
  repo.insert('seasons',{ ...repo.season(),id:'s2',season_number:2,display_name:'Season 2' });
  repo.insert('player_season_ratings',{ ...old,id:'rating-s2',season_id:'s2',accuracy:60 });
  assert.equal(repo.updatePlayerRatings('p0','s',{Accuracy:97,Speed:0,Clutch:null,'Leg Strength':91},1).version,2);
  const revised=repo.one("SELECT * FROM player_season_ratings WHERE player_id='p0' AND season_id='s' ORDER BY version DESC")!;
  assert.deepEqual([revised.accuracy,revised.speed,revised.clutch,revised.leg_strength],[97,0,null,91]);
  assert.equal(revised.offense_position,old.offense_position);
  assert.equal(repo.one("SELECT accuracy FROM player_season_ratings WHERE id=?",old.id)!.accuracy,80);
  assert.equal(repo.one("SELECT accuracy FROM player_season_ratings WHERE id='rating-s2'")!.accuracy,60);
  assert.equal(repo.one("SELECT accuracy FROM player_season_ratings WHERE player_id='p1'")!.accuracy,80);
  assert.equal(JSON.parse(repo.one("SELECT after_json FROM audit_log WHERE action='edit_player_traits'")!.after_json).accuracy,97);
  assert.throws(()=>repo.updatePlayerRatings('p0','s',{Accuracy:50},1),/changed/);
});
test('trait editing rejects invalid fields and cross-league changes', t => {
  const { repo }=fixture(t);
  for(const changes of [{Accuracy:101},{Speed:-1},{'Off Stars':6},{Accuracy:'90'},{version:2},{Image:'url'},{},[],{Speed:Infinity}]) assert.throws(()=>repo.updatePlayerRatings('p0','s',changes,1));
  assert.throws(()=>repo.updatePlayerRatings('missing','s',{Speed:90},0),/selected league/);
  repo.insert('leagues',{id:'other',name:'Other'});
  repo.insert('seasons',{...repo.season(),id:'foreign',league_id:'other'});
  assert.throws(()=>new LeagueRepository(repo.db,league).updatePlayerRatings('p0','foreign',{Speed:90},0),/selected league/);
  assert.equal(repo.one("SELECT count(*) AS n FROM audit_log WHERE action='edit_player_traits'")!.n,0);
});
test('trait revisions save through HTTP and return the new version on season reads',async t=>{
  const {filename}=fixture(t,true);const before=process.env.DATABASE_PATH;process.env.DATABASE_PATH=filename;
  t.after(()=>{if(before===undefined)delete process.env.DATABASE_PATH;else process.env.DATABASE_PATH=before;});
  const server=createApp().listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));t.after(()=>server.close());
  const base=`http://127.0.0.1:${(server.address() as any).port}/api`;
  const save=(changes:unknown,expectedVersion=1)=>fetch(`${base}/players/p0/ratings`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({seasonId:'s',changes,expectedVersion})});
  assert.equal((await save({Accuracy:88})).status,200);assert.equal((await save({Accuracy:99})).status,409);assert.equal((await save({Accuracy:110},2)).status,400);
  const players=await(await fetch(`${base}/players?seasonId=s`)).json();const qb=players.players.find((p:any)=>p.id==='p0');assert.deepEqual([Number(qb.Accuracy),Number(qb.RatingVersion)],[88,2]);
});

test('missing touchdown try can be previewed and resumed through HTTP without duplicating the TD', async t => {
  const { repo, db, filename } = fixture(t, true);
  repo.savePlayAndGame({ play: play('expired-td', { qtr: 4, time: 3, result: 'Touchdown', yards: 6, newballon: 100, homescore: 6, awayscore: 7 }),
    game: { ...snapshot, quarter: 'FINAL', time: 0, homeScore: 6, awayScore: 7 } }, '1');
  db.prepare("UPDATE game_state SET period=4,seconds_remaining=0 WHERE game_id='g'").run();
  const before = process.env.DATABASE_PATH; process.env.DATABASE_PATH = filename;
  t.after(() => { if (before === undefined) delete process.env.DATABASE_PATH; else process.env.DATABASE_PATH = before; });
  const server = createApp().listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve)); t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/games/1`;
  const preview = await (await fetch(`${base}/missing-touchdown-try`)).json();
  assert.equal(preview.available, true); assert.equal(preview.touchdownPlayId, 'expired-td');
  const request = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion: preview.version, touchdownPlayId: preview.touchdownPlayId }) };
  const response = await fetch(`${base}/resume-touchdown-try`, request); assert.equal(response.status, 200);
  const { gameState } = await response.json(); assert.equal(gameState.PendingConversion.team, 'Home'); assert.equal(gameState.Time, 0); assert.equal(gameState.Qtr, 4);
  assert.equal((await fetch(`${base}/resume-touchdown-try`, request)).status, 409);
  assert.equal(repo.one("SELECT count(*) AS n FROM plays WHERE game_id='g'")!.n, 1);
});
