CREATE TRIGGER IF NOT EXISTS stardust_registration_reward
AFTER INSERT ON identity_account
WHEN NEW.status NOT IN ('merged', 'deletion_pending', 'deleted')
BEGIN
  INSERT INTO stardust_adjustment (id, account_id, amount, reason, created_at)
  VALUES ('registration:' || NEW.id, NEW.id, 288, '注册奖励', NEW.created_at)
  ON CONFLICT(id) DO NOTHING;
END;

INSERT INTO stardust_adjustment (id, account_id, amount, reason, created_at)
SELECT 'registration:' || id, id, 288, '注册奖励', unixepoch() * 1000
FROM identity_account
WHERE status NOT IN ('merged', 'deletion_pending', 'deleted')
ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS qq_stardust_registration_notice (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER
);

INSERT INTO qq_stardust_registration_notice (id) VALUES (1) ON CONFLICT(id) DO NOTHING;
