ALTER TABLE identity_account
ADD COLUMN google_sub TEXT COLLATE BINARY
  CHECK (
    google_sub IS NULL OR (length(google_sub) BETWEEN 1 AND 255 AND google_sub = trim(google_sub))
  );

ALTER TABLE identity_account
ADD COLUMN verified_email TEXT COLLATE NOCASE
  CHECK (
    verified_email IS NULL
    OR (
      length(verified_email) BETWEEN 3 AND 254
      AND verified_email = trim(verified_email) COLLATE BINARY
      AND verified_email = lower(verified_email) COLLATE BINARY
      AND instr(verified_email, '@') > 1
    )
  );

CREATE UNIQUE INDEX identity_account_google_sub_idx
ON identity_account(google_sub)
WHERE google_sub IS NOT NULL;

CREATE UNIQUE INDEX identity_account_verified_email_idx
ON identity_account(verified_email)
WHERE verified_email IS NOT NULL;

CREATE TRIGGER identity_account_google_sub_update_guard
BEFORE UPDATE OF google_sub ON identity_account
WHEN OLD.google_sub IS NOT NULL AND NEW.google_sub IS NOT OLD.google_sub
BEGIN
  SELECT RAISE(ABORT, 'Google subject is already bound');
END;

CREATE TRIGGER identity_session_google_insert_guard
BEFORE INSERT ON identity_session
WHEN NEW.auth_method = 'oidc' AND NEW.recovery_restricted = 0
  AND NOT EXISTS (
    SELECT 1 FROM identity_account
    WHERE id = NEW.account_id AND google_sub IS NOT NULL
  )
BEGIN
  SELECT RAISE(ABORT, 'OIDC sign-in requires a bound Google subject');
END;
