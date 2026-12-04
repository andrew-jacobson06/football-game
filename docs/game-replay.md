# Broadcast field and game replay

Gamecast shows a compact field with a blue line of scrimmage, a gold first-down line, and the current drive from its starting spot to the ball. Click it to open the full-screen broadcast field. The live view keeps personnel, play-calling, snapping, and timeouts available, with a live scoreboard at the bottom. Return to Gamecast or press Escape to leave; an in-progress live play still finishes and saves normally.

For a completed game, click the compact field or **Watch Game**, then confirm **Yes, watch replay**. The viewer plays the saved plays in chronological order, with an adjustable short gap between plays. You can jump to the start of the next/previous play or drive, restart, or pause after the current play finishes.

In **Play-by-Play → Scoring Plays**, **Play** opens a replay of that scoring play and any linked conversion. This is also available during a live game. When the clip finishes, the viewer waits three seconds and returns to the same scoring subtab. You can return immediately using the broadcast's Return button.

Replay uses `GET /api/games/:gameId/replay` in the selected league/season. It reads canonical play situations, clocks, and saved `play_details.animation_json` plans. No simulation, stat calculation, or database save occurs. Normal play-history responses continue to omit the animation payload.

Older or special-teams plays without saved animation show a still field at the recorded ball spot, with the recorded result, before continuing. They are not re-simulated. Games with no play history show an empty-state message. Historical animation plans retain their original animation behavior; new animation code does not rewrite stored plans.

No database migration is needed. Restart the API after pulling this change to enable the replay endpoint.

Clock Runoff rows remain in the database for clock and possession-time history, but are omitted from replay frames, play-by-play, and play descriptions. Replay always shows the original line of scrimmage and first-down line for each play, including animations that did not save those markers.
