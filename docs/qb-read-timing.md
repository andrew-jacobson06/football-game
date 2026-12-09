# QB timing

The six supplied polynomial coefficient arrays live in `apps/web/src/components/league/gameplay/engine/qbReadTiming.ts`, evaluated with Horner's method without rounding.

- **Read Defense** supplies the openness-check minimum and maximum.
- **Poise** supplies the between-read minimum and maximum and the Hurry Up runoff minimum and maximum.
- Values are seconds. Hurry Up replaces the former 5–10 second range; it is not a multiplier on that range.

Each scheduled openness check samples a fresh uniform interval. Declining the current read samples a separate read-switch delay; the next check occurs after that delay plus the next sampled check interval. Both are capped by the available pocket time. An expiration-only final look does not roll another notice check. Pressure decisions and notice probabilities retain their existing behavior.

| Rating | Openness checks (Read Defense) | Read-switch delay (Poise) | Hurry Up (Poise) |
| --- | --- | --- | --- |
| 50 | 0.28–0.32 s | 0.25–0.33 s | 8–15 s |
| 70 | 0.25–0.30 s | 0.22–0.28 s | 6–12 s |
| 80 | 0.20–0.28 s | 0.17–0.25 s | 4–9 s |
| 90 | 0.15–0.18 s | 0.10–0.17 s | 3–8 s |

These examples are rounded for display. Some low-Poise read-switch minimum/maximum fits cross; the sampler orders the supplied endpoints without changing their coefficients. Ratings of zero are preserved. Missing QB traits use 50. Timing uses effective traits after the existing fatigue adjustment.

Hurry Up uses the current formation's QB. If that formation is unavailable after a reload, it tries the last recorded offensive QB, the last passer, then the offense's listed QB. Opponent traits do not affect it. Normal, No Huddle, Chew Clock, LOS reset time, stopped clocks, timeouts, possession resets and one-charge-per-preparation behavior are unchanged.

New pass payloads retain `qbReadTiming` (ratings, ranges, check timestamps/intervals and read-switch delays); runoff payloads retain `hurryUpTiming` (QB, Poise, range and sampled seconds). SQLite stores these with `play_details.original_payload_json`; no schema migration or historical recalculation is needed. Replays use their recorded release times and openness samples.
