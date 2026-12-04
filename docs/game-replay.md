# Broadcast field and game replay

Gamecast shows a compact field with a blue line of scrimmage, a gold first-down line, and the current drive from its starting spot to the ball. Click it to open the full-screen broadcast field. The live view keeps personnel, play-calling, snapping, and timeouts available, with a live scoreboard at the bottom. Return to Gamecast or press Escape to leave; an in-progress live play still finishes and saves normally.

For a completed game, click the compact field or **Watch Game**, then confirm **Yes, watch replay**. The viewer plays the saved plays in chronological order, with an adjustable short gap between plays. You can jump to the start of the next/previous play or drive, restart, or pause before the next snap, after the current play finishes and the players return to the next line of scrimmage.

In **Play-by-Play → Scoring Plays**, **Play** opens a replay of that scoring play and any linked conversion. This is also available during a live game. When the clip finishes, the viewer waits three seconds and returns to the same scoring subtab. You can return immediately using the broadcast's Return button.

Replay uses `GET /api/games/:gameId/replay` in the selected league/season. It reads canonical play situations, clocks, and saved `play_details.animation_json` plans. No simulation, stat calculation, or database save occurs. Normal play-history responses continue to omit the animation payload.

Older or special-teams plays without saved animation show a still field at the recorded ball spot, with the recorded result, before continuing. They are not re-simulated. Games with no play history show an empty-state message. Historical animation plans retain their original animation behavior; new animation code does not rewrite stored plans.

No database migration is needed. Restart the API after pulling this change to enable the replay endpoint.

Clock Runoff rows remain in the database for clock and possession-time history, but are omitted from replay frames, play-by-play, and play descriptions. Replay always shows the original line of scrimmage and first-down line for each play, including animations that did not save those markers.

During autoplay, the field stays mounted between plays. The LOS and first-down markers move into place, followed by the recorded players jogging from their last positions to the next formation. Player names match across slot/role changes; incoming and outgoing personnel use the sidelines. Manual navigation still opens the selected play directly. Gamecast no longer includes a Play/Result Log; save/load failures remain visible as compact alerts.

Pass recordings show each receiver/defender separation and paint order changing with actual openness at recorded read intervals. New pass animation plans additionally save a versioned `meta.receiverOpenness` timeline containing every route runner, their covering defender, actual and available QB-perceived openness, source (read snapshot or deterministic pressure curve), and timestamps. These samples use the original matchup results without extra random rolls; scores stop advancing at the recorded decision time even if visual route development continues. The timeline travels with the animation through SQLite and replay. Older plans retain the detail they captured; absent historical readings are not fabricated.

The broadcast scorebug floats over the bottom of the field in a compact television layout: team-colored logo panels, scores, records, timeout bars, centered down/distance, quarter, game clock, and ball spot. A current-drive ribbon shows recorded plays, yards, and elapsed drive time; replay uses only history up to the displayed play. There is no play clock. Timeout bars remain clickable in live games.

Replay pauses and the selected between-play delay take effect after formation setup, immediately before the snap. Requesting pause during a play still finishes that play and moves everyone to the next LOS; Resume releases the prepared snap. The final play retains the completed-game view, and scoring clips still return after their three-second finishing pause.
