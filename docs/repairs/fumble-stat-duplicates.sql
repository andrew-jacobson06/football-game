-- Stop the API, save DB Browser's pending changes, and back up football.sqlite.
-- Execute this ENTIRE script together. It is safe to run again.
-- No roster assignments, play descriptions, scores, or valid summary rows change.
SAVEPOINT repair_fumble_stat_duplicates;

DROP TABLE IF EXISTS temp.defensive_fumble_recoveries;
DROP TABLE IF EXISTS temp.fumble_recovery_repairs;
CREATE TEMP TABLE defensive_fumble_recoveries AS
SELECT r.id AS participant_id, r.play_id, r.player_id, r.team_id AS wrong_team_id,
       p.defense_team_id AS correct_team_id, p.game_id
FROM play_participants r
JOIN plays p ON p.id = r.play_id
WHERE r.role = 'recoverer'
  AND p.is_fumble = 1 AND p.is_conversion = 0
  -- Independent evidence: the named recoverer is also the defensive tackler.
  AND EXISTS (
    SELECT 1 FROM play_participants d
    WHERE d.play_id = p.id AND d.player_id = r.player_id
      AND d.team_id = p.defense_team_id AND d.role = 'tackler'
  )
  -- Do not guess when the same play also names them as an offensive actor.
  AND NOT EXISTS (
    SELECT 1 FROM play_participants a
    WHERE a.play_id = p.id AND a.player_id = r.player_id
      AND a.role IN ('runner', 'passer', 'target', 'blocker', 'lead_blocker')
  );

CREATE TEMP TABLE fumble_recovery_repairs AS
SELECT * FROM defensive_fumble_recoveries WHERE wrong_team_id <> correct_team_id;

-- If a correct recovery role already exists, remove only its erroneous twin.
DELETE FROM play_participants AS bad
WHERE bad.id IN (SELECT participant_id FROM fumble_recovery_repairs)
  AND EXISTS (
    SELECT 1 FROM play_participants good
    JOIN fumble_recovery_repairs fix ON fix.participant_id = bad.id
    WHERE good.play_id = bad.play_id AND good.player_id = bad.player_id
      AND good.role = 'recoverer' AND good.team_id = fix.correct_team_id
  );
UPDATE play_participants
SET team_id = (
  SELECT correct_team_id FROM fumble_recovery_repairs fix
  WHERE fix.participant_id = play_participants.id
)
WHERE id IN (SELECT participant_id FROM fumble_recovery_repairs);

-- Correct normalized lost-fumble flags; original payloads/text remain intact.
UPDATE plays SET fumble_lost = 1, is_turnover = 1, turnover_type = 'fumble'
WHERE id IN (SELECT play_id FROM defensive_fumble_recoveries);

-- The old builder copied the entire game total to BOTH rows. Keep the valid
-- row unchanged; do not add the duplicate's numbers onto it.
DELETE FROM player_game_stats AS bad
WHERE EXISTS (
  SELECT 1 FROM fumble_recovery_repairs fix
  JOIN player_game_stats good ON good.game_id = fix.game_id
    AND good.player_id = fix.player_id AND good.team_id = fix.correct_team_id
  WHERE bad.game_id = fix.game_id AND bad.player_id = fix.player_id
    AND bad.team_id = fix.wrong_team_id
)
AND NOT EXISTS (
  SELECT 1 FROM play_participants a JOIN plays p ON p.id = a.play_id
  WHERE p.game_id = bad.game_id AND p.is_conversion = 0
    AND a.player_id = bad.player_id AND a.team_id = bad.team_id
)
AND NOT EXISTS (
  SELECT 1 FROM play_line_matchups m JOIN plays p ON p.id = m.play_id
  WHERE p.game_id = bad.game_id AND p.is_conversion = 0 AND (
    (m.offense_player_id = bad.player_id AND m.offense_team_id = bad.team_id) OR
    (m.defense_player_id = bad.player_id AND m.defense_team_id = bad.team_id)
  )
);

UPDATE team_game_stats
SET interceptions_thrown = (
  SELECT count(*) FROM plays p
  WHERE p.game_id = team_game_stats.game_id AND p.offense_team_id = team_game_stats.team_id
    AND p.is_conversion = 0 AND p.turnover_type = 'interception'
), interceptions_made = (
  SELECT count(*) FROM plays p
  WHERE p.game_id = team_game_stats.game_id AND p.defense_team_id = team_game_stats.team_id
    AND p.is_conversion = 0 AND p.turnover_type = 'interception'
), fumbles_lost = (
  SELECT coalesce(sum(p.fumble_lost), 0) FROM plays p
  WHERE p.game_id = team_game_stats.game_id AND p.offense_team_id = team_game_stats.team_id AND p.is_conversion = 0
), fumbles_recovered = (
  SELECT coalesce(sum(p.fumble_lost), 0) FROM plays p
  WHERE p.game_id = team_game_stats.game_id AND p.defense_team_id = team_game_stats.team_id AND p.is_conversion = 0
)
WHERE game_id IN (SELECT game_id FROM defensive_fumble_recoveries);

RELEASE SAVEPOINT repair_fumble_stat_duplicates;

-- An empty result means there are no remaining duplicate player/game teams.
-- Remaining rows need investigation; this script deliberately doesn't guess.
SELECT p.display_name AS player, g.legacy_game_number AS game,
       s.display_name AS season, l.name AS league,
       count(*) AS team_rows, group_concat(ts.abbreviation, ', ') AS teams
FROM player_game_stats x
JOIN players p ON p.id = x.player_id
JOIN games g ON g.id = x.game_id
JOIN seasons s ON s.id = g.season_id
JOIN leagues l ON l.id = s.league_id
JOIN team_seasons ts ON ts.season_id = g.season_id AND ts.team_id = x.team_id
GROUP BY x.game_id, x.player_id
HAVING count(*) > 1;
