CREATE TABLE pro_stardust_odds (
  match_id INTEGER PRIMARY KEY REFERENCES pro_stardust_match(id) ON DELETE CASCADE,
  odds_a INTEGER NOT NULL CHECK (odds_a BETWEEN 1001 AND 1000000),
  odds_b INTEGER NOT NULL CHECK (odds_b BETWEEN 1001 AND 1000000),
  closes_at INTEGER NOT NULL,
  valid_until INTEGER NOT NULL
);

ALTER TABLE pro_stardust_pick ADD COLUMN odds_milli INTEGER NOT NULL DEFAULT 2000
  CONSTRAINT pro_stardust_pick_odds CHECK (odds_milli BETWEEN 1001 AND 1000000);

DROP TRIGGER pro_stardust_payout;

CREATE TRIGGER pro_stardust_payout
AFTER UPDATE OF settled_at ON pro_stardust_match
WHEN OLD.settled_at IS NULL AND NEW.settled_at IS NOT NULL
BEGIN
  UPDATE pro_stardust_pick
  SET payout = CASE
    WHEN NEW.score_a IS NULL OR winner_side IS NULL THEN stake
    WHEN winner_side = CASE WHEN NEW.score_a > NEW.score_b THEN 'A' ELSE 'B' END THEN stake * odds_milli / 1000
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
