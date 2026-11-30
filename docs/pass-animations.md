# Pass play animations

Pass animations play at half speed: movement, ball flight, sprite actions, and
holds take twice their nominal duration. Run playback keeps its existing speed.
This scaling is applied by the renderer, so saved plans keep their nominal timings.

Animation plans are built after pass resolution and make no simulation rolls.
They use the resolved route phase windows, line contests, blitz pickup, pressure
response, catch outcome, credited YAC, and tackler. Saved clocks, throw timing,
yardage, and sack attribution retain their existing gameplay meaning.

Straight Go/Fade/Seam routes spread their distance over the complete route time.
Other routes retain their release, stem, break, and sustain landmarks. A quick
throw to a ready target leaves longer non-target routes unfinished; those
receivers decelerate over 300 ms and stop. Completed routes hold their endpoint.

If the QB selects a target before that target can reach its credited catch
depth, the animation gives the target its normal development time. It does not
speed up the receiver or change the credited air yards. When this happens under
pressure, the QB rolls away from the rush to buy that visual time. Consequently
the animation's release time may exceed the persisted `timeUntilThrow` value.

The snap and dropback form a pocket, with OL/DL engagement continuing until the
recorded pressure response. A clean early throw never resolves those battles.
On pressure, defenders with two or three line wins beat their blockers and
pursue the QB. A selected hitter is also brought into contact even if the hit
model selected a defender with fewer line wins. Hits show a recoil and label;
sacks finish with the credited QB going down. An instant LB sack still shows
the snap and rush without inventing any skipped DL contest results.

Blitzers move immediately, then engage their recorded OL/RB pickup or pursue
the QB. Pickup labels identify the blocker. An RB who picks up the blitz is
excluded from route running for that snap. A blitzing LB vacates his receiver's
coverage: there is no fallback DB, no opposing coverage contest, and no route
jump/secondary interception check by that absent guard. Route timing and
completion checks still apply. Saved play-call assignments remain available
unchanged for the next snap.

A catch uses a short hop and a theme-aware green highlight before the receiver
runs the resolved YAC. The finish shows the credited tackler or a touchdown
celebration, with movement mirrored for the opposite field direction. Negative
YAC moves backward. Incompletions bounce, and throwaways leave the sideline.
QB scrambles continue using the existing run animation.


Tackle, sack, and fallback coverage candidates are restricted to the defensive
assignments for the current snap and must belong to the defending team. An
empty eligible lineup fails explicitly instead of selecting a reserve. Named
tackle/sack outcomes are checked before credit/fumble resolution, and the pass
animation rejects off-field tacklers instead of adding them to its scene.
Changing the defensive assignments updates eligibility on the next play.
