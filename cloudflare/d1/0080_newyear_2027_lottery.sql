CREATE TABLE newyear_2027_prize (
  id TEXT PRIMARY KEY NOT NULL COLLATE BINARY,
  name TEXT NOT NULL COLLATE BINARY,
  tier TEXT NOT NULL COLLATE BINARY CHECK (tier IN ('blue', 'purple', 'pink', 'red', 'gold')),
  image_url TEXT NOT NULL COLLATE BINARY,
  stock_total INTEGER CHECK (
    stock_total IS NULL OR (typeof(stock_total) = 'integer' AND stock_total >= 0)
  ),
  stock_left INTEGER CHECK (
    stock_left IS NULL OR (typeof(stock_left) = 'integer' AND stock_left >= 0)
  ),
  weight INTEGER NOT NULL CHECK (typeof(weight) = 'integer' AND weight > 0),
  is_fallback INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (typeof(sort_order) = 'integer' AND sort_order >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  CHECK (
    (is_fallback = 1 AND stock_total IS NULL AND stock_left IS NULL)
    OR (
      is_fallback = 0
      AND stock_total IS NOT NULL
      AND stock_left IS NOT NULL
      AND stock_left <= stock_total
    )
  )
);

CREATE TABLE newyear_2027_draw (
  id TEXT PRIMARY KEY NOT NULL COLLATE BINARY
    CHECK (length(id) = 43 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
  user_id TEXT NOT NULL COLLATE BINARY
    REFERENCES identity_account(id) ON DELETE RESTRICT,
  prize_id TEXT NOT NULL COLLATE BINARY
    REFERENCES newyear_2027_prize(id) ON DELETE RESTRICT,
  tier TEXT NOT NULL COLLATE BINARY CHECK (tier IN ('blue', 'purple', 'pink', 'red', 'gold')),
  draw_number INTEGER NOT NULL CHECK (typeof(draw_number) = 'integer' AND draw_number >= 1),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer' AND created_at >= 0),
  request_id TEXT NOT NULL UNIQUE COLLATE BINARY
    CHECK (length(request_id) BETWEEN 8 AND 128 AND request_id NOT GLOB '*[^A-Za-z0-9_-]*'),
  redeemed INTEGER NOT NULL DEFAULT 0 CHECK (redeemed IN (0, 1)),
  redeemed_at INTEGER CHECK (
    redeemed_at IS NULL OR (typeof(redeemed_at) = 'integer' AND redeemed_at >= created_at)
  ),
  UNIQUE (user_id, draw_number)
);

CREATE INDEX newyear_2027_draw_user_created_idx
ON newyear_2027_draw(user_id, created_at DESC);

CREATE INDEX newyear_2027_draw_created_idx
ON newyear_2027_draw(created_at DESC);

CREATE INDEX newyear_2027_draw_prize_idx
ON newyear_2027_draw(prize_id);

CREATE TRIGGER newyear_2027_draw_stock_guard
AFTER INSERT ON newyear_2027_draw
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM newyear_2027_prize
      WHERE id = NEW.prize_id
        AND tier = NEW.tier
        AND active = 1
        AND (is_fallback = 1 OR stock_left > 0)
    )
    THEN RAISE(ABORT, 'newyear_2027_prize_unavailable')
  END;
  UPDATE newyear_2027_prize
  SET stock_left = stock_left - 1
  WHERE id = NEW.prize_id
    AND is_fallback = 0
    AND stock_left > 0;
END;

INSERT INTO newyear_2027_prize
  (id, name, tier, image_url, stock_total, stock_left, weight, is_fallback, sort_order, active)
VALUES
  ('ny2027-gold-01', '2027 跨年非凡大奖（占位）', 'gold', '/newyear-2027/prizes/gold.png', 1, 1, 2, 0, 1, 1),
  ('ny2027-red-01', '2027 跨年隐秘好礼（占位）', 'red', '/newyear-2027/prizes/red.png', 3, 3, 8, 0, 2, 1),
  ('ny2027-pink-01', '2027 跨年保密周边（占位）', 'pink', '/newyear-2027/prizes/pink.png', 8, 8, 25, 0, 3, 1),
  ('ny2027-purple-01', '2027 跨年受限纪念（占位）', 'purple', '/newyear-2027/prizes/purple.png', 20, 20, 115, 0, 4, 1),
  ('ny2027-blue-fallback', '2027 跨年纪念称号 · 军规保底', 'blue', '/newyear-2027/prizes/blue.png', NULL, NULL, 850, 1, 5, 1);
