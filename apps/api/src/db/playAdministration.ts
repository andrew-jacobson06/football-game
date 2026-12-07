import { randomUUID } from "node:crypto";
import type { LeagueRepository, RecordRow } from "./leagueRepository.js";
import { StaleGameStateError } from "./gameTransactions.js";

export class PlayAdministration {
  constructor(readonly repo: LeagueRepository) {}
  private before(game: RecordRow, state: RecordRow, play: RecordRow) {
    const saved = this.repo.one("SELECT snapshot_json FROM play_undo_snapshots WHERE play_id=?", play.id);
    if (saved) return { ...JSON.parse(saved.snapshot_json), source: "snapshot" };
    // Legacy rows predate snapshots. Reconstruct ordinary pre-snap situations
    // from recorded before-fields and the complete (including timeout) history.
    if (play.is_conversion) throw new Error("This older conversion has no pre-play snapshot. It cannot be safely undone automatically.");
    if ([play.period_before, play.seconds_before, play.ball_before, play.down_before, play.distance_before, play.offense_team_id].some(v => v == null))
      throw new Error("This older entry is missing the recorded pre-play situation.");
    if (play.period_before >= 5 && state.overtime_period !== play.period_before - 4)
      throw new Error("This older overtime boundary has no complete pre-play snapshot.");
    const prior = this.repo.one("SELECT * FROM plays WHERE game_id=? AND sequence<? ORDER BY sequence DESC LIMIT 1", game.id, play.sequence);
    const timeouts = this.repo.all(`SELECT p.period_before,d.original_payload_json FROM plays p LEFT JOIN play_details d ON d.play_id=p.id
      WHERE p.game_id=? AND p.sequence<? AND p.play_type='Timeout'`, game.id, play.sequence)
      .filter(p => play.period_before >= 5 ? p.period_before === play.period_before : (p.period_before < 3) === (play.period_before < 3));
    let home = play.period_before >= 5 ? 1 : 3, away = home;
    for (const timeout of timeouts) {
      const caller = JSON.parse(timeout.original_payload_json ?? "{}").player;
      if (caller === "Home") home--; else if (caller === "Away") away--;
      else throw new Error("An older timeout has no recorded caller; pre-play timeouts cannot be recovered safely.");
    }
    if (home < 0 || away < 0) throw new Error("Recorded timeout history is inconsistent.");
    const payload = JSON.parse(play.original_payload_json ?? "{}");
    const mode = payload.clockMode ?? state.clock_mode ?? "Normal";
    const points = play.is_touchdown || play.result === "Touchdown" ? 6 : play.is_safety || play.result === "Safety" ? 2 : play.result === "Kick FG" ? 3 : 0;
    const scoringTeam = play.is_safety || play.result === "Safety" ? play.defense_team_id : play.offense_team_id;
    const homeScore = prior?.home_score_after ?? (play.home_score_after == null ? null : play.home_score_after - (scoringTeam === game.home_team_id ? points : 0));
    const awayScore = prior?.away_score_after ?? (play.away_score_after == null ? null : play.away_score_after - (scoringTeam === game.away_team_id ? points : 0));
    if (homeScore == null || awayScore == null || homeScore < 0 || awayScore < 0) throw new Error("This older entry has no recoverable pre-play score.");
    const type = ({ Run: "run", Pass: "pass", Punt: "punt", "Field Goal": "field-goal", Spike: "spike", Kneel: "kneel" } as Record<string, string>)[play.play_type] ?? null;
    return { source: "recorded before-fields", game: { ...game, status: "live" }, playerState: [], state: {
      ...state, phase: "playing", period: play.period_before, seconds_remaining: play.seconds_before,
      home_score: homeScore, away_score: awayScore,
      possession_team_id: play.offense_team_id, down: play.down_before, distance: play.distance_before, ball_on: play.ball_before,
      drive_start: play.drive_start ?? play.ball_before, previous_ball_on: prior?.ball_before ?? play.ball_before,
      home_timeouts: home, away_timeouts: away, pending_conversion_team_id: null, pending_action: null,
      last_play_id: prior?.id ?? null, clock_mode: mode,
      clock_running: play.play_type === "Clock Runoff" ? 1 : Number(Boolean(prior && prior.period_after === play.period_before && !/^(Timeout|Punt|Field Goal|Spike)$/i.test(prior.play_type) && !/^(Incomplete|Interception|Touchdown|Safety|Fumble|TO on Downs)$/i.test(prior.result ?? ""))),
      prepared_play_type: play.play_type === "Clock Runoff" ? null : play.play_type === "Timeout" ? state.prepared_play_type : type,
      ...(play.period_before < 5 ? { overtime_period: null, overtime_phase: null, overtime_first_receiving_team_id: null,
        overtime_home_initial_possession_completed: 0, overtime_away_initial_possession_completed: 0 } : {}),
    } };
  }
  preview(id: string) {
    const game = this.repo.game(id), state = this.repo.one("SELECT * FROM game_state WHERE game_id=?", game.id)!;
    const play = this.repo.one(`SELECT p.*,d.original_payload_json FROM plays p LEFT JOIN play_details d ON d.play_id=p.id WHERE p.game_id=? ORDER BY p.sequence DESC LIMIT 1`, game.id);
    if (!play) return { gameId: game.id, version: state.version, entry: null, canUndo: false, reason: "No logged entries in this game." };
    try {
      if (this.repo.one("SELECT id FROM seasons WHERE league_id=? AND season_number>? LIMIT 1", this.repo.season().league_id, this.repo.season().season_number))
        throw new Error("A later season already exists; historical games cannot be changed here.");
      if (game.stage === "regular" && this.repo.one("SELECT id FROM playoff_seedings WHERE season_id=? LIMIT 1", game.season_id))
        throw new Error("Playoffs have already been seeded from these regular-season results.");
      const dependent = this.repo.one(`WITH RECURSIVE next_games(id) AS (
        SELECT game_id FROM bracket_slots WHERE source_game_id=? UNION SELECT b.game_id FROM bracket_slots b JOIN next_games n ON b.source_game_id=n.id)
        SELECT g.id FROM games g JOIN next_games n ON n.id=g.id WHERE g.status<>'scheduled' LIMIT 1`, game.id);
      if (dependent) throw new Error("A dependent playoff game has already started.");
      const before = this.before(game, state, play);
      return { gameId: game.id, version: state.version, entry: play, canUndo: true, reason: null, before: { ...before.state, possessionLabel: this.repo.one("SELECT abbreviation FROM team_seasons WHERE season_id=? AND team_id=?", game.season_id, before.state.possession_team_id)?.abbreviation ?? "Unassigned" }, restoration: before.source };
    } catch (error) { return { gameId: game.id, version: state.version, entry: play, canUndo: false, reason: (error as Error).message }; }
  }
  undo(id: string, request: { expectedVersion: number; playId: string }) {
    return this.repo.db.transaction(() => {
      const preview = this.preview(id);
      if (request.expectedVersion !== preview.version || request.playId !== preview.entry?.id)
        throw new StaleGameStateError("The last entry changed. Refresh the preview before removing it.");
      if (!preview.canUndo || !preview.entry) throw new Error(preview.reason ?? "No entry to undo.");
      const game = this.repo.game(id), state = this.repo.one("SELECT * FROM game_state WHERE game_id=?", game.id)!;
      const before = this.before(game, state, preview.entry);
      const archived = { play: preview.entry, details: this.repo.one("SELECT * FROM play_details WHERE play_id=?", request.playId),
        participants: this.repo.all("SELECT * FROM play_participants WHERE play_id=?", request.playId),
        deltas: this.repo.all("SELECT * FROM play_stat_deltas WHERE play_id=?", request.playId),
        matchups: this.repo.all("SELECT * FROM play_line_matchups WHERE play_id=?", request.playId), state };
      const restored = { ...before.state, version: state.version + 1, updated_at: new Date().toISOString() };
      const columns = Object.keys(state).filter(key => key !== "game_id");
      this.repo.db.prepare(`UPDATE game_state SET ${columns.map(key => `${key}=?`).join(",")} WHERE game_id=?`).run(...columns.map(key => restored[key] ?? null), game.id);
      for (const table of ["play_stat_deltas", "play_line_matchups", "play_participants", "play_details", "play_undo_snapshots"])
        this.repo.db.prepare(`DELETE FROM ${table} WHERE play_id=?`).run(request.playId);
      this.repo.db.prepare("DELETE FROM plays WHERE id=?").run(request.playId);
      if (before.source === "snapshot") {
        this.repo.db.prepare("DELETE FROM game_player_state WHERE game_id=?").run(game.id);
        for (const row of before.playerState) this.repo.insert("game_player_state", row);
      }
      this.repo.db.prepare("UPDATE games SET status=?,ended_at=? WHERE id=?").run(before.game.status, before.game.ended_at, game.id);
      this.repo.rebuildGameStats(game.id);
      this.repo.resolveBracket();
      // Clear a scheduled next-round participant when its source is no longer final.
      this.repo.db.prepare(`UPDATE games SET home_team_id=NULL WHERE status='scheduled' AND id IN (SELECT game_id FROM bracket_slots WHERE season_id=? AND side='Home' AND source_type='winner' AND resolved_team_id IS NULL)`).run(game.season_id);
      this.repo.db.prepare(`UPDATE games SET away_team_id=NULL WHERE status='scheduled' AND id IN (SELECT game_id FROM bracket_slots WHERE season_id=? AND side='Away' AND source_type='winner' AND resolved_team_id IS NULL)`).run(game.season_id);
      this.repo.insert("audit_log", { id: randomUUID(), action: "undo_last_entry", entity_type: "play", entity_id: request.playId,
        season_id: game.season_id, game_id: game.id, before_json: JSON.stringify(archived), after_json: JSON.stringify(restored), reason: "Game Settings: undo last logged entry" });
      return { ok: true, version: restored.version, removedPlayId: request.playId };
    }).immediate();
  }
}
