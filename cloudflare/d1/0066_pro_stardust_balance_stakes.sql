DROP TRIGGER pro_stardust_pick_guard;
DROP TRIGGER pro_stardust_payout;

ALTER TABLE pro_stardust_pick RENAME TO pro_stardust_pick_previous;

CREATE TABLE pro_stardust_pick (
  match_id INTEGER NOT NULL REFERENCES pro_stardust_match(id),
  account_id TEXT NOT NULL REFERENCES identity_account(id) ON DELETE CASCADE,
  score_a INTEGER NOT NULL CHECK (typeof(score_a) = 'integer' AND score_a >= 0),
  score_b INTEGER NOT NULL CHECK (typeof(score_b) = 'integer' AND score_b >= 0),
  stake INTEGER NOT NULL CHECK (typeof(stake) = 'integer' AND stake >= 10),
  placed_at INTEGER NOT NULL,
  payout INTEGER,
  winner_side TEXT CHECK (winner_side IN ('A', 'B')),
  PRIMARY KEY (match_id, account_id)
);

INSERT INTO pro_stardust_pick (
  match_id, account_id, score_a, score_b, stake, placed_at, payout, winner_side
)
SELECT match_id, account_id, score_a, score_b, stake, placed_at, payout, winner_side
FROM pro_stardust_pick_previous;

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

DROP TABLE pro_stardust_pick_previous;
CREATE INDEX pro_stardust_pick_account_idx ON pro_stardust_pick(account_id, placed_at DESC);

CREATE TRIGGER pro_stardust_pick_guard
BEFORE INSERT ON pro_stardust_pick
WHEN NEW.payout IS NOT NULL OR NEW.winner_side IS NULL OR NEW.score_a <> 0 OR NEW.score_b <> 0
OR NOT EXISTS (
  SELECT 1 FROM pro_stardust_match
  WHERE id = NEW.match_id AND settled_at IS NULL AND closes_at > NEW.placed_at
) OR NOT EXISTS (
  SELECT 1 FROM identity_membership AS m
  JOIN identity_account AS a ON a.id = m.account_id AND a.status = 'active'
  WHERE m.account_id = NEW.account_id AND m.status = 'approved' AND m.revoked_at IS NULL
) OR COALESCE((SELECT balance FROM stardust_balance WHERE account_id = NEW.account_id), 0) < NEW.stake
BEGIN
  SELECT RAISE(ABORT, 'pro stardust pick rejected');
END;

CREATE TRIGGER pro_stardust_payout
AFTER UPDATE OF settled_at ON pro_stardust_match
WHEN OLD.settled_at IS NULL AND NEW.settled_at IS NOT NULL
BEGIN
  UPDATE pro_stardust_pick
  SET payout = CASE
    WHEN NEW.score_a IS NULL OR winner_side IS NULL THEN stake
    WHEN winner_side = CASE WHEN NEW.score_a > NEW.score_b THEN 'A' ELSE 'B' END THEN stake * 2
    ELSE 0
  END
  WHERE match_id = NEW.id;

  UPDATE pro_stardust_pick
  SET payout = COALESCE((
    WITH pot AS (
      SELECT SUM(stake) AS total,
             SUM(stake) FILTER (WHERE score_a = NEW.score_a AND score_b = NEW.score_b) AS hits
      FROM pro_stardust_pick WHERE match_id = NEW.id AND winner_side IS NULL
    ), shares AS (
      SELECT account_id, stake * total / hits AS base,
             ROW_NUMBER() OVER (ORDER BY (stake * total) % hits DESC, account_id) AS rank,
             total - SUM(stake * total / hits) OVER () AS leftover
      FROM pro_stardust_pick CROSS JOIN pot
      WHERE match_id = NEW.id AND winner_side IS NULL
        AND score_a = NEW.score_a AND score_b = NEW.score_b
    )
    SELECT base + (rank <= leftover) FROM shares
    WHERE shares.account_id = pro_stardust_pick.account_id
  ), 0)
  WHERE match_id = NEW.id AND winner_side IS NULL AND EXISTS (
    SELECT 1 FROM pro_stardust_pick AS hit
    WHERE hit.match_id = NEW.id AND hit.winner_side IS NULL
      AND hit.score_a = NEW.score_a AND hit.score_b = NEW.score_b
  );

  INSERT INTO pro_stardust_delivery (match_id, next_attempt_at)
  SELECT NEW.id, NEW.settled_at WHERE EXISTS (
    SELECT 1 FROM pro_stardust_pick WHERE match_id = NEW.id
  );
END;
