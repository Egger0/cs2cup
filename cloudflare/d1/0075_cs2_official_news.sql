CREATE TABLE cs2_official_news (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  url TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  synced_at INTEGER NOT NULL
);

CREATE INDEX cs2_official_news_published_idx ON cs2_official_news(published_at DESC);
