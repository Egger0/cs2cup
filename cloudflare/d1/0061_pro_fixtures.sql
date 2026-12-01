CREATE TABLE pro_fixture_snapshot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  synced_at INTEGER NOT NULL,
  fixtures_json TEXT NOT NULL CHECK (json_valid(fixtures_json))
);
