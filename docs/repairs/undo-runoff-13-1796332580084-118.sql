-- Undo ONLY runoff #118, which advanced Game 13 from Q2 0:01 to Q3 15:00.
-- Stop the API, save pending DB Browser changes, and back up the database.
-- Run this ENTIRE file together, then Write Changes, restart API, and reload.
-- The clock is restored RUNNING. Call a timeout before choosing another play
-- if you want to snap at 0:01 rather than allowing runoff to end the half again.
PRAGMA foreign_keys = ON;
SAVEPOINT undo_game13_runoff;
DROP TABLE IF EXISTS temp.undo_runoff_timeouts;
DROP TABLE IF EXISTS temp.undo_game13_runoff;

-- Timeout callers are recorded as player=Home/Away; support team abbreviations
-- and older nested payloads too. Refuse unknown callers rather than guessing.
CREATE TEMP TABLE undo_runoff_timeouts AS
SELECT p.id,
  CASE lower(trim(coalesce(
    json_extract(d.original_payload_json,'$.player'),
    json_extract(d.original_payload_json,'$.Player'),
    json_extract(d.original_payload_json,'$.record.player'),'')))
    WHEN 'home' THEN 'Home' WHEN 'away' THEN 'Away'
    WHEN lower(h.abbreviation) THEN 'Home'
    WHEN lower(a.abbreviation) THEN 'Away'
    ELSE NULL END AS caller
FROM plays p JOIN games g ON g.id=p.game_id
LEFT JOIN play_details d ON d.play_id=p.id
LEFT JOIN team_seasons h ON h.season_id=g.season_id AND h.team_id=g.home_team_id
LEFT JOIN team_seasons a ON a.season_id=g.season_id AND a.team_id=g.away_team_id
WHERE p.game_id='906723c0-e47a-4765-b045-a1cc6709e91a'
  AND p.sequence<118 AND p.period_before IN (1,2)
  AND lower(p.play_type)='timeout';

CREATE TEMP TABLE undo_game13_runoff AS
SELECT p.*, previous.id AS previous_play_id, previous.ball_before AS restore_previous,
       json_extract(d.original_payload_json,'$.clockMode') AS restore_mode,
       3-(SELECT count(*) FROM undo_runoff_timeouts WHERE caller='Home') AS restore_home_timeouts,
       3-(SELECT count(*) FROM undo_runoff_timeouts WHERE caller='Away') AS restore_away_timeouts
FROM plays p JOIN games g ON g.id=p.game_id
JOIN game_state s ON s.game_id=p.game_id
JOIN play_details d ON d.play_id=p.id
JOIN plays previous ON previous.game_id=p.game_id AND previous.sequence=p.sequence-1
WHERE p.id='13-1796332580084-118'
  AND p.game_id='906723c0-e47a-4765-b045-a1cc6709e91a'
  AND p.sequence=118 AND p.play_type='Clock Runoff' AND p.result='Clock Runoff'
  AND p.yards=0 AND p.is_conversion=0 AND p.touchdown_play_id IS NULL
  AND p.period_before=2 AND p.seconds_before=1 AND p.period_after=3 AND p.seconds_after=900
  AND p.play_length=1
  AND previous.id='13-1796332557213-117' AND previous.play_type='Pass' AND previous.result='First Down'
  AND previous.period_before=2 AND previous.seconds_before=6
  AND previous.period_after=2 AND previous.seconds_after=1
  AND previous.offense_team_id=p.offense_team_id AND previous.ball_after=p.ball_before
  AND previous.home_score_after=p.home_score_after AND previous.away_score_after=p.away_score_after
  AND p.down_before IS NOT NULL AND p.distance_before IS NOT NULL AND p.ball_before IS NOT NULL AND p.drive_start IS NOT NULL
  AND p.offense_team_id IN (g.home_team_id,g.away_team_id)
  AND json_extract(d.original_payload_json,'$.clockMode') IN ('Normal','No Huddle','Hurry Up','Chew Clock')
  AND g.status='live' AND s.phase='playing' AND s.period=3 AND s.seconds_remaining=900
  AND s.home_score=p.home_score_after AND s.away_score=p.away_score_after
  AND s.home_timeouts=3 AND s.away_timeouts=3
  AND s.down=1 AND s.distance=10
  AND s.possession_team_id IN (g.home_team_id,g.away_team_id)
  AND s.ball_on=CASE WHEN s.possession_team_id=g.home_team_id THEN 25 ELSE 75 END
  AND s.last_play_id=p.id AND s.prepared_play_type IS NULL AND s.clock_running=0
  AND s.pending_conversion_team_id IS NULL AND s.pending_action IS NULL
  AND s.overtime_period IS NULL AND s.overtime_phase IS NULL
  AND NOT EXISTS(SELECT 1 FROM plays newer WHERE newer.game_id=p.game_id AND newer.sequence>p.sequence)
  AND NOT EXISTS(SELECT 1 FROM plays child WHERE child.touchdown_play_id=p.id)
  AND NOT EXISTS(SELECT 1 FROM play_participants participant WHERE participant.play_id=p.id)
  AND NOT EXISTS(SELECT 1 FROM play_line_matchups matchup WHERE matchup.play_id=p.id)
  AND NOT EXISTS(SELECT 1 FROM play_stat_deltas delta WHERE delta.play_id=p.id)
  AND NOT EXISTS(SELECT 1 FROM undo_runoff_timeouts WHERE caller IS NULL)
  AND (SELECT count(*) FROM undo_runoff_timeouts WHERE caller='Home')<=3
  AND (SELECT count(*) FROM undo_runoff_timeouts WHERE caller='Away')<=3;

-- Restore the state before the halftime reset, retaining the real completed pass.
UPDATE game_state SET
  (phase,period,seconds_remaining,down,distance,ball_on,previous_ball_on,
   drive_start,possession_team_id,home_score,away_score,last_play_id,
   home_timeouts,away_timeouts,clock_mode) =
  (SELECT 'playing',period_before,seconds_before,down_before,distance_before,
    ball_before,restore_previous,drive_start,offense_team_id,home_score_after,
    away_score_after,previous_play_id,restore_home_timeouts,restore_away_timeouts,
    restore_mode FROM undo_game13_runoff),
  clock_running=1, prepared_play_type=NULL, version=version+1,
  updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE game_id IN (SELECT game_id FROM undo_game13_runoff);
DELETE FROM play_details WHERE play_id IN (SELECT id FROM undo_game13_runoff);
DELETE FROM plays WHERE id IN (SELECT id FROM undo_game13_runoff);

-- Remove just the runoff's possession second. All player/yardage totals remain.
UPDATE team_game_stats SET possession_seconds=
  CASE WHEN EXISTS(SELECT 1 FROM plays p WHERE p.game_id=team_game_stats.game_id
    AND p.offense_team_id=team_game_stats.team_id AND p.is_conversion=0 AND p.play_length IS NULL)
  THEN NULL ELSE (SELECT coalesce(sum(p.play_length),0) FROM plays p
    WHERE p.game_id=team_game_stats.game_id AND p.offense_team_id=team_game_stats.team_id AND p.is_conversion=0) END,
  source_game_version=(SELECT version FROM game_state WHERE game_id=team_game_stats.game_id)
WHERE game_id IN (SELECT game_id FROM undo_game13_runoff);
UPDATE player_game_stats SET source_game_version=(SELECT version FROM game_state WHERE game_id=player_game_stats.game_id)
WHERE game_id IN (SELECT game_id FROM undo_game13_runoff);
RELEASE SAVEPOINT undo_game13_runoff;

SELECT CASE WHEN EXISTS(SELECT 1 FROM undo_game13_runoff)
  THEN 'Undone: only runoff #118 removed. Pass #117 retained. Restored Q2 0:01, pre-halftime possession, field state and timeout balances. Clock RUNNING.'
  ELSE 'NO CHANGES: target/state no longer matches, a newer event exists, or timeout history cannot be verified.' END AS result;
