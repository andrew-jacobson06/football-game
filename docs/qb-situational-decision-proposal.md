# QB situational receiver prioritization

Implemented for normal, unpressured reads on third/fourth down OR with 4:00 or less remaining in Q2, Q4, or overtime. Trailing or goal-to-go alone does not activate it outside that gate.

The existing Read Defense perception and openness/rank notice table run first, unchanged. Only a successful notice roll makes a receiver eligible for evaluation. A failed or NA/zero notice cannot enter the scoring layer. A noticed target can be declined in favor of continuing the normal read cycle; this does not grant notice of another target. Read changes retain their Poise delay. Waiting scans likewise assess only their successful notice checks.

## Scores

The noticed target's base score is `0.6 * perceived openness + min(15, expected gain / 2) - danger`. Openness is bounded to 0–100 for scoring only; the original value remains in notice and outcome calculations. Danger is `clamp((50 - openness) * 0.6, 0, 30)`.

Expected gain uses the assigned route's air yards plus a conservative estimated YAC opportunity: `clamp((openness - 60) / 10, 0, 4)`. This estimate never sees actual future completion, interception, or YAC rolls.

| Context | Points |
| --- | ---: |
| Third/fourth down, route reaches sticks | +60 |
| Third/fourth down, estimated YAC can reach sticks | +20 |
| Third/fourth down, short of conversion | −60 |
| Goal-to-go end-zone route | +20 |
| Goal-to-go end-zone route on third/fourth down or last-chance TD | +55 instead |
| Final 30 seconds in eligible late period, trailing by 4+, non-scoring route | −60 |
| Late period, ahead, inbounds non-scoring completion | +30 |
| Late period, tied/behind, no timeouts, inbounds non-scoring catch leaves insufficient reset/release time | −40 |

The last adjustment compares remaining game time with current release time plus the QB's minimum Poise-based Hurry Up reset plus three seconds. Completed passes currently remain inbounds, so there is no fictional sideline clock-stop bonus.

Continuing reads starts at 45 points and declines linearly to zero during the final 1.5 seconds of pocket time: `45 * clamp((available time - current time) / 1.5, 0, 1)`.

Each option gets independent error `random(-margin, +margin)`, where `margin = 40 * (1 - Poise/100)`. The QB throws if the target score is at least the continue score. Poise improves judgment; it does not alter notice probabilities, perceived openness, accuracy, completion chances, or interception probabilities.

## Forced decisions and persistence

**Forced throws, pressure responses, and expiration decisions keep their previous behavior**, including their existing throwaway/scramble probabilities and forced-target selection. The new layer cannot veto them. It also consumes no extra random draws outside its situational gate.

Saved pass payloads include `qbReceiverPrioritization`, with each noticed target's openness, expected gain, context adjustments, score error, continue score, and acceptance. This is retained in the original payload JSON without a schema migration. Historical plays retain their recorded results.
