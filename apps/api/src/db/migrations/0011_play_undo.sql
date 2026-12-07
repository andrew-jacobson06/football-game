-- Full pre-entry snapshots allow atomic undo of snaps, timeouts and clock runoff.
CREATE TABLE play_undo_snapshots (
  play_id TEXT PRIMARY KEY NOT NULL REFERENCES plays(id) ON DELETE RESTRICT,
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json))
) STRICT;
