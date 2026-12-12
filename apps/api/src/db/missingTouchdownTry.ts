import { randomUUID } from 'node:crypto';
import { touchdownTryCanChangeOutcome } from '../../../web/src/components/league/gameplay/engine/conversions.js';
import type { LeagueGame } from '../../../web/src/components/league/types.js';
import type { LeagueRepository } from './leagueRepository.js';
import { StaleGameStateError } from './gameTransactions.js';

/** Restores only a missing, outcome-relevant untimed try; never deletes the touchdown. */
export class MissingTouchdownTry {
  constructor(readonly repo: LeagueRepository) {}
  preview(id: string) {
    const game = this.repo.game(id), state = this.repo.one('SELECT * FROM game_state WHERE game_id=?', game.id)!;
    const play = this.repo.one('SELECT * FROM plays WHERE game_id=? ORDER BY sequence DESC LIMIT 1', game.id);
    const side = play?.offense_team_id === game.home_team_id ? 'Home' : 'Away';
    const eligible = Boolean(game.status === 'final' && state.phase === 'final' && !state.pending_conversion_team_id &&
      state.seconds_remaining === 0 && state.period >= 4 && play?.is_touchdown && !play.is_conversion &&
      play.seconds_after === 0 && play.period_before >= 4 && play.home_score_after === state.home_score && play.away_score_after === state.away_score &&
      [game.home_team_id, game.away_team_id].includes(play.offense_team_id) &&
      touchdownTryCanChangeOutcome({ HomeScore: state.home_score, AwayScore: state.away_score }, side) &&
      !this.repo.one('SELECT id FROM plays WHERE touchdown_play_id=? AND is_conversion=1', play.id));
    let reason: string | null = null;
    if (eligible) {
      if (this.repo.one('SELECT id FROM seasons WHERE league_id=? AND season_number>? LIMIT 1', this.repo.season().league_id, this.repo.season().season_number)) reason = 'A later season has already started.';
      else if (game.stage === 'regular' && this.repo.one('SELECT id FROM playoff_seedings WHERE season_id=? LIMIT 1', game.season_id)) reason = 'Playoff seeds have already been set from these results.';
      else if (this.repo.one(`WITH RECURSIVE dependent(id) AS (
        SELECT game_id FROM bracket_slots WHERE source_game_id=? UNION SELECT b.game_id FROM bracket_slots b JOIN dependent d ON b.source_game_id=d.id)
        SELECT g.id FROM games g JOIN dependent d ON d.id=g.id WHERE g.status<>'scheduled' LIMIT 1`, game.id)) reason = 'A dependent playoff game has already started.';
    }
    return { eligible, available: eligible && !reason, reason, version: state.version, touchdownPlayId: eligible ? play!.id as string : null, team: side as 'Home' | 'Away' };
  }
  resume(id: string, request: { expectedVersion: number; touchdownPlayId: string }) {
    return this.repo.db.transaction(() => {
      const preview = this.preview(id);
      if (request.expectedVersion !== preview.version || request.touchdownPlayId !== preview.touchdownPlayId) throw new StaleGameStateError('Game changed. Reload before resuming its try.');
      if (!preview.available) throw new Error(preview.reason ?? 'This game does not have an outcome-relevant missing try.');
      const game = this.repo.game(id), state = this.repo.one('SELECT * FROM game_state WHERE game_id=?', game.id)!;
      const current = this.repo.games().find(row => row.DatabaseId === game.id)! as LeagueGame;
      const { PendingConversion: _pending, ...resume } = current;
      const pending = { team: preview.team, choice: 'choose' as const, quarter: state.period, touchdownPlayId: preview.touchdownPlayId!, resume };
      const teamId = preview.team === 'Home' ? game.home_team_id : game.away_team_id;
      this.repo.db.prepare(`UPDATE game_state SET phase='pending_conversion',possession_team_id=?,ball_on=?,down=1,distance=2,
        pending_conversion_team_id=?,pending_action=?,clock_running=0,clock_mode='Normal',prepared_play_type=NULL,
        overtime_phase=CASE WHEN overtime_period IS NOT NULL THEN 'playing' ELSE overtime_phase END,
        version=version+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE game_id=?`)
        .run(teamId, preview.team === 'Home' ? 100 : 0, teamId, JSON.stringify(pending), game.id);
      this.repo.db.prepare("UPDATE games SET status='live',ended_at=NULL WHERE id=?").run(game.id);
      this.repo.resolveBracket();
      // Scheduled downstream slots must no longer advertise a settled winner.
      for (const side of ['Home', 'Away']) this.repo.db.prepare(`UPDATE games SET ${side === 'Home' ? 'home_team_id' : 'away_team_id'}=NULL
        WHERE status='scheduled' AND id IN (SELECT game_id FROM bracket_slots WHERE season_id=? AND side=? AND source_type='winner' AND resolved_team_id IS NULL)`).run(game.season_id,side);
      this.repo.insert('audit_log', { id: randomUUID(), action: 'resume_missing_touchdown_try', entity_type: 'game', entity_id: game.id,
        season_id: game.season_id, game_id: game.id, before_json: JSON.stringify({ game, state }), after_json: JSON.stringify(pending), reason: 'Complete outcome-relevant untimed try after an expired-clock touchdown' });
      return { gameState: this.repo.games().find(row => row.DatabaseId === game.id)! };
    }).immediate();
  }
}
