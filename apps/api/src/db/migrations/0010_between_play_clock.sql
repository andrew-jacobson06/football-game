ALTER TABLE game_state ADD COLUMN clock_running INTEGER NOT NULL DEFAULT 0 CHECK(clock_running IN (0,1));
ALTER TABLE game_state ADD COLUMN clock_mode TEXT NOT NULL DEFAULT 'Normal' CHECK(clock_mode IN ('Normal','No Huddle','Hurry Up','Chew Clock'));
ALTER TABLE game_state ADD COLUMN prepared_play_type TEXT;
-- Older saved plays already deducted their between-play runoff. Preserve the
-- saved clock and start it stopped until the next active snap, rather than
-- charging an additional runoff while converting an in-progress game.

UPDATE game_state SET home_timeouts=min(home_timeouts,1),away_timeouts=min(away_timeouts,1) WHERE overtime_period IS NOT NULL OR period>=5;
