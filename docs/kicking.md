# Field goals and extra points

Migration `0012_kicking.sql` runs on API startup or with `npm run db:migrate` from `apps/api`. It adds `leg_strength`, `kick_accuracy` and `clutch` to `player_season_ratings`, seeds the twelve supplied kicker ratings, and adds a versioned `kicking_model` configuration. New imports and seasons also receive the defaults. New leagues and seasons copy existing ratings/settings as usual.

Kicking settings are editable as rows under **Game Settings → Configuration Settings → Kicking**. Player ratings remain per-season database records; quarterback `accuracy` and `arm_strength` are separate traits.

## Make probability

Field-goal distance is yards to the goal line plus 17 (10 yards of end zone plus the holder's 7-yard depth). Extra points use **27 yards**, remain untimed conversion events, and award one point only when made.

For an 80 accuracy / 80 leg-strength kicker, the baseline is:

| Distance | Make % | Accuracy weight | Leg-strength weight |
| --- | --- | --- | --- |
| 17 | 99.6 | 1.00 | 0.00 |
| 20 | 99 | 1.00 | 0.00 |
| 25 | 97 | 0.95 | 0.05 |
| 30 | 95 | 0.90 | 0.10 |
| 35 | 91 | 0.85 | 0.15 |
| 40 | 82 | 0.75 | 0.25 |
| 45 | 74 | 0.65 | 0.35 |
| 50 | 69 | 0.60 | 0.40 |
| 55 | 55 | 0.50 | 0.50 |
| 60 | 36 | 0.45 | 0.55 |
| 65 | 19 | 0.40 | 0.60 |
| 70 | 2 | 0.35 | 0.65 |
| 75 | 0.5 | 0.30 | 0.70 |

Interpolate baseline probability and accuracy weight linearly between rows. Leg strength gets the remaining weight. Below the first row, use the first row. Beyond the final row, continue the final segment's decline in log odds, with its final trait weights.

```text
adjustment = (accuracyWeight * (kickAccuracy - 80)
            + legStrengthWeight * (legStrength - 80)) / 10
traitChance = logistic(logit(baselineProbability) + adjustment)
```

An 80/80 kicker therefore makes a 27-yard PAT with 96.2% probability. Ratings are clamped to 0–100 in the engine and constrained to that range in SQLite. Missing kicking ratings produce an actionable error rather than substituting quarterback traits.

## Clutch

Clutch applies only to field goals in Q4 or an overtime period with **less than 240 seconds** remaining when the kicking team is tied or trailing by at most three points. A make must tie the game or put that team ahead. Extra points, earlier quarters, kicks at exactly 4:00, and kicks while already ahead do not use clutch.

For `x = kicker.clutch`, multiply `traitChance` by:

```text
6.720345812222e-11*x^6 - 2.537415421816e-8*x^5
+ 0.000003683626205*x^4 - 0.000254530433733*x^3
+ 0.008262701078116*x^2 - 0.092674861959416*x + 0.5
```

Clamp the final probability to 0–1, then make the kick when a uniform 0–1 roll is at or below that probability. The saved play's `play_details.original_payload_json.kicking` contains distance, ratings, accuracy weight, pre-clutch chance, clutch eligibility/multiplier, final chance, roll, and result. Historical plays are not rerolled.

## Automatic formations

Selecting Field Goal or Extra Point sets the kicking units without attempting the kick. A separate **Snap Field Goal / Snap Extra Point** click resolves it.

- Offense: six largest non-kickers on the line, highest offensive-star remaining non-kicker holding seven yards behind the center, kicker centered ten yards behind the line before approach.
- Defense: six largest players on the line, highest defensive-star two remaining players centered five yards behind it.
- Personnel changes are disabled while the kicking setup is selected. Switching back to a regular play restores the prior offensive setup.

## Animation and goalpost outcomes

Field goals and PATs use the approved transparent goalpost asset in a kicking camera that shows the complete lineup and the uprights. The recorded sequence is snap, hold, kicker approach/contact, ball flight, optional goalpost rebound, and result. The scoreboard updates after the animation. Replay uses the saved formation, images, side and outcome; it does not reroll the kick.

- A roll below the make probability goes through the uprights.
- A roll exactly equal to the make probability hits an upright and bounces in (and counts as made).
- A failed roll up to **one percentage point** above the probability hits an upright and bounces out. For example, with a 75% make chance, rolls greater than 75% through 76% are post-and-out misses.
- Other misses go wide left or wide right. The side is selected separately and saved with the play.
- A zero-probability kick remains a miss, including a zero roll.

All field animations use a shared laced, shaded football. Passes spiral in flight, kicks tumble end over end, and the ball settles when carried or when a play ends. Reduced-motion preferences disable the spin effects.

The existing field-goal active time (random 3–8 seconds) and possession-reset rules remain in effect. Extra points remain untimed. This does not add blocks or new kickoff/missed-kick field-position rules.
