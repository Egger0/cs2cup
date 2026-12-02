import 'server-only'

import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { dailyCheckIn } from './stardust.ts'
import { previousDate, shanghaiDate } from './qq-automation.ts'

export type QqUnlinkResult = { ok: true } | { ok: false; reason: 'not_bound' }

export type QqCheckInResult =
  | { kind: 'unbound' }
  | { kind: 'already_checked_in'; streak: number }
  | { kind: 'checked_in'; streak: number; rank: number; reward: number }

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
): Promise<QqCheckInResult> {
  const link = await activeLink(database, input.groupOpenId, input.memberOpenId)
  if (!link) return { kind: 'unbound' }
  const checkIn = await dailyCheckIn(database, link.account_id, now)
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
