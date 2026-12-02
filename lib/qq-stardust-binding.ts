import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import type { IdentityDatabase } from './identity/internal/contracts.ts'

const CODE = /^[a-f0-9]{24}$/i
const MINUTE = 60_000
const hash = (value: string) => createHash('sha256').update(value.toLowerCase()).digest('hex')

export async function startQqStardustBinding(
  database: IdentityDatabase,
  accountId: string,
  now = Date.now(),
) {
  const code = randomBytes(12).toString('hex')
  await database.batch([
    database
      .prepare('DELETE FROM qq_binding_code WHERE account_id = ? OR expires_at <= ?')
      .bind(accountId, now),
    database
      .prepare(
        `INSERT INTO qq_binding_code (code_hash, account_id, expires_at, created_at)
       VALUES (?, ?, ?, ?)`,
      )
      .bind(hash(code), accountId, now + 10 * MINUTE, now),
  ])
  return code
}

export async function claimQqStardustCode(
  database: IdentityDatabase,
  code: string,
  group: string,
  member: string,
  now = Date.now(),
) {
  if (!CODE.test(code)) return null
  const receipt = randomBytes(12).toString('hex')
  const row = await database
    .prepare(
      `INSERT INTO qq_stardust_receipt (code_hash, challenge_hash, group_openid, member_openid)
     SELECT ?, code_hash, ?, ? FROM qq_binding_code
     WHERE code_hash = ? AND expires_at > ?
       AND (SELECT COUNT(*) FROM qq_stardust_receipt WHERE challenge_hash = ?) < 10
     ON CONFLICT(challenge_hash, group_openid, member_openid)
     DO UPDATE SET code_hash = excluded.code_hash
     RETURNING code_hash`,
    )
    .bind(hash(receipt), group, member, hash(code), now, hash(code))
    .first()
  return row ? receipt : null
}

export async function confirmQqStardustBinding(
  database: IdentityDatabase,
  accountId: string,
  group: string,
  receipt: string,
  now = Date.now(),
) {
  if (!CODE.test(receipt)) return false
  const row = await database
    .prepare(
      `INSERT INTO qq_account_link (account_id, group_openid, member_openid, linked_at, stardust_verified_at)
     SELECT challenge.account_id, receipt.group_openid, receipt.member_openid, ?, ?
     FROM qq_stardust_receipt AS receipt
     JOIN qq_binding_code AS challenge ON challenge.code_hash = receipt.challenge_hash
     WHERE receipt.code_hash = ? AND receipt.group_openid = ? AND challenge.account_id = ?
       AND challenge.expires_at > ?
       AND NOT EXISTS (
         SELECT 1 FROM qq_account_link AS other
         WHERE other.member_openid = receipt.member_openid AND other.account_id <> challenge.account_id
       )
     ON CONFLICT(account_id) DO UPDATE SET stardust_verified_at = excluded.stardust_verified_at
     WHERE qq_account_link.group_openid = excluded.group_openid
       AND qq_account_link.member_openid = excluded.member_openid
     RETURNING account_id`,
    )
    .bind(now, now, hash(receipt), group, accountId, now)
    .first()
  return Boolean(row)
}

export async function qqStardustBound(
  database: IdentityDatabase,
  accountId: string,
  group: string,
) {
  const row = await database
    .prepare(
      `SELECT 1 FROM qq_account_link
     WHERE account_id = ? AND group_openid = ? AND stardust_verified_at IS NOT NULL`,
    )
    .bind(accountId, group)
    .first()
  return Boolean(row)
}
