# Game Settings administration

Open **Game Settings** from the main menu. Visual preferences remain in Visual.

## Undo the last logged entry

In **Game History**, select the league and game. The preview includes the last
database row even when it is a hidden Clock Runoff row, and shows the game state
that will be restored. **Delete last entry & restore game** removes exactly that
entry, not the preceding snap. Refresh the preview to review another entry.
Reopen the game afterward to load its restored state.

Undo checks both the preview's entry ID and state version, runs atomically,
restores the before-state, and rebuilds player/team game summaries. The removed
entry and related records are archived in `audit_log`. State versions always
increase so stale browser saves cannot overwrite the correction. New entries
store full before-snap snapshots in `play_undo_snapshots` (migration 0011).
Older ordinary entries, including clock runoff, use recorded before-fields and
timeout history. If required data is missing, an older conversion lacks a
snapshot, or a dependent postseason game/later season already exists, the UI
explains why automatic undo is unavailable. Regular season edits after playoff
seeding are also blocked to avoid silently changing the seeded teams.

## Configuration tables

In **Configuration**, settings tables are grouped by type: Passing &
interceptions, Rushing & tackles, Receiving & YAC, Routes & coverage, Timing &
fatigue, and Compatibility & references. Search or filter groups, then expand a
settings type to edit its rows. Nested weights and multipliers have their own
columns; nested lists have their own row groups. JSON is not shown or required.
Numeric, text, checkbox and blank/nullable values retain their stored types.

Each table has **Save changes** and **Discard changes**. Drafts remain when
filtering groups, and saving one table preserves drafts in other tables even
though the settings version changes. **Reload settings** discards all unsaved
changes. Source-only tables show labeled grid rows without exposing formulas or
storage metadata. This editor does not edit normalized route tables directly;
those stored route reference documents are labeled accordingly.

Saving checks the table revision, preserves required data types, copies the
season's settings and normalized route/award dependencies into a new version,
then validates through the engine's settings reader. A failure rolls back the
whole update. Only the selected season and its unfinished games switch to the
new version. Earlier seasons and completed games retain their stored version.
Open game clients are marked stale so they must reload before saving a play
with the new settings. The old values remain available in the previous version and audit log. Reopen
a live game to fetch edited settings; already-recorded play outcomes are not
re-simulated.

## Clock management

Between-play runoff uses the currently selected mode when the next play type
is selected. A choice changed while a play animation is finishing is preserved
for the next preparation. Possession changes still reset mode to Normal.
An already-recorded runoff is not charged again when changing the called play;
undo that runoff first if it needs to be recalculated with a different mode.
