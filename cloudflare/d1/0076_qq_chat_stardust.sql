CREATE TABLE qq_chat_stardust (
  group_openid TEXT NOT NULL,
  message_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES identity_account(id) ON DELETE CASCADE,
  reward_date TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (group_openid, message_id),
  UNIQUE (account_id, reward_date, content_hash)
);

CREATE TRIGGER qq_chat_stardust_grant
AFTER INSERT ON qq_chat_stardust
BEGIN
  INSERT INTO stardust_adjustment (id, account_id, amount, reason, created_at)
  VALUES ('qq-chat:' || json_array(NEW.group_openid, NEW.message_id),
          NEW.account_id, 5, 'QQ群发言奖励', NEW.sent_at);
END;
