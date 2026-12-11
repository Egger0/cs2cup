import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { shanghaiDate } from './qq-automation.ts'

export const QQ_CHAT_DAILY_LIMIT = 20
export const QQ_CHAT_REWARD = 5

export function recordQqChatReward(
  db: IdentityDatabase,
  group: string,
  member: string,
  messageId: string,
  contentHash: string,
  sentAt: number,
) {
  const rewardDate = shanghaiDate(sentAt)
  return db
    .prepare(
      `INSERT INTO qq_chat_stardust
         (group_openid, message_id, account_id, reward_date, content_hash, sent_at)
       SELECT link.group_openid, ?, link.account_id, ?, ?, ?
       FROM qq_account_link AS link
       JOIN identity_account AS account ON account.id = link.account_id AND account.status = 'active'
       WHERE link.group_openid = ? AND link.member_openid = ?
         AND (SELECT COUNT(*) FROM qq_chat_stardust
              WHERE account_id = link.account_id AND reward_date = ?) < ?
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      messageId,
      rewardDate,
      contentHash,
      sentAt,
      group,
      member,
      rewardDate,
      QQ_CHAT_DAILY_LIMIT,
    )
    .run()
}

export async function qqChatRewardCount(db: IdentityDatabase, accountId: string, now: number) {
  const row = await db
    .prepare(
      'SELECT COUNT(*) AS count FROM qq_chat_stardust WHERE account_id = ? AND reward_date = ?',
    )
    .bind(accountId, shanghaiDate(now))
    .first<{ count: number }>()
  return row?.count ?? 0
}
