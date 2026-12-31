ALTER TABLE newyear_2027_prize ADD COLUMN stardust_amount INTEGER NOT NULL DEFAULT 0
  CHECK (typeof(stardust_amount) = 'integer' AND stardust_amount >= 0);

CREATE TRIGGER newyear_2027_one_limited
BEFORE INSERT ON newyear_2027_draw
WHEN NEW.tier <> 'blue' AND EXISTS (
  SELECT 1 FROM newyear_2027_draw WHERE user_id = NEW.user_id AND tier <> 'blue'
)
BEGIN
  SELECT RAISE(ABORT, 'newyear_2027_limited_already_won');
END;

CREATE TRIGGER newyear_2027_credit_stardust
AFTER INSERT ON newyear_2027_draw
WHEN NEW.tier = 'blue'
BEGIN
  INSERT INTO stardust_adjustment (id, account_id, amount, reason, created_at)
  VALUES (
    'newyear-2027:' || NEW.id, NEW.user_id,
    (SELECT stardust_amount FROM newyear_2027_prize WHERE id = NEW.prize_id AND is_fallback = 1),
    '2027 跨年开箱', NEW.created_at
  );
  UPDATE newyear_2027_draw SET redeemed = 1, redeemed_at = NEW.created_at WHERE id = NEW.id;
END;
