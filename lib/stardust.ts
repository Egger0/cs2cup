import 'server-only'

import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { makeupCardBalance } from './check-in-makeup-card.ts'
import { previousDate, shanghaiDate } from './qq-automation.ts'

export {
  MAKEUP_CARD_LOOKBACK_DAYS,
  MAKEUP_CARD_PRICE,
  applyMakeupCard,
  makeupCardBalance,
  purchaseMakeupCard,
  type ApplyMakeupCardResult,
  type PurchaseMakeupCardResult,
} from './check-in-makeup-card.ts'

export const STARDUST_REWARDS = { check_in: 10, matchday: 20 } as const
export const STARDUST_STAKE_LIMIT = 1000
export const MEMBERSHIP_REWARD_HINT = '成员资格审核通过后，签到才会发放星尘。'

export type StardustGrantKind = keyof typeof STARDUST_REWARDS
export type CheckInMode = 'steady' | 'lucky'

export const LUCKY_CHECK_IN_JACKPOT = 777
const LUCKY_CHECK_IN_JACKPOT_WEIGHT = 15
export const LUCKY_CHECK_IN_TIERS = [
  { min: 1, max: 4, weight: 1996 },
  { min: 5, max: 9, weight: 3995 },
  { min: 10, max: 14, weight: 2495 },
  { min: 15, max: 19, weight: 1100 },
  { min: 20, max: 20, weight: 399 },
] as const
export const LUCKY_CHECK_IN_MAX = LUCKY_CHECK_IN_TIERS.at(-1)!.max
export const LUCKY_CHECK_IN_ROLLS =
  LUCKY_CHECK_IN_JACKPOT_WEIGHT + LUCKY_CHECK_IN_TIERS.reduce((sum, tier) => sum + tier.weight, 0)

export function luckyCheckInReward(roll: number) {
  if (!Number.isInteger(roll) || roll < 0 || roll >= LUCKY_CHECK_IN_ROLLS)
    throw new RangeError(`Lucky check-in roll out of range: ${roll}`)
  if (roll < LUCKY_CHECK_IN_JACKPOT_WEIGHT) return LUCKY_CHECK_IN_JACKPOT
  let rest = roll - LUCKY_CHECK_IN_JACKPOT_WEIGHT
  for (const tier of LUCKY_CHECK_IN_TIERS) {
    if (rest < tier.weight)
      return tier.min + Math.floor((rest * (tier.max - tier.min + 1)) / tier.weight)
    rest -= tier.weight
  }
  throw new RangeError(`Lucky check-in roll out of range: ${roll}`)
}

function luckyCheckInRoll() {
  const limit = 2 ** 32 - (2 ** 32 % LUCKY_CHECK_IN_ROLLS)
  const value = new Uint32Array(1)
  for (;;) {
    const [roll] = crypto.getRandomValues(value) as Uint32Array & [number]
    if (roll < limit) return roll % LUCKY_CHECK_IN_ROLLS
  }
}

export type PredictionStatus = 'open' | 'won' | 'lost' | 'void'

export interface StardustPrediction {
  readonly matchId: number
  readonly tournamentSlug: string
  readonly tournamentTitle: string
  readonly roundLabel: string
  readonly teamName: string
  readonly stake: number
  readonly status: PredictionStatus
  readonly delta: number
  readonly placedAt: number
}

export interface StardustWallet {
  readonly eligible: boolean
  readonly balance: number
  readonly makeupCards: number
  readonly checkedInToday: boolean
  readonly matchdayToday: boolean
  readonly predictions: StardustPrediction[]
}

const APPROVED_MEMBER = `EXISTS (
  SELECT 1 FROM identity_membership
  WHERE account_id = ? AND status = 'approved' AND revoked_at IS NULL
)`

const RUNNING_TOURNAMENT = `EXISTS (SELECT 1 FROM tournament WHERE status = 'running')`

export function stardustGrantStatement(
  database: IdentityDatabase,
  accountId: string,
  kind: StardustGrantKind,
  now: number,
  amount: number = STARDUST_REWARDS[kind],
) {
  return database
    .prepare(
      `INSERT OR IGNORE INTO stardust_grant (account_id, kind, grant_date, amount, granted_at)
       SELECT ?, ?, ?, ?, ? WHERE ${APPROVED_MEMBER}
         ${kind === 'matchday' ? `AND ${RUNNING_TOURNAMENT}` : ''}`,
    )
    .bind(accountId, kind, shanghaiDate(now), amount, now, accountId)
}

export async function stardustGrantedAt(
  database: IdentityDatabase,
  accountId: string,
  kind: StardustGrantKind,
  now: number,
) {
  const row = await database
    .prepare(
      `SELECT granted_at AS grantedAt FROM stardust_grant
       WHERE account_id = ? AND kind = ? AND grant_date = ?`,
    )
    .bind(accountId, kind, shanghaiDate(now))
    .first<{ grantedAt: number }>()
  return row?.grantedAt ?? null
}

export async function approvedMember(database: IdentityDatabase, accountId: string) {
  const row = await database
    .prepare(`SELECT ${APPROVED_MEMBER} AS eligible`)
    .bind(accountId)
    .first<{ eligible: number }>()
  return row?.eligible === 1
}

export async function stardustBalance(database: IdentityDatabase, accountId: string) {
  const row = await database
    .prepare('SELECT balance FROM stardust_balance WHERE account_id = ?')
    .bind(accountId)
    .first<{ balance: number }>()
  return Number(row?.balance ?? 0)
}

export interface DailyCheckIn {
  readonly fresh: boolean
  readonly streak: number
  readonly signedAt: number
  readonly reward: number
}

export async function dailyCheckIn(
  database: IdentityDatabase,
  accountId: string,
  now: number,
  mode: CheckInMode = 'steady',
): Promise<DailyCheckIn> {
  const today = shanghaiDate(now)
  await database.batch([
    database
      .prepare(
        `INSERT OR IGNORE INTO qq_daily_check_in (account_id, check_in_date, signed_at)
         VALUES (?, ?, ?)`,
      )
      .bind(accountId, today, now),
    database
      .prepare(
        `INSERT INTO qq_check_in_streak (account_id, current_streak, last_check_in_date, last_signed_at)
         SELECT ?, CASE
           WHEN (SELECT last_check_in_date FROM qq_check_in_streak WHERE account_id = ?) = ?
             THEN COALESCE((SELECT current_streak FROM qq_check_in_streak WHERE account_id = ?), 0) + 1
           ELSE 1
         END, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM qq_daily_check_in
           WHERE account_id = ? AND check_in_date = ? AND signed_at = ?
         )
         AND NOT EXISTS (
           SELECT 1 FROM qq_check_in_streak
           WHERE account_id = ? AND last_check_in_date = ?
         )
         ON CONFLICT(account_id) DO UPDATE SET
           current_streak = excluded.current_streak,
           last_check_in_date = excluded.last_check_in_date,
           last_signed_at = excluded.last_signed_at`,
      )
      .bind(
        accountId,
        accountId,
        previousDate(today),
        accountId,
        today,
        now,
        accountId,
        today,
        now,
        accountId,
        today,
      ),
    stardustGrantStatement(
      database,
      accountId,
      'check_in',
      now,
      mode === 'lucky' ? luckyCheckInReward(luckyCheckInRoll()) : STARDUST_REWARDS.check_in,
    ),
  ])
  const [streak, grant] = await Promise.all([
    database
      .prepare(
        `SELECT current_streak AS streak, last_signed_at AS signedAt
         FROM qq_check_in_streak WHERE account_id = ? LIMIT 1`,
      )
      .bind(accountId)
      .first<{ streak: number; signedAt: number }>(),
    database
      .prepare(
        `SELECT granted_at AS grantedAt, amount FROM stardust_grant
         WHERE account_id = ? AND kind = 'check_in' AND grant_date = ?`,
      )
      .bind(accountId, today)
      .first<{ grantedAt: number; amount: number }>(),
  ])
  if (!streak) throw new Error('Daily check-in streak was not recorded')
  return {
    fresh: streak.signedAt === now,
    streak: streak.streak,
    signedAt: streak.signedAt,
    reward: grant?.grantedAt === now ? grant.amount : 0,
  }
}

export async function checkedInToday(database: IdentityDatabase, accountId: string, now: number) {
  const row = await database
    .prepare(
      'SELECT 1 AS present FROM qq_daily_check_in WHERE account_id = ? AND check_in_date = ?',
    )
    .bind(accountId, shanghaiDate(now))
    .first<{ present: number }>()
  return row !== null
}

interface PredictionRow {
  matchId: number
  tournamentSlug: string
  tournamentTitle: string
  roundLabel: string
  teamName: string
  stake: number
  status: PredictionStatus
  delta: number
  placedAt: number
}

export async function stardustWallet(
  database: IdentityDatabase,
  accountId: string,
  now: number,
): Promise<StardustWallet> {
  await stardustGrantStatement(database, accountId, 'matchday', now).run()
  const [eligible, balance, makeupCards, checkIn, matchday, predictions] = await Promise.all([
    approvedMember(database, accountId),
    stardustBalance(database, accountId),
    makeupCardBalance(database, accountId),
    checkedInToday(database, accountId, now),
    stardustGrantedAt(database, accountId, 'matchday', now),
    database
      .prepare(
        `SELECT outcome.match_id AS matchId, tournament.slug AS tournamentSlug,
                tournament.title AS tournamentTitle, m.round_label AS roundLabel,
                team.name AS teamName, outcome.stake, outcome.status, outcome.delta,
                outcome.placed_at AS placedAt
         FROM match_prediction_outcome AS outcome
         JOIN match AS m ON m.id = outcome.match_id
         JOIN tournament ON tournament.id = m.tournament_id
         JOIN team ON team.id = outcome.team_id
         WHERE outcome.account_id = ?
         ORDER BY outcome.placed_at DESC
         LIMIT 12`,
      )
      .bind(accountId)
      .all<PredictionRow>(),
  ])
  return {
    eligible,
    balance,
    makeupCards,
    checkedInToday: checkIn,
    matchdayToday: matchday !== null,
    predictions: predictions.results.map(row => ({ ...row, delta: Number(row.delta) })),
  }
}
