import 'server-only'

import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { evaluateUsernamePolicy } from './identity/internal/username-policy.ts'
import { applyMakeupCard, dailyCheckIn, purchaseMakeupCard, type CheckInMode } from './stardust.ts'
import { previousDate, shanghaiDate } from './qq-automation.ts'

export type QqUnlinkResult = { ok: true } | { ok: false; reason: 'not_bound' }

type QqLinkResult =
  | { ok: true }
  | {
      ok: false
      reason: 'invalid_username' | 'username_not_found' | 'already_bound' | 'account_bound'
    }

export type QqCheckInResult =
  | { kind: 'unbound' }
  | { kind: 'already_checked_in'; streak: number }
  | { kind: 'checked_in'; streak: number; rank: number; reward: number }

export type QqMakeupCheckInResult =
  | { kind: 'unbound' }
  | { kind: 'no_cards' }
  | { kind: 'no_missed_date' }
  | { kind: 'made_up'; date: string; streak: number; remainingCards: number }

export type QqBuyMakeupCardResult =
  | { kind: 'unbound' }
  | { kind: 'insufficient_stardust'; balance: number }
  | { kind: 'purchased'; balance: number; cards: number }

export interface QqLeaderboardEntry {
  displayName: string
  streak: number
  lastCheckInDate: string
}

interface LinkRow {
  account_id: string
}

function validOpenId(value: string) {
  return value.length > 0 && value.length <= 256 && value === value.trim()
}

async function activeLink(database: IdentityDatabase, groupOpenId: string, memberOpenId: string) {
  return database
    .prepare(
      `SELECT link.account_id
       FROM qq_account_link AS link
       JOIN identity_account AS account ON account.id = link.account_id
       WHERE link.group_openid = ? AND link.member_openid = ? AND account.status = 'active'
       LIMIT 1`,
    )
    .bind(groupOpenId, memberOpenId)
    .first<LinkRow>()
}

export async function qqLinkedAccountId(
  database: IdentityDatabase,
  groupOpenId: string,
  memberOpenId: string,
) {
  if (!validOpenId(groupOpenId) || !validOpenId(memberOpenId)) return null
  return (await activeLink(database, groupOpenId, memberOpenId))?.account_id ?? null
}

export async function qqAccountBound(
  database: IdentityDatabase,
  accountId: string,
  groupOpenId: string,
) {
  return Boolean(
    await database
      .prepare('SELECT 1 FROM qq_account_link WHERE account_id = ? AND group_openid = ?')
      .bind(accountId, groupOpenId)
      .first(),
  )
}

export async function linkQqAccountByUsername(
  database: IdentityDatabase,
  input: { groupOpenId: string; memberOpenId: string; username: string },
  now = Date.now(),
): Promise<QqLinkResult> {
  const { groupOpenId, memberOpenId } = input
  const username = evaluateUsernamePolicy(input.username)
  if (!validOpenId(groupOpenId) || !validOpenId(memberOpenId) || !username.ok)
    return { ok: false, reason: 'invalid_username' }
  if (await activeLink(database, groupOpenId, memberOpenId))
    return { ok: false, reason: 'already_bound' }
  const candidate = await database
    .prepare(
      `SELECT account.id AS account_id
       FROM identity_password_credential AS credential
       JOIN identity_account AS account ON account.id = credential.account_id
       WHERE credential.username = ? AND account.status = 'active'
       LIMIT 1`,
    )
    .bind(username.username)
    .first<LinkRow>()
  if (!candidate) return { ok: false, reason: 'username_not_found' }

  await database
    .prepare(
      `INSERT INTO qq_account_link (account_id, group_openid, member_openid, linked_at)
       VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    )
    .bind(candidate.account_id, groupOpenId, memberOpenId, now)
    .run()
  const linked = await activeLink(database, groupOpenId, memberOpenId)
  if (linked?.account_id === candidate.account_id) return { ok: true }
  return { ok: false, reason: linked ? 'already_bound' : 'account_bound' }
}

export async function unlinkQqAccount(
  database: IdentityDatabase,
  input: { groupOpenId: string; memberOpenId: string },
): Promise<QqUnlinkResult> {
  const { groupOpenId, memberOpenId } = input
  if (!validOpenId(groupOpenId) || !validOpenId(memberOpenId))
    return { ok: false, reason: 'not_bound' }
  if (!(await activeLink(database, groupOpenId, memberOpenId)))
    return { ok: false, reason: 'not_bound' }
  await database
    .prepare('DELETE FROM qq_account_link WHERE group_openid = ? AND member_openid = ?')
    .bind(groupOpenId, memberOpenId)
    .run()
  return (await activeLink(database, groupOpenId, memberOpenId))
    ? { ok: false, reason: 'not_bound' }
    : { ok: true }
}

export async function checkInFromQq(
  database: IdentityDatabase,
  input: { groupOpenId: string; memberOpenId: string },
  now = Date.now(),
  mode: CheckInMode = 'steady',
): Promise<QqCheckInResult> {
  const link = await activeLink(database, input.groupOpenId, input.memberOpenId)
  if (!link) return { kind: 'unbound' }
  const checkIn = await dailyCheckIn(database, link.account_id, now, mode)
  if (!checkIn.fresh) return { kind: 'already_checked_in', streak: checkIn.streak }
  const today = shanghaiDate(now)
  const yesterday = previousDate(today)
  const ahead = await database
    .prepare(
      `SELECT COUNT(*) AS count
       FROM qq_check_in_streak AS streak
       JOIN qq_account_link AS link ON link.account_id = streak.account_id
       JOIN identity_account AS account ON account.id = streak.account_id
       WHERE link.group_openid = ? AND account.status = 'active'
         AND streak.last_check_in_date IN (?, ?)
         AND (streak.current_streak > ?
           OR (streak.current_streak = ? AND streak.last_signed_at < ?))`,
    )
    .bind(input.groupOpenId, today, yesterday, checkIn.streak, checkIn.streak, checkIn.signedAt)
    .first<{ count: number }>()
  return {
    kind: 'checked_in',
    streak: checkIn.streak,
    rank: Number(ahead?.count ?? 0) + 1,
    reward: checkIn.reward,
  }
}

export async function makeupCheckInFromQq(
  database: IdentityDatabase,
  input: { groupOpenId: string; memberOpenId: string },
  now = Date.now(),
): Promise<QqMakeupCheckInResult> {
  const link = await activeLink(database, input.groupOpenId, input.memberOpenId)
  if (!link) return { kind: 'unbound' }
  const result = await applyMakeupCard(database, link.account_id, now)
  if (!result.ok) return { kind: result.reason }
  return {
    kind: 'made_up',
    date: result.date,
    streak: result.streak,
    remainingCards: result.remainingCards,
  }
}

export async function buyMakeupCardFromQq(
  database: IdentityDatabase,
  input: { groupOpenId: string; memberOpenId: string },
  now = Date.now(),
): Promise<QqBuyMakeupCardResult> {
  const link = await activeLink(database, input.groupOpenId, input.memberOpenId)
  if (!link) return { kind: 'unbound' }
  const result = await purchaseMakeupCard(database, link.account_id, now)
  if (!result.ok) return { kind: result.reason, balance: result.balance }
  return { kind: 'purchased', balance: result.balance, cards: result.cards }
}

export async function qqCheckInLeaderboard(
  database: IdentityDatabase,
  groupOpenId: string,
  now = Date.now(),
): Promise<QqLeaderboardEntry[]> {
  const today = shanghaiDate(now)
  const yesterday = previousDate(today)
  const rows = await database
    .prepare(
      `SELECT account.display_name, streak.current_streak, streak.last_check_in_date
       FROM qq_check_in_streak AS streak
       JOIN qq_account_link AS link ON link.account_id = streak.account_id
       JOIN identity_account AS account ON account.id = streak.account_id
       WHERE link.group_openid = ? AND account.status = 'active'
         AND streak.last_check_in_date IN (?, ?)
       ORDER BY streak.current_streak DESC, streak.last_signed_at ASC, account.id ASC
       LIMIT 10`,
    )
    .bind(groupOpenId, today, yesterday)
    .all<{ display_name: string; current_streak: number; last_check_in_date: string }>()
  return rows.results.map(row => ({
    displayName: row.display_name,
    streak: row.current_streak,
    lastCheckInDate: row.last_check_in_date,
  }))
}
