CREATE TABLE identity_oauth_unlinked (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'discord', 'github')),
  provider_uid TEXT NOT NULL,
  PRIMARY KEY (provider, provider_uid)
) WITHOUT ROWID;

DROP TRIGGER identity_account_google_sub_update_guard;

CREATE TRIGGER identity_account_google_sub_update_guard
BEFORE UPDATE OF google_sub ON identity_account
WHEN OLD.google_sub IS NOT NULL AND NEW.google_sub IS NOT OLD.google_sub
  AND (
    NEW.google_sub IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM identity_oauth_account
      WHERE user_id = OLD.id AND provider = 'google' AND provider_uid = OLD.google_sub
    )
    OR NOT EXISTS (
      SELECT 1 FROM identity_oauth_unlinked
      WHERE provider = 'google' AND provider_uid = OLD.google_sub
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'Google subject is already bound');
END;

CREATE TRIGGER identity_oauth_account_unlink
AFTER DELETE ON identity_oauth_account
BEGIN
  INSERT INTO identity_oauth_unlinked (provider, provider_uid)
  VALUES (OLD.provider, OLD.provider_uid)
  ON CONFLICT (provider, provider_uid) DO NOTHING;

  UPDATE identity_account
  SET google_sub = NULL, revision = revision + 1,
      write_nonce = substr(hex(randomblob(22)), 1, 43)
  WHERE id = OLD.user_id AND OLD.provider = 'google' AND google_sub = OLD.provider_uid;

  UPDATE identity_session
  SET revoked_at = MAX(created_at, unixepoch() * 1000), revoke_reason = 'oauth_unlinked',
      revision = revision + 1, write_nonce = substr(hex(randomblob(22)), 1, 43)
  WHERE account_id = OLD.user_id AND auth_method = 'oidc'
    AND recovery_restricted = 0 AND revoked_at IS NULL;
END;
