CREATE TABLE IF NOT EXISTS stardust_adjustment (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL COLLATE BINARY REFERENCES identity_account(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount <> 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer' AND created_at >= 0)
);

CREATE TABLE pro_stardust_event_feed (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  refreshed_at INTEGER NOT NULL,
  event_ids TEXT NOT NULL CHECK (json_valid(event_ids))
);

CREATE TABLE pro_stardust_match (
  id INTEGER PRIMARY KEY CHECK (id > 0),
  event_id TEXT NOT NULL,
  event TEXT NOT NULL,
  team_a_id TEXT NOT NULL,
  team_b_id TEXT NOT NULL CHECK (team_b_id <> team_a_id),
  team_a TEXT NOT NULL,
  team_b TEXT NOT NULL,
  best_of INTEGER NOT NULL CHECK (best_of IN (1, 3, 5)),
  closes_at INTEGER NOT NULL,
  settled_at INTEGER,
  score_a INTEGER,
  score_b INTEGER,
  CHECK ((score_a IS NULL AND score_b IS NULL) OR (
    settled_at IS NOT NULL AND score_a IS NOT NULL AND score_b IS NOT NULL
    AND min(score_a, score_b) >= 0 AND score_a <> score_b
    AND max(score_a, score_b) = best_of / 2 + 1
  ))
);

CREATE TABLE pro_stardust_pick (
  match_id INTEGER NOT NULL REFERENCES pro_stardust_match(id),
  account_id TEXT NOT NULL REFERENCES identity_account(id) ON DELETE CASCADE,
  score_a INTEGER NOT NULL CHECK (typeof(score_a) = 'integer' AND score_a >= 0),
  score_b INTEGER NOT NULL CHECK (typeof(score_b) = 'integer' AND score_b >= 0),
  stake INTEGER NOT NULL CHECK (typeof(stake) = 'integer' AND stake BETWEEN 10 AND 100),
  placed_at INTEGER NOT NULL,
  payout INTEGER,
  PRIMARY KEY (match_id, account_id)
);
CREATE INDEX pro_stardust_pick_account_idx ON pro_stardust_pick(account_id, placed_at DESC);

DROP VIEW stardust_balance;
CREATE VIEW stardust_balance AS
SELECT account_id, SUM(amount) AS balance
FROM (
  SELECT account_id, amount FROM stardust_grant
  UNION ALL
  SELECT account_id, delta AS amount FROM match_prediction_outcome
  UNION ALL
  SELECT account_id, amount FROM stardust_adjustment
  UNION ALL
  SELECT account_id, COALESCE(payout, 0) - stake AS amount FROM pro_stardust_pick
)
GROUP BY account_id;

CREATE TRIGGER pro_stardust_pick_guard
BEFORE INSERT ON pro_stardust_pick
WHEN NEW.payout IS NOT NULL OR NOT EXISTS (
  SELECT 1 FROM pro_stardust_match
  WHERE id = NEW.match_id AND settled_at IS NULL AND closes_at > NEW.placed_at
    AND max(NEW.score_a, NEW.score_b) = best_of / 2 + 1
    AND NEW.score_a <> NEW.score_b
) OR NOT EXISTS (
  SELECT 1 FROM identity_membership AS m
  JOIN identity_account AS a ON a.id = m.account_id AND a.status = 'active'
  WHERE m.account_id = NEW.account_id AND m.status = 'approved' AND m.revoked_at IS NULL
) OR COALESCE((SELECT balance FROM stardust_balance WHERE account_id = NEW.account_id), 0) < NEW.stake
BEGIN
  SELECT RAISE(ABORT, 'pro stardust pick rejected');
END;

CREATE TABLE pro_stardust_delivery (
  match_id INTEGER PRIMARY KEY REFERENCES pro_stardust_match(id),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL
);

CREATE TRIGGER pro_stardust_payout
AFTER UPDATE OF settled_at ON pro_stardust_match
WHEN OLD.settled_at IS NULL AND NEW.settled_at IS NOT NULL
BEGIN
  UPDATE pro_stardust_pick SET payout = stake WHERE match_id = NEW.id;

  UPDATE pro_stardust_pick
  SET payout = COALESCE((
    WITH pot AS (
      SELECT SUM(stake) AS total,
             SUM(stake) FILTER (WHERE score_a = NEW.score_a AND score_b = NEW.score_b) AS hits
      FROM pro_stardust_pick WHERE match_id = NEW.id
    ), shares AS (
      SELECT account_id, stake * total / hits AS base,
             ROW_NUMBER() OVER (ORDER BY (stake * total) % hits DESC, account_id) AS rank,
             total - SUM(stake * total / hits) OVER () AS leftover
      FROM pro_stardust_pick CROSS JOIN pot
      WHERE match_id = NEW.id AND score_a = NEW.score_a AND score_b = NEW.score_b
    )
    SELECT base + (rank <= leftover) FROM shares
    WHERE shares.account_id = pro_stardust_pick.account_id
  ), 0)
  WHERE match_id = NEW.id AND EXISTS (
    SELECT 1 FROM pro_stardust_pick AS hit
    WHERE hit.match_id = NEW.id AND hit.score_a = NEW.score_a AND hit.score_b = NEW.score_b
  );

  INSERT INTO pro_stardust_delivery (match_id, next_attempt_at)
  SELECT NEW.id, NEW.settled_at WHERE EXISTS (
    SELECT 1 FROM pro_stardust_pick WHERE match_id = NEW.id
  );
END;

ALTER TABLE qq_account_link ADD COLUMN stardust_verified_at INTEGER;

CREATE TABLE qq_stardust_receipt (
  code_hash TEXT PRIMARY KEY CHECK (length(code_hash) = 64),
  challenge_hash TEXT NOT NULL REFERENCES qq_binding_code(code_hash) ON DELETE CASCADE,
  group_openid TEXT NOT NULL,
  member_openid TEXT NOT NULL,
  UNIQUE (challenge_hash, group_openid, member_openid)
);

CREATE TRIGGER qq_stardust_consume_receipt
AFTER UPDATE OF stardust_verified_at ON qq_account_link
WHEN NEW.stardust_verified_at IS NOT NULL
BEGIN
  DELETE FROM qq_binding_code WHERE account_id = NEW.account_id;
END;

CREATE TRIGGER qq_stardust_consume_receipt_on_insert
AFTER INSERT ON qq_account_link
WHEN NEW.stardust_verified_at IS NOT NULL
BEGIN
  DELETE FROM qq_binding_code WHERE account_id = NEW.account_id;
END;
