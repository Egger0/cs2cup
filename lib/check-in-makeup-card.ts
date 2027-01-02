import 'server-only'

import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { previousDate, shanghaiDate } from './qq-automation.ts'

export const MAKEUP_CARD_PRICE = 288
export const MAKEUP_CARD_LOOKBACK_DAYS = 7

async function currentStardustBalance(database: IdentityDatabase, accountId: string) {
  const row = await database
    .prepare('SELECT balance FROM stardust_balance WHERE account_id = ?')
    .bind(accountId)
    .first<{ balance: number }>()
  return Number(row?.balance ?? 0)
}

export async function makeupCardBalance(database: IdentityDatabase, accountId: string) {
  const row = await database
    .prepare('SELECT balance FROM check_in_makeup_card_balance WHERE account_id = ?')
    .bind(accountId)
    .first<{ balance: number }>()
  return Number(row?.balance ?? 0)
}

export type PurchaseMakeupCardResult =
  | { ok: true; balance: number; cards: number }
  | { ok: false; reason: 'insufficient_stardust'; balance: number }

export async function purchaseMakeupCard(
  database: IdentityDatabase,
  accountId: string,
  now: number,
): Promise<PurchaseMakeupCardResult> {
  try {
    await database
      .prepare(
        `INSERT INTO check_in_makeup_card_ledger (id, account_id, delta, kind, target_date, created_at)
         VALUES (?, ?, 1, 'purchase', NULL, ?)`,
      )
      .bind(crypto.randomUUID(), accountId, now)
      .run()
  } catch (error) {
    if (error instanceof Error && error.message.includes('makeup_card_insufficient_stardust')) {
      return {
        ok: false,
        reason: 'insufficient_stardust',
        balance: await currentStardustBalance(database, accountId),
      }
    }
    throw error
  }
  const [balance, cards] = await Promise.all([
    currentStardustBalance(database, accountId),
    makeupCardBalance(database, accountId),
  ])
  return { ok: true, balance, cards }
}

export type ApplyMakeupCardResult =
  | { ok: true; date: string; streak: number; remainingCards: number }
  | { ok: false; reason: 'no_cards' | 'no_missed_date' }

function recentMissedCandidates(now: number) {
  const dates: string[] = []
  let cursor = shanghaiDate(now)
  for (let i = 0; i < MAKEUP_CARD_LOOKBACK_DAYS; i += 1) {
    cursor = previousDate(cursor)
    dates.push(cursor)
  }
  return dates
}

export async function applyMakeupCard(
  database: IdentityDatabase,
  accountId: string,
  now: number,
): Promise<ApplyMakeupCardResult> {
  const candidates = recentMissedCandidates(now)
  const oldest = candidates.at(-1)!
  const latest = candidates[0]!
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if ((await makeupCardBalance(database, accountId)) < 1) {
      return { ok: false, reason: 'no_cards' }
    }
    const existing = await database
      .prepare(
        `SELECT check_in_date AS date FROM qq_daily_check_in
         WHERE account_id = ? AND check_in_date BETWEEN ? AND ?`,
      )
      .bind(accountId, oldest, latest)
      .all<{ date: string }>()
    const checked = new Set(existing.results.map(row => row.date))
    const targetDate = candidates.find(date => !checked.has(date))
    if (!targetDate) return { ok: false, reason: 'no_missed_date' }
    try {
      await database.batch([
        database
          .prepare(
            `INSERT INTO check_in_makeup_card_ledger (id, account_id, delta, kind, target_date, created_at)
             VALUES (?, ?, -1, 'use', ?, ?)`,
          )
          .bind(crypto.randomUUID(), accountId, targetDate, now),
        database
          .prepare(
            `WITH RECURSIVE latest_date(d) AS (
               SELECT MAX(check_in_date) FROM qq_daily_check_in WHERE account_id = ?
             ),
             chain(d, n) AS (
               SELECT d, 1 FROM latest_date WHERE d IS NOT NULL
               UNION ALL
               SELECT date(chain.d, '-1 day'), chain.n + 1
               FROM chain
               WHERE EXISTS (
                 SELECT 1 FROM qq_daily_check_in
                 WHERE account_id = ? AND check_in_date = date(chain.d, '-1 day')
               )
             )
             INSERT INTO qq_check_in_streak (account_id, current_streak, last_check_in_date, last_signed_at)
             SELECT
               ?,
               MAX(chain.n),
               (SELECT d FROM latest_date),
               (SELECT signed_at FROM qq_daily_check_in
                WHERE account_id = ? AND check_in_date = (SELECT d FROM latest_date))
             FROM chain
             WHERE (SELECT d FROM latest_date) IS NOT NULL
             ON CONFLICT(account_id) DO UPDATE SET
               current_streak = excluded.current_streak,
               last_check_in_date = excluded.last_check_in_date,
               last_signed_at = excluded.last_signed_at`,
          )
          .bind(accountId, accountId, accountId, accountId),
      ])
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.includes('makeup_card_insufficient_cards')) {
          return { ok: false, reason: 'no_cards' }
        }
        if (
          error.message.includes('makeup_card_date_already_checked_in') ||
          error.message.includes('UNIQUE constraint failed')
        ) {
          continue
        }
      }
      throw error
    }
    const [streak, remainingCards] = await Promise.all([
      database
        .prepare('SELECT current_streak AS streak FROM qq_check_in_streak WHERE account_id = ?')
        .bind(accountId)
        .first<{ streak: number }>(),
      makeupCardBalance(database, accountId),
    ])
    if (!streak) throw new Error('Makeup check-in streak was not recorded')
    return { ok: true, date: targetDate, streak: streak.streak, remainingCards }
  }
  return { ok: false, reason: 'no_missed_date' }
}
