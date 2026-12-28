CREATE TABLE qq_announce_log (
  idempotency_key TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('sending', 'sent', 'failed')),
  qq_message_id TEXT,
  qq_accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX qq_announce_log_rate ON qq_announce_log (created_at, state);
