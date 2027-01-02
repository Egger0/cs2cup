CREATE TABLE IF NOT EXISTS check_in_makeup_card_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL COLLATE BINARY REFERENCES identity_account(id) ON DELETE CASCADE,
  delta INTEGER NOT NULL CHECK (typeof(delta) = 'integer' AND delta <> 0),
  kind TEXT NOT NULL CHECK (kind IN ('launch_gift', 'purchase', 'use')),
  target_date TEXT CHECK (
    (kind = 'use' AND target_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
    OR (kind <> 'use' AND target_date IS NULL)
  ),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer' AND created_at >= 0)
);

CREATE INDEX IF NOT EXISTS check_in_makeup_card_ledger_account_idx
ON check_in_makeup_card_ledger(account_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS check_in_makeup_card_use_date_idx
ON check_in_makeup_card_ledger(account_id, target_date)
WHERE kind = 'use';

CREATE VIEW IF NOT EXISTS check_in_makeup_card_balance AS
SELECT account_id, SUM(delta) AS balance
FROM check_in_makeup_card_ledger
GROUP BY account_id;

CREATE TRIGGER IF NOT EXISTS check_in_makeup_card_purchase_guard
BEFORE INSERT ON check_in_makeup_card_ledger
WHEN NEW.kind = 'purchase' AND (
  NEW.delta <> 1
  OR NOT EXISTS (
    SELECT 1 FROM identity_account WHERE id = NEW.account_id AND status = 'active'
  )
  OR COALESCE((SELECT balance FROM stardust_balance WHERE account_id = NEW.account_id), 0) < 288
)
BEGIN
  SELECT RAISE(ABORT, 'makeup_card_insufficient_stardust');
END;

CREATE TRIGGER IF NOT EXISTS check_in_makeup_card_purchase_debit
AFTER INSERT ON check_in_makeup_card_ledger
WHEN NEW.kind = 'purchase'
BEGIN
  INSERT INTO stardust_adjustment (id, account_id, amount, reason, created_at)
  VALUES ('makeup-card:' || NEW.id, NEW.account_id, -288, '购买补签卡', NEW.created_at);
END;

CREATE TRIGGER IF NOT EXISTS check_in_makeup_card_use_guard
BEFORE INSERT ON check_in_makeup_card_ledger
WHEN NEW.kind = 'use' AND (
  NEW.delta <> -1
  OR NOT EXISTS (
    SELECT 1 FROM identity_account WHERE id = NEW.account_id AND status = 'active'
  )
  OR COALESCE((SELECT balance FROM check_in_makeup_card_balance WHERE account_id = NEW.account_id), 0) < 1
)
BEGIN
  SELECT RAISE(ABORT, 'makeup_card_insufficient_cards');
END;

CREATE TRIGGER IF NOT EXISTS check_in_makeup_card_use_date_guard
BEFORE INSERT ON check_in_makeup_card_ledger
WHEN NEW.kind = 'use' AND EXISTS (
  SELECT 1 FROM qq_daily_check_in
  WHERE account_id = NEW.account_id AND check_in_date = NEW.target_date
)
BEGIN
  SELECT RAISE(ABORT, 'makeup_card_date_already_checked_in');
END;

CREATE TRIGGER IF NOT EXISTS check_in_makeup_card_use_apply
AFTER INSERT ON check_in_makeup_card_ledger
WHEN NEW.kind = 'use'
BEGIN
  INSERT INTO qq_daily_check_in (account_id, check_in_date, signed_at)
  VALUES (NEW.account_id, NEW.target_date, NEW.created_at);
END;

INSERT INTO check_in_makeup_card_ledger (id, account_id, delta, kind, target_date, created_at)
SELECT 'launch-gift:' || id, id, 1, 'launch_gift', NULL, unixepoch() * 1000
FROM identity_account
WHERE status NOT IN ('merged', 'deletion_pending', 'deleted')
ON CONFLICT(id) DO NOTHING;
