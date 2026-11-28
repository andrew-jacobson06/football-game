import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openDatabase } from "./connection.js";
import { migrateDatabase } from "./migrations.js";
import { LeagueRepository } from "./leagueRepository.js";
import { leagueSelection } from "./leagueSelection.js";
import { closeRuntimeDatabase } from "./runtime.js";
import { createApp } from "../app.js";

test("historical stats isolate seasons and leagues and follow recorded game teams", async t => {
  const dir = mkdtempSync(path.join(tmpdir(), "football-seasons-"));
  const filename = path.join(dir, "stats.sqlite");
  const db = openDatabase({ filename });
  migrateDatabase(db);
  const repo = new LeagueRepository(db, "l");
  for (const id of ["l", "other"]) repo.insert("leagues", { id, name: id });
  repo.insert("divisions", { id: "d", league_id: "l", name: "East" });
  for (const id of ["a", "b"]) repo.insert("teams", { id, league_id: "l" });
  repo.insert("players", { id: "p", league_id: "l", display_name: "Traveler" });
  for (const [id, number, league] of [["s1", 1, "l"], ["s2", 2, "l"], ["secret", 1, "other"]] as const) {
    repo.insert("seasons", { id, league_id: league, season_number: number, display_name: `Season ${number}`, display_year: 2024 + number });
    if (league !== "l") continue;
    for (const team of ["a", "b"]) repo.insert("team_seasons", { id: `${id}-${team}`, season_id: id, team_id: team, division_id: "d", abbreviation: team.toUpperCase(), nickname: team });
    repo.insert("player_season_ratings", { id: `${id}-rating`, season_id: id, player_id: "p", version: 1, offense_position: "WR", speed: number === 1 ? 55 : 95 });
    repo.insert("player_team_assignments", { id: `${id}-roster`, season_id: id, player_id: "p", team_id: "b", effective_from: "2020-01-01" });
    for (const week of [1, 2, 3]) {
      const game = `${id}-g${week}`, yards = number * 100 + week, team = week === 1 ? "a" : "b";
      repo.insert("games", { id: game, season_id: id, legacy_game_number: week, stage: "regular", regular_week: week, home_team_id: "a", away_team_id: "b", status: "final" });
      repo.insert("game_state", { game_id: game, phase: "final", period: 4, seconds_remaining: 0, home_score: 21, away_score: 10 });
      if (week === 3) continue;
      repo.insert("player_game_stats", { game_id: game, team_id: team, player_id: "p", receptions: week, receiving_yards: yards, longest_reception: yards, ol_wins: 2, ol_losses: 1, lead_blocks: 1,
        dl_wins: week, dl_losses: 1, tackles: 4, tackles_for_loss: 2, defensive_sacks: 1.5, sacks_taken: 88,
        deflections: 3, defensive_interceptions: 1, interceptions_thrown: 99, forced_fumbles: 1, fumble_recoveries: 2,
        fumble_return_yards: 6, fumble_return_touchdowns: 1, interception_return_yards: 20, interception_return_touchdowns: 1, safeties_forced: 1,
        metric_availability_json: "{}", calculation_version: "test" });
      repo.insert("team_game_stats", { game_id: game, team_id: team, opponent_team_id: team === "a" ? "b" : "a", passing_yards: yards, rushing_yards: 15, metric_availability_json: "{}", calculation_version: "test" });
    }
  }
  assert.equal(repo.season().id, "s2");
  assert.deepEqual(repo.seasons().map(s => s.id), ["s2", "s1"]);
  leagueSelection.run({ leagueId: "l", seasonId: "s1" }, () => {
    assert.equal(repo.playerStats()[0]["Receiving Yards"], "203");
    assert.equal(repo.playerStats("a")[0]["Receiving Yards"], "101");
    const games = repo.playerGames("Traveler", "");
    assert.equal(games.length, 2, "do not invent participation for a third team game");
    assert.equal(games[0].team, "A");
    assert.equal(games[0].location, "vs");
    assert.equal(games[0].result, "W 21-10");
    assert.equal(games[1].team, "B");
    assert.equal(games[1].location, "@");
    assert.equal(games[1].result, "L 10-21");
    assert.equal(games[0].blocking.wins, 2);
    assert.deepEqual(games[0].defense, {
      qbHits: 0, blitzes: 0, targetsAgainst: 0, completionsAgainst: 0, yardsAgainst: 0,
      dlWins: 1, dlLosses: 1, dlAttempts: 2, tackles: 4, tacklesForLoss: 2, sacks: 1.5,
      deflections: 3, interceptions: 1, forcedFumbles: 1, fumbleRecoveries: 2,
      fumbleReturnYards: 6, fumbleReturnTouchdowns: 1, interceptionReturnYards: 20, interceptionReturnTouchdowns: 1, safetiesForced: 1,
    });
    assert.equal(repo.teamSeasonStats().find(s => s.teamId === "a")!.passing, 101);
  });
  assert.equal(repo.season().id, "s2");
  assert.equal(repo.playerStats()[0]["Receiving Yards"], "403");
  assert.throws(() => leagueSelection.run({ leagueId: "l", seasonId: "secret" }, () => repo.season()), /No imported season/);
  const before = process.env.DATABASE_PATH;
  process.env.DATABASE_PATH = filename;
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>(r => server.once("listening", r));
  t.after(() => { server.close(); closeRuntimeDatabase(); db.close(); if (before === undefined) delete process.env.DATABASE_PATH; else process.env.DATABASE_PATH = before; rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const get = (route: string) => fetch(base + route, { headers: { "X-League-Id": "l" } });
  assert.equal((await (await get("/seasons")).json()).seasons.length, 2);
  const [old, latest] = await Promise.all([get("/player-stats?seasonId=s1"), get("/player-stats")]);
  assert.equal((await old.json()).playerStats[0]["Receiving Yards"], "203");
  assert.equal((await latest.json()).playerStats[0]["Receiving Yards"], "403");
  assert.notEqual((await get("/players/Traveler/games?seasonId=secret")).status, 200);
  assert.equal((await get("/season?seasonId=s1")).status, 400);
  assert.equal((await fetch(base + "/season/advance?seasonId=s1", { method: "POST", headers: { "X-League-Id": "l" } })).status, 400);
  const teamRead = await get("/teams/A/players?seasonId=s1");
  assert.equal(teamRead.status, 200);
  const teamPlayers = (await teamRead.json()).players;
  assert.equal(teamPlayers[0].Name, "Traveler");
  assert.equal(teamPlayers[0].Stats["Receiving Yards"], "101");
  assert.equal((await get("/players/Traveler/games?seasonId=s1")).status, 200);
  const career = repo.playerCareer("Traveler");
  assert.equal(career.seasons.length, 4, "retain both historical teams in each season");
  assert.deepEqual(career.seasons.map(row => row.seasonNumber), [1, 1, 2, 2]);
  assert.equal(career.career.gamesPlayed, 4);
  assert.equal(career.career.stats.receiving_yards, 606);
  assert.equal(career.career.stats.defensive_sacks, 6);
  assert.equal(career.career.stats.defensive_interceptions, 4);
  assert.equal(career.career.stats.interceptions_thrown, 396);
  assert.equal(career.career.stats.deflections, 12);
  assert.equal(career.career.stats.fumble_recoveries, 8);
  assert.equal(career.career.stats.interception_return_yards, 80);
  assert.equal(career.career.stats.safeties_forced, 4);
  assert.equal(career.career.stats.longest_reception, 202);
  assert.deepEqual(career.seasons.map(row => row.team), ["A", "B", "A", "B"]);
  assert.equal(repo.playerCareer("Missing").seasons.length, 0);
  repo.insert("games", { id: "post", season_id: "s1", legacy_game_number: 66, stage: "playoffs", playoff_round: "Divisionals", home_team_id: "a", away_team_id: "b", status: "final" });
  repo.insert("player_game_stats", { game_id: "post", team_id: "a", player_id: "p", receptions: 1, receiving_yards: 50, longest_reception: 50, metric_availability_json: "{}", calculation_version: "test" });
  assert.equal(repo.playerCareer("Traveler", "playoffs").career.stats.receiving_yards, 50);
  assert.equal(repo.playerCareer("Traveler").career.stats.receiving_yards, 606);
  const careerRead = await get("/players/Traveler/career-stats");
  assert.equal(careerRead.status, 200);
  assert.equal((await careerRead.json()).career.gamesPlayed, 4);
  assert.equal((await (await get("/players/Traveler/career-stats?scope=playoffs")).json()).career.stats.receiving_yards, 50);
  assert.equal((await get("/players/Traveler/career-stats?scope=unknown")).status, 400);
  const isolated = await fetch(base + "/players/Traveler/career-stats", { headers: { "X-League-Id": "other" } });
  assert.deepEqual((await isolated.json()).seasons, []);

  repo.insert("player_season_ratings", { id: "s1-latest", season_id: "s1", player_id: "p", version: 2, offense_position: "WR", speed: 65 });
  const pastPlayers = (await (await get("/players?seasonId=s1")).json()).players;
  const currentPlayers = (await (await get("/players?seasonId=s2")).json()).players;
  assert.equal(Number(pastPlayers.find((p: any) => p.Name === "Traveler").Speed), 65);
  assert.equal(Number(currentPlayers.find((p: any) => p.Name === "Traveler").Speed), 95);
  repo.insert("players", { id: "other-player", league_id: "other", display_name: "Traveler" });
  repo.insert("players", { id: "literal", league_id: "l", display_name: "50% Bear" });
  const article = (id: string, season: string, title: string, body: string, status: string, date: string, summary = "") => repo.insert("articles", {
    id, season_id: season, stage: "regular", regular_week: 1, article_type: "Spotlight", status, title, markdown: body, summary, published_at: date, is_featured: 0,
  });
  article("old-title", "s1", "TRAVELER earns an award", "Archive", "published", "2025-01-01T00:00:00Z");
  article("new-body", "s2", "Around the league", "A big game from **traveler**.", "published", "2026-01-01T00:00:00Z");
  article("summary", "s2", "Weekly recap", "A recap", "published", "2026-02-01T00:00:00Z", "Traveler stars again");
  article("draft", "s2", "Traveler", "Traveler", "draft", "2027-01-01T00:00:00Z");
  article("unrelated", "s2", "Other team", "No mention", "published", "2028-01-01T00:00:00Z");
  article("other-league", "secret", "Traveler", "Traveler", "published", "2029-01-01T00:00:00Z");
  article("literal", "s1", "50% Bear", "Story", "published", "2025-01-01T00:00:00Z");
  article("not-literal", "s1", "50 percent Bear", "Story", "published", "2025-01-01T00:00:00Z");
  assert.deepEqual(repo.playerArticles("tRaVeLeR").map(a => a.id), ["summary", "new-body", "old-title"]);
  assert.deepEqual(repo.playerArticles("50% Bear").map(a => a.id), ["literal"]);
  assert.deepEqual(repo.playerArticles("Missing"), []);
  const playerNews = await get("/players/Traveler/articles");
  assert.equal(playerNews.status, 200);
  assert.deepEqual((await playerNews.json()).articles.map((a: any) => a.id), ["summary", "new-body", "old-title"]);
  const otherNews = await fetch(base + "/players/Traveler/articles", { headers: { "X-League-Id": "other" } });
  assert.deepEqual((await otherNews.json()).articles.map((a: any) => a.id), ["other-league"]);

});
