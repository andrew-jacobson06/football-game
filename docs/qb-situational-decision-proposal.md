# Proposed QB situational decision scoring

This is a proposal for review, not implemented decision behavior. The separate read/clock timing changes are implemented.

Use Poise for choosing an appropriate action, Read Defense for receiver perception, Accuracy for executing the throw, and mobility traits for executing a scramble. A noticed receiver becomes an available option rather than an automatic throw in a situational decision.

## Base scores

Score each available target and action using estimates available at that moment. Never use the actual future completion/interception/YAC rolls to pick the best action.

- Throw: `0.6 * perceived openness + min(15, expected useful yards / 2) - estimated danger penalty`.
- Estimated danger penalty: 0–30 points, reflecting perceived coverage, throw difficulty and turnover risk.
- Scramble: 20 points plus estimated useful-gain points; use the same conversion/clock adjustments below.
- Throwaway: 10 points before situational adjustments.
- Protect the ball/take contact: 0 points before adjustments. This is an action, not a guaranteed sack or guaranteed escape.

Scores may exceed 100; they are relative preferences, not percentages.

## Context adjustments

| Situation | Adjustment |
| --- | --- |
| Fourth down, target reaches the sticks | +60 |
| Fourth down, short target with a credible YAC path to conversion | +20 |
| Fourth down, short target unlikely to convert | −60 |
| Fourth down | Throwaway is not an eligible automatic decision |
| Goal-to-go, end-zone target on an early down | +20 |
| Goal-to-go on third/fourth down, or a TD is needed on this play | +55 to an end-zone target or credible scoring scramble |
| Last chance to score, action cannot reach the end zone | −60 |
| Need clock to run, likely inbounds completion/scramble | +30 |
| Need clock to run, throwaway or voluntary out-of-bounds action | −40 |
| Need to stop clock, useful sideline/out-of-bounds completion | +30 |
| Need to stop clock, inbounds gain likely to use the remaining time | −40 |
| Sack would cost crucial running-clock time | −70 to protecting the ball/taking contact |
| Under immediate pressure, realistic quick release | +15 |

Apply only the context that actually fits. Being behind early does not mean forcing deep passes. A team needing only a field goal should value keeping field-goal range and possession. Fourth-and-goal uses the end zone as its conversion target. On a last-chance fourth down, an interception is often little worse than an incompletion; reduce the ordinary turnover penalty, while still accounting for return/pick-six danger.

## Poise and error

For a pressured or situational choice:

```
errorMargin = 40 * (1 - Poise / 100)
finalScore = situationScore + random(-errorMargin, +errorMargin)
```

Choose the eligible action with the highest final score. Poise 50 gives ±20 points of decision error, 80 gives ±8, and 90 gives ±4. A high-Poise QB can still act on mistaken openness information from a poor Read Defense score, miss the throw, lose a physical sack contest, or fail to gain enough yards. Poise improves judgment rather than guaranteeing success.

Do not run an additional generic 25% throwaway/25% scramble roll afterward; the situational scorer replaces that choice. Pressure-hit, escape and tackle resolution then determine whether the chosen action physically succeeds.

## Example: fourth-and-eight

Ignoring danger adjustments for illustration:

| Target | Perceived openness | Expected gain | Score |
| --- | --- | --- | --- |
| Short checkdown, no YAC lane | 90 | 3 | 54 + 1.5 − 60 = −4.5 |
| Receiver beyond the sticks | 60 | 10 | 36 + 5 + 60 = 101 |
| Deeper contested receiver | 35 | 15 | 21 + 7.5 + 60 = 88.5, before danger penalty |

The QB prioritizes conversion rather than the easiest completion. A low-Poise QB may choose the riskier deep option; even a low-Poise QB does not automatically throw the ball away on fourth down.
