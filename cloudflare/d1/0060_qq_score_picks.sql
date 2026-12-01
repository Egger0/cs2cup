CREATE TABLE qq_score_pick (
  id INTEGER PRIMARY KEY,
  match_id INTEGER NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  group_openid TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES identity_account(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  team_a_id INTEGER NOT NULL,
  team_b_id INTEGER NOT NULL,
  score_a INTEGER NOT NULL CHECK (score_a >= 0),
  score_b INTEGER NOT NULL CHECK (score_b >= 0),
  UNIQUE (group_openid, message_id)
);

CREATE INDEX qq_score_pick_match_idx
ON qq_score_pick(match_id, group_openid, account_id, id DESC);

CREATE INDEX qq_score_open_schedule_idx
ON match(unixepoch(scheduled_at), id)
WHERE winner_team_id IS NULL AND score_a IS NULL AND score_b IS NULL;

CREATE TABLE qq_score_result_delivery (
  match_id INTEGER PRIMARY KEY REFERENCES match(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  delivered_revision INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX qq_score_result_pending_idx
ON qq_score_result_delivery(next_attempt_at)
WHERE delivered_revision < revision AND attempts < 8;

CREATE TRIGGER qq_score_result_queue
AFTER UPDATE OF score_a, score_b, winner_team_id ON match
WHEN NEW.winner_team_id IS NOT NULL
  AND (NEW.score_a IS NOT OLD.score_a OR NEW.score_b IS NOT OLD.score_b
       OR NEW.winner_team_id IS NOT OLD.winner_team_id)
  AND EXISTS (SELECT 1 FROM qq_score_pick WHERE match_id = NEW.id)
BEGIN
  INSERT INTO qq_score_result_delivery (match_id)
  VALUES (NEW.id)
  ON CONFLICT(match_id) DO UPDATE SET
    revision = revision + 1,
    attempts = 0,
    next_attempt_at = 0;
END;
