CREATE TABLE qq_group_command_receipt (
  group_openid TEXT NOT NULL,
  message_id TEXT NOT NULL,
  received_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (group_openid, message_id)
);

CREATE INDEX qq_group_command_receipt_time_idx
ON qq_group_command_receipt (received_at);

CREATE TRIGGER qq_group_command_receipt_prune
AFTER INSERT ON qq_group_command_receipt
BEGIN
  DELETE FROM qq_group_command_receipt WHERE received_at < NEW.received_at - 3600;
END;
