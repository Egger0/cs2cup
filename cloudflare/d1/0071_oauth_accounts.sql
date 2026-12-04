CREATE TABLE identity_oauth_account (
  id TEXT PRIMARY KEY NOT NULL
    CHECK (length(id) = 43 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
  user_id TEXT NOT NULL REFERENCES identity_account(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'discord', 'github')),
  provider_uid TEXT NOT NULL
    CHECK (length(provider_uid) BETWEEN 1 AND 255 AND provider_uid = trim(provider_uid)),
  email TEXT,
  username TEXT,
  avatar TEXT,
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer' AND created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (typeof(updated_at) = 'integer' AND updated_at >= created_at),
  UNIQUE (provider, provider_uid),
  UNIQUE (user_id, provider)
);

INSERT INTO identity_oauth_account
  (id, user_id, provider, provider_uid, email, created_at, updated_at)
SELECT id, id, 'google', google_sub, verified_email, created_at, updated_at
FROM identity_account
WHERE google_sub IS NOT NULL;

CREATE TRIGGER identity_oauth_account_binding_guard
BEFORE UPDATE ON identity_oauth_account
WHEN NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id
  OR NEW.provider IS NOT OLD.provider OR NEW.provider_uid IS NOT OLD.provider_uid
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'OAuth account binding is immutable');
END;

CREATE TRIGGER identity_oauth_google_legacy_insert
AFTER INSERT ON identity_account
WHEN NEW.google_sub IS NOT NULL
BEGIN
  INSERT INTO identity_oauth_account
    (id, user_id, provider, provider_uid, email, created_at, updated_at)
  VALUES
    (NEW.id, NEW.id, 'google', NEW.google_sub, NEW.verified_email, NEW.created_at, NEW.updated_at);
END;

CREATE TRIGGER identity_oauth_google_legacy_update
AFTER UPDATE OF google_sub ON identity_account
WHEN OLD.google_sub IS NULL AND NEW.google_sub IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM identity_oauth_account
    WHERE user_id = NEW.id AND provider = 'google' AND provider_uid = NEW.google_sub
  )
BEGIN
  INSERT INTO identity_oauth_account
    (id, user_id, provider, provider_uid, email, created_at, updated_at)
  VALUES
    (NEW.id, NEW.id, 'google', NEW.google_sub, NEW.verified_email, NEW.updated_at, NEW.updated_at);
END;
