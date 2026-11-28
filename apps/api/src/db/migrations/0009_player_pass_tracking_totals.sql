-- Aggregate observed pass-tracking events; never infer a guard from the tackler.

ALTER TABLE player_game_stats ADD COLUMN qb_pressures_taken INTEGER NOT NULL DEFAULT 0;

ALTER TABLE player_game_stats ADD COLUMN qb_hits_taken INTEGER NOT NULL DEFAULT 0;

ALTER TABLE player_game_stats ADD COLUMN qb_hits INTEGER NOT NULL DEFAULT 0;

ALTER TABLE player_game_stats ADD COLUMN blitzes INTEGER NOT NULL DEFAULT 0;

ALTER TABLE player_game_stats ADD COLUMN targets_against INTEGER NOT NULL DEFAULT 0;

ALTER TABLE player_game_stats ADD COLUMN completions_against INTEGER NOT NULL DEFAULT 0;

ALTER TABLE player_game_stats ADD COLUMN yards_against REAL NOT NULL DEFAULT 0;

-- Populate existing summaries only from recorded events and stable participant IDs.
UPDATE player_game_stats SET
 qb_pressures_taken=(SELECT count(*) FROM plays p WHERE p.game_id=player_game_stats.game_id AND p.offense_team_id=player_game_stats.team_id
   AND p.is_conversion=0 AND p.qb_pressures=1 AND EXISTS(SELECT 1 FROM play_participants a WHERE a.play_id=p.id AND a.player_id=player_game_stats.player_id AND a.team_id=player_game_stats.team_id AND a.role IN ('passer','runner'))),
 qb_hits_taken=(SELECT count(*) FROM plays p WHERE p.game_id=player_game_stats.game_id AND p.offense_team_id=player_game_stats.team_id
   AND p.is_conversion=0 AND p.qb_hits=1 AND EXISTS(SELECT 1 FROM play_participants a WHERE a.play_id=p.id AND a.player_id=player_game_stats.player_id AND a.team_id=player_game_stats.team_id AND a.role IN ('passer','runner'))),
 qb_hits=(SELECT count(*) FROM plays p WHERE p.game_id=player_game_stats.game_id AND p.defense_team_id=player_game_stats.team_id
   AND p.is_conversion=0 AND p.qb_hits=1 AND EXISTS(SELECT 1 FROM play_participants a WHERE a.play_id=p.id AND a.player_id=player_game_stats.player_id AND a.team_id=player_game_stats.team_id AND a.role IN ('qb_hitter'))),
 blitzes=(SELECT count(*) FROM plays p WHERE p.game_id=player_game_stats.game_id AND p.defense_team_id=player_game_stats.team_id
   AND p.is_conversion=0 AND p.blitz=1 AND EXISTS(SELECT 1 FROM play_participants a WHERE a.play_id=p.id AND a.player_id=player_game_stats.player_id AND a.team_id=player_game_stats.team_id AND a.role IN ('blitz_rusher'))),
 targets_against=(SELECT count(*) FROM plays p WHERE p.game_id=player_game_stats.game_id AND p.defense_team_id=player_game_stats.team_id
   AND p.is_conversion=0 AND lower(p.play_type)='pass' AND p.is_sack=0 AND EXISTS(SELECT 1 FROM play_participants t WHERE t.play_id=p.id AND t.role='target') AND EXISTS(SELECT 1 FROM play_participants a WHERE a.play_id=p.id AND a.player_id=player_game_stats.player_id AND a.team_id=player_game_stats.team_id AND a.role IN ('covering_defender'))),
 completions_against=(SELECT count(*) FROM plays p WHERE p.game_id=player_game_stats.game_id AND p.defense_team_id=player_game_stats.team_id
   AND p.is_conversion=0 AND lower(p.play_type)='pass' AND p.is_sack=0 AND EXISTS(SELECT 1 FROM play_participants t WHERE t.play_id=p.id AND t.role='target') AND p.is_complete=1 AND EXISTS(SELECT 1 FROM play_participants a WHERE a.play_id=p.id AND a.player_id=player_game_stats.player_id AND a.team_id=player_game_stats.team_id AND a.role IN ('covering_defender'))),
 yards_against=(SELECT coalesce(sum(p.yards),0) FROM plays p WHERE p.game_id=player_game_stats.game_id AND p.defense_team_id=player_game_stats.team_id
   AND p.is_conversion=0 AND lower(p.play_type)='pass' AND p.is_sack=0 AND EXISTS(SELECT 1 FROM play_participants t WHERE t.play_id=p.id AND t.role='target') AND p.is_complete=1 AND EXISTS(SELECT 1 FROM play_participants a WHERE a.play_id=p.id AND a.player_id=player_game_stats.player_id AND a.team_id=player_game_stats.team_id AND a.role IN ('covering_defender')));

DROP VIEW player_season_stats;
CREATE VIEW IF NOT EXISTS player_season_stats AS
WITH scoped AS (
 SELECT p.*,g.season_id,'regular' AS scope FROM player_game_stats p JOIN games g ON g.id=p.game_id WHERE g.status='final' AND g.stage='regular'
 UNION ALL SELECT p.*,g.season_id,'postseason' FROM player_game_stats p JOIN games g ON g.id=p.game_id WHERE g.status='final' AND g.stage='playoffs'
 UNION ALL SELECT p.*,g.season_id,'combined' FROM player_game_stats p JOIN games g ON g.id=p.game_id WHERE g.status='final'
)
SELECT s.season_id,s.scope,s.player_id,s.team_id,count(DISTINCT s.game_id) AS games_with_recorded_participation,
 sum(s.qb_pressures_taken) AS qb_pressures_taken,
 sum(s.qb_hits_taken) AS qb_hits_taken,
 sum(s.qb_hits) AS qb_hits,
 sum(s.blitzes) AS blitzes,
 sum(s.targets_against) AS targets_against,
 sum(s.completions_against) AS completions_against,
 sum(s.yards_against) AS yards_against,
 sum(s.carries) AS carries,
 sum(s.rushing_yards) AS rushing_yards,
 sum(s.rushing_touchdowns) AS rushing_touchdowns,
 sum(s.rushing_fumbles) AS rushing_fumbles,
 sum(s.rushing_fumbles_lost) AS rushing_fumbles_lost,
 sum(s.rushing_first_downs) AS rushing_first_downs,
 sum(s.jukes) AS jukes,
 sum(s.broken_tackles) AS broken_tackles,
 sum(s.negative_rushes) AS negative_rushes,
 sum(s.rushes_5_plus) AS rushes_5_plus,
 sum(s.rushes_10_plus) AS rushes_10_plus,
 sum(s.rushes_20_plus) AS rushes_20_plus,
 sum(s.rushes_30_plus) AS rushes_30_plus,
 sum(s.rushes_50_plus) AS rushes_50_plus,
 max(s.longest_rush) AS longest_rush,
 sum(s.ol_wins) AS ol_wins,
 sum(s.ol_losses) AS ol_losses,
 sum(s.lead_blocks) AS lead_blocks,
 sum(s.dl_wins) AS dl_wins,
 sum(s.dl_losses) AS dl_losses,
 sum(s.tackles) AS tackles,
 sum(s.tackles_for_loss) AS tackles_for_loss,
 sum(s.defensive_sacks) AS defensive_sacks,
 sum(s.forced_fumbles) AS forced_fumbles,
 sum(s.fumble_recoveries) AS fumble_recoveries,
 sum(s.defensive_interceptions) AS defensive_interceptions,
 sum(s.deflections) AS deflections,
 sum(s.fumble_return_yards) AS fumble_return_yards,
 sum(s.fumble_return_touchdowns) AS fumble_return_touchdowns,
 sum(s.interception_return_yards) AS interception_return_yards,
 sum(s.interception_return_touchdowns) AS interception_return_touchdowns,
 sum(s.safeties_forced) AS safeties_forced,
 sum(s.targets) AS targets,
 sum(s.receptions) AS receptions,
 sum(s.receiving_yards) AS receiving_yards,
 sum(s.receiving_touchdowns) AS receiving_touchdowns,
 sum(s.receiving_first_downs) AS receiving_first_downs,
 sum(s.receiving_fumbles) AS receiving_fumbles,
 sum(s.receiving_fumbles_lost) AS receiving_fumbles_lost,
 sum(s.yac) AS yac,
 max(s.longest_reception) AS longest_reception,
 sum(s.receptions_20_plus) AS receptions_20_plus,
 sum(s.passing_attempts) AS passing_attempts,
 sum(s.passing_completions) AS passing_completions,
 sum(s.passing_yards) AS passing_yards,
 sum(s.passing_touchdowns) AS passing_touchdowns,
 sum(s.interceptions_thrown) AS interceptions_thrown,
 sum(s.sacks_taken) AS sacks_taken,
 sum(s.sack_yards_lost) AS sack_yards_lost,
 max(s.longest_pass) AS longest_pass,sum(s.passing_completions)*100.0/nullif(sum(s.passing_attempts),0) AS completion_percentage,
 sum(s.rushing_yards)*1.0/nullif(sum(s.carries),0) AS rushing_average,
 sum(s.receiving_yards)*1.0/nullif(sum(s.receptions),0) AS receiving_average
FROM scoped s GROUP BY s.season_id,s.scope,s.player_id,s.team_id;


DROP VIEW player_career_stats;
CREATE VIEW IF NOT EXISTS player_career_stats AS
SELECT s.player_id,count(DISTINCT s.game_id) AS games_with_recorded_participation,
 sum(s.qb_pressures_taken) AS qb_pressures_taken,
 sum(s.qb_hits_taken) AS qb_hits_taken,
 sum(s.qb_hits) AS qb_hits,
 sum(s.blitzes) AS blitzes,
 sum(s.targets_against) AS targets_against,
 sum(s.completions_against) AS completions_against,
 sum(s.yards_against) AS yards_against,
 sum(s.carries) AS carries,
 sum(s.rushing_yards) AS rushing_yards,
 sum(s.rushing_touchdowns) AS rushing_touchdowns,
 sum(s.rushing_fumbles) AS rushing_fumbles,
 sum(s.rushing_fumbles_lost) AS rushing_fumbles_lost,
 sum(s.rushing_first_downs) AS rushing_first_downs,
 sum(s.jukes) AS jukes,
 sum(s.broken_tackles) AS broken_tackles,
 sum(s.negative_rushes) AS negative_rushes,
 sum(s.rushes_5_plus) AS rushes_5_plus,
 sum(s.rushes_10_plus) AS rushes_10_plus,
 sum(s.rushes_20_plus) AS rushes_20_plus,
 sum(s.rushes_30_plus) AS rushes_30_plus,
 sum(s.rushes_50_plus) AS rushes_50_plus,
 max(s.longest_rush) AS longest_rush,
 sum(s.ol_wins) AS ol_wins,
 sum(s.ol_losses) AS ol_losses,
 sum(s.lead_blocks) AS lead_blocks,
 sum(s.dl_wins) AS dl_wins,
 sum(s.dl_losses) AS dl_losses,
 sum(s.tackles) AS tackles,
 sum(s.tackles_for_loss) AS tackles_for_loss,
 sum(s.defensive_sacks) AS defensive_sacks,
 sum(s.forced_fumbles) AS forced_fumbles,
 sum(s.fumble_recoveries) AS fumble_recoveries,
 sum(s.defensive_interceptions) AS defensive_interceptions,
 sum(s.deflections) AS deflections,
 sum(s.fumble_return_yards) AS fumble_return_yards,
 sum(s.fumble_return_touchdowns) AS fumble_return_touchdowns,
 sum(s.interception_return_yards) AS interception_return_yards,
 sum(s.interception_return_touchdowns) AS interception_return_touchdowns,
 sum(s.safeties_forced) AS safeties_forced,
 sum(s.targets) AS targets,
 sum(s.receptions) AS receptions,
 sum(s.receiving_yards) AS receiving_yards,
 sum(s.receiving_touchdowns) AS receiving_touchdowns,
 sum(s.receiving_first_downs) AS receiving_first_downs,
 sum(s.receiving_fumbles) AS receiving_fumbles,
 sum(s.receiving_fumbles_lost) AS receiving_fumbles_lost,
 sum(s.yac) AS yac,
 max(s.longest_reception) AS longest_reception,
 sum(s.receptions_20_plus) AS receptions_20_plus,
 sum(s.passing_attempts) AS passing_attempts,
 sum(s.passing_completions) AS passing_completions,
 sum(s.passing_yards) AS passing_yards,
 sum(s.passing_touchdowns) AS passing_touchdowns,
 sum(s.interceptions_thrown) AS interceptions_thrown,
 sum(s.sacks_taken) AS sacks_taken,
 sum(s.sack_yards_lost) AS sack_yards_lost,
 max(s.longest_pass) AS longest_pass,sum(s.passing_completions)*100.0/nullif(sum(s.passing_attempts),0) AS completion_percentage
FROM player_game_stats s JOIN games g ON g.id=s.game_id WHERE g.status='final' GROUP BY s.player_id;
