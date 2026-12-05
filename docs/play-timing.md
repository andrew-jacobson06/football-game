# Game clock timing

All durations below are game-clock seconds, independent of animation/replay speed.
`Rand(a,b)` samples an inclusive uniform whole-second integer. Fractional seconds
from movement and decision time are retained in game state and saved `playLength`.

## Active plays

| Play | Duration | Status |
| --- | --- | --- |
| Run | `Rand(2,4) + ABS(credited yards)/6 × (60/effective runner Speed) + successful jukes + successful trucks` | Updated formula |
| Pass | `actual release time + air yards/15 + ABS(credited YAC)/6 × (60/effective receiver Speed)` | Updated formula |
| Sack | `time to pressure + Rand(3,6)` | Updated formula |
| Scramble gaining zero or more yards | `time until scramble decision + 1 + ABS(credited yards)/6 × (60/effective QB Speed) + successful jukes + successful trucks` | Updated formula |
| Scramble losing yards | `time until scramble decision + Rand(3,6)` | Recorded and timed as a sack |
| Punt | `Rand(5,8)` | Existing placeholder, no distance/return model |
| Field goal | `Rand(3,8)` | Existing placeholder, independent of distance/kicker |
| Spike | `1` | Existing fixed duration |
| Kneel | `2` | Existing fixed duration |
| Extra point | `0` | Untimed conversion |
| Two-point try | `0` | Normal run/pass resolution, but clock restored and saved duration zero |
| Timeout | `0` | Stops clock; consumes a timeout |

Pass release uses saved `timeUntilThrow`, falling back to available pocket time
(`timeToThrow`) if the release is unavailable. Pressure uses the nonnegative
available pocket time; an instant blitz sack uses zero before the sack interval.
A scramble uses the read-loop decision time, falling back to pocket time.

Incomplete passes, deflections and interceptions include release and flight but
zero YAC. Throwaways have no target depth, so use release time only. Air yards
remain signed as specified, including negative screens; total duration cannot
be negative. Touchdowns use credited yardage to the goal line, not animation
celebration distance. Successful jukes/trucks are the same counts saved in stats.
Speed includes existing fatigue modifiers; absent/invalid/nonpositive effective
Speed falls back to 50.

A play can finish its outcome at the horn, but clock time charged is capped to
what remained in that period. Excess time never carries into the next period.
Saved `playLength` reflects actual clock time consumed. The UI clock displays
whole seconds while the stored clock retains fractions.

## Between plays

| Mode | Runoff | Status |
| --- | --- | --- |
| Normal | `Rand(24,38)` | Provisional range awaiting detailed algorithm |
| No Huddle | `Rand(8,12)` | Provisional range awaiting detailed algorithm |
| Hurry Up | `Rand(4,8)` | Provisional range awaiting detailed algorithm |
| Chew Clock | `Rand(37,40)` | Requested range |

Runoff is applied once, when the next play type is first selected, before the
snap, and only while the game clock is running. This applies to run, pass,
punt, field goal, spike and kneel selections. It is capped at the remaining
period time. Changing the selected play does not charge again; a timeout or a
stopped clock prevents subsequent runoff. Time spent looking at controls does
not independently consume game-clock seconds. Possession changes reset mode
to Normal.

Clock stops for timeouts, spikes, punts, field goals, conversions, incomplete
passes, interceptions, touchdowns, safeties, fumbles, turnovers on downs,
possession changes and period boundaries. Ordinary inbounds completions,
runs, sacks and kneels leave it running. Between-play runoff is saved as an
administrative row for clock/possession accounting, not displayed as a snap.

## Remaining timing gaps

- Normal, No Huddle and Hurry Up still use provisional ranges, not the future
  detailed between-play algorithm.
- Punt and field-goal timing remain simple random ranges. Spike and kneel use
  fixed constants rather than trait/distance models.
- Kickoffs, onside kicks and returns have no separate active timing simulation;
  the existing possession/field-position reset handles the transition.
- Interception/fumble returns have no dedicated extra timing term. Turnovers
  use the underlying run/pass/sack duration.
- Out-of-bounds clock stopping is not modeled separately.
- The legacy `pendingFGTeam` extra-point compatibility path in `kickFG` still
  uses field-goal timing; current `PendingConversion` PATs are untimed.

## Offense reset: time to get to LOS

`gameplay/engine/timeToGetToLos.ts` provides the separate offense-reset timing
hook. It receives game state, clock mode, next play type and available player
traits. Its algorithm is pending and currently returns **zero** without rolling
randomness. Existing runoff ranges are unchanged.

Play preparation now accounts for reset seconds and tempo/runoff seconds as
separate components of one period-capped charge. Both obey the existing running
clock, timeout, conversion and already-prepared checks. The reset component is
allocated first at a period boundary. Administrative runoff payloads save the
charged components as `timeToGetToLos` and `betweenPlayRunoff`; no new snap,
active-play duration or animation delay is introduced. These fields use the
existing JSON payload storage, not new database columns. Composition can be
adjusted with the forthcoming algorithm if its duration overlaps tempo time.
