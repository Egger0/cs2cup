import 'server-only'

import type { IdentityDatabase } from '../identity/kernel.ts'
import { NEWYEAR_2027_PRIZES, type Newyear2027PrizeConfig } from './config.ts'
import type {
  Newyear2027DrawRecord,
  Newyear2027PrizeView,
  Newyear2027Tier,
  Newyear2027WinnerFeedItem,
} from './types.ts'
import { maskNewyear2027Nickname } from './window.ts'

const RECENT_WINNERS_LIMIT = 30
const ENDED_WINNERS_LIMIT = 200

const PRIZE_COLUMNS = `
  id, name, tier, image_url AS imageUrl, stock_total AS stockTotal,
  stock_left AS stockLeft, weight, is_fallback AS isFallback,
  sort_order AS sortOrder, active`

const DRAW_JOIN = `
  SELECT draw.id, draw.user_id AS userId, draw.prize_id AS prizeId,
         prize.name AS prizeName, draw.tier, prize.image_url AS imageUrl,
         draw.request_id AS requestId, draw.created_at AS createdAt, draw.redeemed
  FROM newyear_2027_draw AS draw
  JOIN newyear_2027_prize AS prize ON prize.id = draw.prize_id`

const WINNER_JOIN = `
  SELECT draw.id, account.display_name AS displayName, draw.prize_id AS prizeId,
         prize.name AS prizeName, draw.tier, prize.image_url AS imageUrl,
         draw.created_at AS createdAt
  FROM newyear_2027_draw AS draw
  JOIN newyear_2027_prize AS prize ON prize.id = draw.prize_id
  LEFT JOIN identity_account AS account ON account.id = draw.user_id`

interface PrizeRow {
  id: string
  name: string
  tier: Newyear2027Tier
  imageUrl: string
  stockTotal: number | null
  stockLeft: number | null
  weight: number
  isFallback: number
  sortOrder: number
  active: number
}

export interface DrawRow {
  id: string
  userId: string
  prizeId: string
  prizeName: string
  tier: Newyear2027Tier
  imageUrl: string
  requestId: string
  createdAt: number
  redeemed: number
}

interface WinnerRow {
  id: string
  displayName: string | null
  prizeId: string
  prizeName: string
  tier: Newyear2027Tier
  imageUrl: string
  createdAt: number
}

export function toPrizeView(row: PrizeRow): Newyear2027PrizeView {
  return {
    id: row.id,
    name: row.name,
    tier: row.tier,
    imageUrl: row.imageUrl,
    stockTotal: row.stockTotal,
    stockLeft: row.stockLeft,
    weight: row.weight,
    isFallback: row.isFallback === 1,
    sortOrder: row.sortOrder,
  }
}

export function toDrawRecord(row: DrawRow): Newyear2027DrawRecord {
  return {
    id: row.id,
    prizeId: row.prizeId,
    prizeName: row.prizeName,
    tier: row.tier,
    imageUrl: row.imageUrl,
    requestId: row.requestId,
    createdAt: row.createdAt,
    redeemed: row.redeemed === 1,
  }
}

function toWinnerItem(row: WinnerRow): Newyear2027WinnerFeedItem {
  return {
    id: row.id,
    maskedNickname: maskNewyear2027Nickname(row.displayName),
    prizeId: row.prizeId,
    prizeName: row.prizeName,
    tier: row.tier,
    imageUrl: row.imageUrl,
    createdAt: row.createdAt,
  }
}

function configMatchesRows(
  rows: readonly PrizeRow[],
  prizes: readonly Newyear2027PrizeConfig[],
): boolean {
  const byId = new Map(rows.map(row => [row.id, row]))
  const expectedIds = new Set(prizes.map(prize => prize.id))
  for (const row of rows) {
    if (row.active === 1 && !expectedIds.has(row.id)) return false
  }
  for (const prize of prizes) {
    const existing = byId.get(prize.id)
    if (!existing) return false
    const expectedFallback = prize.isFallback ? 1 : 0
    const expectedStockTotal = prize.isFallback ? null : prize.stockTotal
    if (
      existing.active !== 1 ||
      existing.name !== prize.name ||
      existing.tier !== prize.tier ||
      existing.imageUrl !== prize.imageUrl ||
      existing.stockTotal !== expectedStockTotal ||
      existing.weight !== prize.weight ||
      existing.isFallback !== expectedFallback ||
      existing.sortOrder !== prize.sortOrder
    ) {
      return false
    }
  }
  return true
}

export async function syncNewyear2027Prizes(
  database: IdentityDatabase,
  prizes: readonly Newyear2027PrizeConfig[] = NEWYEAR_2027_PRIZES,
): Promise<void> {
  const existing = await database
    .prepare(`SELECT ${PRIZE_COLUMNS} FROM newyear_2027_prize`)
    .bind()
    .all<PrizeRow>()

  if (configMatchesRows(existing.results, prizes)) return

  const configuredIds = new Set(prizes.map(prize => prize.id))
  const statements = prizes.map(prize => {
    const stockTotal = prize.isFallback ? null : prize.stockTotal
    const fallbackFlag = prize.isFallback ? 1 : 0
    return database
      .prepare(
        `INSERT INTO newyear_2027_prize
          (id, name, tier, image_url, stock_total, stock_left, weight, is_fallback, sort_order, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           tier = excluded.tier,
           image_url = excluded.image_url,
           stock_total = excluded.stock_total,
           stock_left = CASE
             WHEN excluded.is_fallback = 1 THEN NULL
             ELSE MAX(
               0,
               excluded.stock_total - (
                 SELECT COUNT(*) FROM newyear_2027_draw WHERE prize_id = newyear_2027_prize.id
               )
             )
           END,
           weight = excluded.weight,
           is_fallback = excluded.is_fallback,
           sort_order = excluded.sort_order,
           active = 1`,
      )
      .bind(
        prize.id,
        prize.name,
        prize.tier,
        prize.imageUrl,
        stockTotal,
        stockTotal,
        prize.weight,
        fallbackFlag,
        prize.sortOrder,
      )
  })

  for (const row of existing.results) {
    if (row.active === 1 && !configuredIds.has(row.id)) {
      statements.push(
        database.prepare('UPDATE newyear_2027_prize SET active = 0 WHERE id = ?').bind(row.id),
      )
    }
  }

  if (statements.length) await database.batch(statements)
}

export async function listActivePrizes(
  database: IdentityDatabase,
): Promise<Newyear2027PrizeView[]> {
  const { results } = await database
    .prepare(
      `SELECT ${PRIZE_COLUMNS} FROM newyear_2027_prize WHERE active = 1 ORDER BY sort_order ASC, id ASC`,
    )
    .bind()
    .all<PrizeRow>()
  return results.map(toPrizeView)
}

export async function listEligiblePrizes(
  database: IdentityDatabase,
): Promise<Newyear2027PrizeView[]> {
  const { results } = await database
    .prepare(
      `SELECT ${PRIZE_COLUMNS} FROM newyear_2027_prize
       WHERE active = 1 AND (is_fallback = 1 OR stock_left > 0)
       ORDER BY sort_order ASC, id ASC`,
    )
    .bind()
    .all<PrizeRow>()
  return results.map(toPrizeView)
}

export async function findPrizeById(
  database: IdentityDatabase,
  prizeId: string,
): Promise<Newyear2027PrizeView | null> {
  const row = await database
    .prepare(`SELECT ${PRIZE_COLUMNS} FROM newyear_2027_prize WHERE id = ?`)
    .bind(prizeId)
    .first<PrizeRow>()
  return row ? toPrizeView(row) : null
}

export async function findDrawByRequestId(
  database: IdentityDatabase,
  requestId: string,
): Promise<DrawRow | null> {
  return database.prepare(`${DRAW_JOIN} WHERE draw.request_id = ?`).bind(requestId).first<DrawRow>()
}

export async function countUserDraws(database: IdentityDatabase, userId: string): Promise<number> {
  const row = await database
    .prepare('SELECT COUNT(*) AS total FROM newyear_2027_draw WHERE user_id = ?')
    .bind(userId)
    .first<{ total: number }>()
  return Number(row?.total ?? 0)
}

export async function listUserDraws(
  database: IdentityDatabase,
  userId: string,
): Promise<Newyear2027DrawRecord[]> {
  const { results } = await database
    .prepare(
      `${DRAW_JOIN} WHERE draw.user_id = ? ORDER BY draw.created_at DESC, draw.draw_number DESC`,
    )
    .bind(userId)
    .all<DrawRow>()
  return results.map(toDrawRecord)
}

export async function listRecentWinners(
  database: IdentityDatabase,
): Promise<Newyear2027WinnerFeedItem[]> {
  const { results } = await database
    .prepare(`${WINNER_JOIN} ORDER BY draw.created_at DESC, draw.id DESC LIMIT ?`)
    .bind(RECENT_WINNERS_LIMIT)
    .all<WinnerRow>()
  return results.map(toWinnerItem)
}

export async function listEndedWinners(
  database: IdentityDatabase,
): Promise<Newyear2027WinnerFeedItem[]> {
  const { results } = await database
    .prepare(
      `${WINNER_JOIN}
       ORDER BY
         CASE draw.tier
           WHEN 'gold' THEN 1 WHEN 'red' THEN 2 WHEN 'pink' THEN 3 WHEN 'purple' THEN 4 ELSE 5
         END ASC,
         draw.created_at ASC, draw.id ASC
       LIMIT ?`,
    )
    .bind(ENDED_WINNERS_LIMIT)
    .all<WinnerRow>()
  return results.map(toWinnerItem)
}
