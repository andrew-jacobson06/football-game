-- Kicking traits are separate from quarterback accuracy and arm strength.
ALTER TABLE player_season_ratings ADD COLUMN leg_strength REAL CHECK(leg_strength BETWEEN 0 AND 100);
ALTER TABLE player_season_ratings ADD COLUMN kick_accuracy REAL CHECK(kick_accuracy BETWEEN 0 AND 100);
ALTER TABLE player_season_ratings ADD COLUMN clutch REAL CHECK(clutch BETWEEN 0 AND 100);
CREATE TABLE kicker_rating_defaults (
  player_name TEXT PRIMARY KEY COLLATE NOCASE,
  leg_strength REAL NOT NULL CHECK(leg_strength BETWEEN 0 AND 100),
  kick_accuracy REAL NOT NULL CHECK(kick_accuracy BETWEEN 0 AND 100),
  clutch REAL NOT NULL CHECK(clutch BETWEEN 0 AND 100)
) STRICT;
INSERT INTO kicker_rating_defaults VALUES
('Kelso',94,98,99),
('Bunny',80,99,96),
('Banjo',91,92,95),
('Frog',99,90,90),
('Bulldog',85,83,85),
('Armadillo',86,88,84),
('Biz',75,77,73),
('Spider',73,68,80),
('Mama',70,73,70),
('Jelly',70,66,70),
('Carl',74,79,59),
('Beaks',65,76,67);
UPDATE player_season_ratings AS r SET
  leg_strength=(SELECT d.leg_strength FROM kicker_rating_defaults d JOIN players p ON p.display_name=d.player_name COLLATE NOCASE WHERE p.id=r.player_id),
  kick_accuracy=(SELECT d.kick_accuracy FROM kicker_rating_defaults d JOIN players p ON p.display_name=d.player_name COLLATE NOCASE WHERE p.id=r.player_id),
  clutch=(SELECT d.clutch FROM kicker_rating_defaults d JOIN players p ON p.display_name=d.player_name COLLATE NOCASE WHERE p.id=r.player_id)
WHERE player_id IN (SELECT p.id FROM players p JOIN kicker_rating_defaults d ON p.display_name=d.player_name COLLATE NOCASE);
-- Imports after migration also receive the supplied ratings. Explicit ratings win.
CREATE TRIGGER seed_kicker_ratings AFTER INSERT ON player_season_ratings
BEGIN
  UPDATE player_season_ratings SET
    leg_strength=coalesce(NEW.leg_strength,(SELECT d.leg_strength FROM kicker_rating_defaults d JOIN players p ON p.display_name=d.player_name COLLATE NOCASE WHERE p.id=NEW.player_id)),
    kick_accuracy=coalesce(NEW.kick_accuracy,(SELECT d.kick_accuracy FROM kicker_rating_defaults d JOIN players p ON p.display_name=d.player_name COLLATE NOCASE WHERE p.id=NEW.player_id)),
    clutch=coalesce(NEW.clutch,(SELECT d.clutch FROM kicker_rating_defaults d JOIN players p ON p.display_name=d.player_name COLLATE NOCASE WHERE p.id=NEW.player_id))
  WHERE id=NEW.id;
END;
INSERT OR IGNORE INTO configuration_tables(id,settings_version_id,table_key,schema_version,units_json,values_json) SELECT 'kicking-'||id,id,'kicking_model',1,'{}','{"family":"Kicking","data":{"distanceCurve":[{"distance":17,"baselinePercent":99.6,"accuracyWeight":1},{"distance":20,"baselinePercent":99,"accuracyWeight":1},{"distance":25,"baselinePercent":97,"accuracyWeight":0.95},{"distance":30,"baselinePercent":95,"accuracyWeight":0.9},{"distance":35,"baselinePercent":91,"accuracyWeight":0.85},{"distance":40,"baselinePercent":82,"accuracyWeight":0.75},{"distance":45,"baselinePercent":74,"accuracyWeight":0.65},{"distance":50,"baselinePercent":69,"accuracyWeight":0.6},{"distance":55,"baselinePercent":55,"accuracyWeight":0.5},{"distance":60,"baselinePercent":36,"accuracyWeight":0.45},{"distance":65,"baselinePercent":19,"accuracyWeight":0.4},{"distance":70,"baselinePercent":2,"accuracyWeight":0.35},{"distance":75,"baselinePercent":0.5,"accuracyWeight":0.3}],"rules":{"referenceRating":80,"ratingPointsPerLogit":10,"fieldGoalOffset":17,"extraPointDistance":27,"clutchSeconds":240},"clutchCoefficients":[6.720345812222e-11,-2.537415421816e-08,3.683626205e-06,-0.000254530433733,0.008262701078116,-0.092674861959416,0.5]}}' FROM settings_versions;
-- A newly imported/created season receives kicking configuration as well.
CREATE TRIGGER seed_season_kicking AFTER INSERT ON seasons
BEGIN
INSERT OR IGNORE INTO configuration_tables(id,settings_version_id,table_key,schema_version,units_json,values_json) SELECT 'kicking-'||id,id,'kicking_model',1,'{}','{"family":"Kicking","data":{"distanceCurve":[{"distance":17,"baselinePercent":99.6,"accuracyWeight":1},{"distance":20,"baselinePercent":99,"accuracyWeight":1},{"distance":25,"baselinePercent":97,"accuracyWeight":0.95},{"distance":30,"baselinePercent":95,"accuracyWeight":0.9},{"distance":35,"baselinePercent":91,"accuracyWeight":0.85},{"distance":40,"baselinePercent":82,"accuracyWeight":0.75},{"distance":45,"baselinePercent":74,"accuracyWeight":0.65},{"distance":50,"baselinePercent":69,"accuracyWeight":0.6},{"distance":55,"baselinePercent":55,"accuracyWeight":0.5},{"distance":60,"baselinePercent":36,"accuracyWeight":0.45},{"distance":65,"baselinePercent":19,"accuracyWeight":0.4},{"distance":70,"baselinePercent":2,"accuracyWeight":0.35},{"distance":75,"baselinePercent":0.5,"accuracyWeight":0.3}],"rules":{"referenceRating":80,"ratingPointsPerLogit":10,"fieldGoalOffset":17,"extraPointDistance":27,"clutchSeconds":240},"clutchCoefficients":[6.720345812222e-11,-2.537415421816e-08,3.683626205e-06,-0.000254530433733,0.008262701078116,-0.092674861959416,0.5]}}' FROM settings_versions WHERE id=NEW.settings_version_id;
END;
