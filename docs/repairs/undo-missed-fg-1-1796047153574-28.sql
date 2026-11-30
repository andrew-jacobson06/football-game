-- One-off undo for the missed FG at Q1 3:22, game 2aa79415-7d45-4131-b8df-9765e5800449.
-- Stop the API, save pending DB Browser changes, and back up the database first.
-- Execute this ENTIRE file together, then click Write Changes and reload the app.
-- If any guard fails, this script changes nothing. Re-running it changes nothing.
PRAGMA foreign_keys = ON;
SAVEPOINT undo_accidental_missed_fg;
DROP TABLE IF EXISTS temp.undo_missed_fg;
CREATE TEMP TABLE undo_missed_fg AS
SELECT p.*, previous.id AS previous_play_id,
       previous.ball_before AS previous_ball_on,
       previous.home_score_after AS restore_home_score,
       previous.away_score_after AS restore_away_score
FROM plays p
JOIN games g ON g.id=p.game_id
JOIN game_state s ON s.game_id=p.game_id
JOIN plays previous ON previous.game_id=p.game_id AND previous.sequence=p.sequence-1
WHERE p.id='1-1796047153574-28'
  AND p.game_id='2aa79415-7d45-4131-b8df-9765e5800449'
  AND previous.id='1-1796047140047-27'
  AND p.sequence=28 AND p.play_type='Field Goal' AND p.result='Missed FG'
  AND p.is_conversion=0 AND p.touchdown_play_id IS NULL
  AND p.period_before=1 AND p.period_after=1
  AND p.seconds_before=202 AND p.seconds_after=194
  AND previous.period_after=p.period_before AND previous.seconds_after=p.seconds_before
  AND previous.ball_after=p.ball_before
  AND p.down_before IS NOT NULL AND p.distance_before IS NOT NULL AND p.drive_start IS NOT NULL
  AND p.offense_team_id IN (g.home_team_id,g.away_team_id)
  AND previous.home_score_after=p.home_score_after AND previous.away_score_after=p.away_score_after
  AND g.status='live' AND s.phase='playing' AND s.period=1 AND s.seconds_remaining=194
  AND s.home_score=p.home_score_after AND s.away_score=p.away_score_after
  AND s.possession_team_id=p.defense_team_id AND s.ball_on=p.ball_after
  AND s.last_play_id=p.id AND s.pending_conversion_team_id IS NULL AND s.pending_action IS NULL
  AND s.overtime_period IS NULL AND s.overtime_phase IS NULL
  AND NOT EXISTS(SELECT 1 FROM plays newer WHERE newer.game_id=p.game_id AND newer.sequence>p.sequence)
  AND NOT EXISTS(SELECT 1 FROM plays child WHERE child.touchdown_play_id=p.id)
  -- This is an unnamed team kicking event. Refuse a play with personal stat effects.
  AND NOT EXISTS(SELECT 1 FROM play_participants a WHERE a.play_id=p.id)
  AND NOT EXISTS(SELECT 1 FROM play_line_matchups m WHERE m.play_id=p.id)
  AND NOT EXISTS(SELECT 1 FROM play_stat_deltas d WHERE d.play_id=p.id);

-- Move the last-play FK before deleting the kick; advance the state version so
-- stale browser requests cannot overwrite the restored position.
UPDATE game_state
SET (phase,period,seconds_remaining,down,distance,ball_on,previous_ball_on,
     drive_start,possession_team_id,home_score,away_score,last_play_id) =
    (SELECT 'playing',period_before,seconds_before,down_before,distance_before,
            ball_before,previous_ball_on,drive_start,offense_team_id,
            restore_home_score,restore_away_score,previous_play_id
     FROM undo_missed_fg),
    version=version+1,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE game_id IN (SELECT game_id FROM undo_missed_fg);
DELETE FROM play_details WHERE play_id IN (SELECT id FROM undo_missed_fg);
DELETE FROM plays WHERE id IN (SELECT id FROM undo_missed_fg);

-- The kick changed only kicking counters and possession time. Restore these
-- from the remaining plays; preserve every rushing/passing/defensive total.
UPDATE team_game_stats
SET field_goal_attempts=(SELECT count(*) FROM plays p
      WHERE p.game_id=team_game_stats.game_id AND p.offense_team_id=team_game_stats.team_id
        AND p.is_conversion=0 AND p.play_type='Field Goal'),
    field_goals_made=(SELECT count(*) FROM plays p
      WHERE p.game_id=team_game_stats.game_id AND p.offense_team_id=team_game_stats.team_id
        AND p.is_conversion=0 AND p.play_type='Field Goal' AND p.result='Kick FG'),
    possession_seconds=CASE WHEN EXISTS(SELECT 1 FROM plays p
      WHERE p.game_id=team_game_stats.game_id AND p.offense_team_id=team_game_stats.team_id
        AND p.is_conversion=0 AND p.play_length IS NULL) THEN NULL
      ELSE (SELECT coalesce(sum(p.play_length),0) FROM plays p
        WHERE p.game_id=team_game_stats.game_id AND p.offense_team_id=team_game_stats.team_id AND p.is_conversion=0) END,
    source_game_version=(SELECT version FROM game_state WHERE game_id=team_game_stats.game_id)
WHERE game_id IN (SELECT game_id FROM undo_missed_fg);
UPDATE player_game_stats
SET source_game_version=(SELECT version FROM game_state WHERE game_id=player_game_stats.game_id)
WHERE game_id IN (SELECT game_id FROM undo_missed_fg);
RELEASE SAVEPOINT undo_accidental_missed_fg;

SELECT CASE WHEN EXISTS(SELECT 1 FROM undo_missed_fg)
       THEN 'Undone: missed FG removed. Restored Q1 3:22 and the pre-kick possession/down/ball position.'
       ELSE 'NO CHANGES: the target kick is missing, is no longer the last play, or game state does not match. Do not delete other rows.' END AS result;
