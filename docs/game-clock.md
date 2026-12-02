# Game clock and timeouts

Each normal snap now consumes only active play time. Between-play time is applied
once, when the next play type is first selected, if the clock is running. Changing
the selected play, reopening its setup, or reloading a prepared snap does not
charge another runoff. Runoff can end a period or game before any snap occurs.
Punts, spikes and kneels are also selected first and then executed with their
labeled Snap button, like field goals, runs and passes.

## Provisional timing

The final timing algorithm has not been supplied. Until then:

| Clock mode | Between-play seconds |
| --- | --- |
| Normal | 24–38 |
| No Huddle | 8–12 (provisional) |
| Hurry Up | 4–8 |
| Chew Clock | 37–40 |

Run, pass, sack, spike, punt and kick active-time formulas remain as previously
implemented, with the old between-play addition removed. Kneeling now uses a
provisional two seconds of active time instead of a bundled 40-second deduction.
XP and two-point tries remain untimed. Animation speed does not affect the clock.

## Personnel

Hurry Up freezes substitutions and positioning while preparing a snap. No Huddle
permits moving the current fielded players between positions, but prevents adding
or removing bench players. A completed snap or timeout releases the Hurry Up
lock; choosing the next play while the clock runs locks it again. No Huddle's
bench restriction remains in place after a snap; a timeout or change of tempo
allows substitutions. Choosing a new tempo also applies its personnel restrictions. Clock
management returns to Normal on each possession change and halftime/OT reset.

## Timeouts

Click either team's scoreboard dots to open its confirmation. Clicking outside
or pressing Escape cancels. Confirmation deducts one timeout for that team,
stops the clock and logs the timeout without consuming game time. A zero balance
shows a faded, disabled popup. Time already deducted before a timeout is not
restored. Both teams receive three per half, reset at halftime, and one at the
start of every overtime period, including additional playoff overtimes.

## Storage and deployment

Restart the API after pulling to apply migration 0010. It adds `clock_running`,
`clock_mode`, and `prepared_play_type` to `game_state`. Selection and timeout saves
use the existing version guard. Actual between-play deductions are saved as
`Clock Runoff` events in `plays`; their `play_length` contributes to team possession
time but not player stats, attempts, or drive play counts. Active plays retain
only their own duration in `play_length`.

Existing saved durations are not rewritten. Because old plays already included
between-play time, an existing game resumes with its clock stopped for the first
selection after migration; its first active snap enables the new stopping rules.
Current overtime balances are capped at one during migration.
