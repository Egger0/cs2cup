CREATE TABLE cs2_bulletin_item (
  item_key TEXT PRIMARY KEY,
  published_at INTEGER NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX cs2_bulletin_time ON cs2_bulletin_item(published_at);
ALTER TABLE qq_bot_delivery_log ADD COLUMN bulletin_keys TEXT;
ALTER TABLE qq_bot_delivery_log ADD COLUMN bulletin_state TEXT;
ALTER TABLE qq_bot_delivery_log ADD COLUMN bulletin_attempt INTEGER;
ALTER TABLE qq_bot_delivery_log ADD COLUMN bulletin_at INTEGER;
CREATE INDEX qq_bulletin_history ON qq_bot_delivery_log(group_openid, bulletin_at);
