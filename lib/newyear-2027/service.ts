import 'server-only'

import type { IdentityDatabase } from '../identity/kernel.ts'
import { createOpaqueToken } from '../opaque-token.ts'
import { NEWYEAR_2027_PRIZES, type Newyear2027PrizeConfig } from './config.ts'
import {
  countUserDraws,
  findDrawByRequestId,
  findPrizeById,
  listActivePrizes,
  listEndedWinners,
  listRecentWinners,
  listUserDraws,
  syncNewyear2027Prizes,
  toDrawRecord,
  type DrawRow,
} from './queries.ts'
import {
  NEWYEAR_2027_FALLBACK_ID,
  NEWYEAR_2027_LOGIN_URL,
  type Newyear2027DrawSuccessResponse,
  type Newyear2027ErrorResponse,
  type Newyear2027StateResponse,
} from './types.ts'
import {
  newyear2027StatusAt,
  parseNewyear2027RequestId,
  pickWeightedItem,
  secureRandomInt,
  type Newyear2027ResolvedConfig,
} from './window.ts'

const MAX_DRAW_ATTEMPTS = 12

export interface Newyear2027Viewer {
  readonly accountId: string
  readonly displayName: string
}

export type Newyear2027DrawOutcome = Newyear2027DrawSuccessResponse | Newyear2027ErrorResponse

export async function getNewyear2027State(
  database: IdentityDatabase,
  viewer: Newyear2027Viewer | null,
  now: number,
  config: Newyear2027ResolvedConfig,
  prizes: readonly Newyear2027PrizeConfig[] = NEWYEAR_2027_PRIZES,
): Promise<Newyear2027StateResponse> {
  await syncNewyear2027Prizes(database, prizes)
  const status = newyear2027StatusAt(config.window, now)

  const [pool, recentWinners, myDraws, winnerList] = await Promise.all([
    listActivePrizes(database),
    listRecentWinners(database),
    viewer ? listUserDraws(database, viewer.accountId) : Promise.resolve([]),
    status === 'ended' ? listEndedWinners(database) : Promise.resolve([]),
  ])

  const usedDraws = myDraws.length
  const remainingDraws = viewer ? Math.max(0, config.maxDrawsPerUser - usedDraws) : 0

  return {
    ok: true,
    status,
    serverTime: now,
    window: config.window,
    rules: {
      maxDrawsPerUser: config.maxDrawsPerUser,
      loginUrl: NEWYEAR_2027_LOGIN_URL,
    },
    viewer: {
      signedIn: Boolean(viewer),
      displayName: viewer?.displayName ?? null,
      usedDraws,
      remainingDraws,
      maxDraws: config.maxDrawsPerUser,
    },
    prizes: pool,
    myDraws,
    recentWinners,
    winnerList,
  }
}

async function resolveExistingOutcome(
  database: IdentityDatabase,
  existing: DrawRow,
  userId: string,
  maxDrawsPerUser: number,
  idempotent: boolean,
): Promise<Newyear2027DrawOutcome> {
  if (existing.userId !== userId) {
    return {
      ok: false,
      code: 'REQUEST_ID_CONFLICT',
      error: '该抽奖请求标识已被其他账号使用，请刷新重试。',
    }
  }
  const [prize, usedDraws] = await Promise.all([
    findPrizeById(database, existing.prizeId),
    countUserDraws(database, userId),
  ])
  if (!prize) {
    return {
      ok: false,
      code: 'SERVICE_UNAVAILABLE',
      error: '奖品信息暂时不可用，请稍后重试。',
    }
  }
  return {
    ok: true,
    idempotent,
    prize,
    tier: existing.tier,
    remainingDraws: Math.max(0, maxDrawsPerUser - usedDraws),
    record: toDrawRecord(existing),
  }
}

function isRetryableDrawError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return /(?:unique|constraint|newyear_2027_prize_unavailable|busy|locked)/i.test(error.message)
}

export async function executeNewyear2027Draw(
  database: IdentityDatabase,
  input: {
    userId: string
    requestId: unknown
    now: number
    config: Newyear2027ResolvedConfig
    prizes?: readonly Newyear2027PrizeConfig[]
    randomInt?: (exclusiveUpperBound: number) => number
  },
): Promise<Newyear2027DrawOutcome> {
  const requestId = parseNewyear2027RequestId(input.requestId)
  if (!requestId) {
    return {
      ok: false,
      code: 'INVALID_REQUEST',
      error: '请求标识格式无效，请刷新页面后重试。',
    }
  }

  const prizes = input.prizes ?? NEWYEAR_2027_PRIZES
  await syncNewyear2027Prizes(database, prizes)

  const preExisting = await findDrawByRequestId(database, requestId)
  if (preExisting) {
    return resolveExistingOutcome(
      database,
      preExisting,
      input.userId,
      input.config.maxDrawsPerUser,
      true,
    )
  }

  const status = newyear2027StatusAt(input.config.window, input.now)
  if (status === 'upcoming') {
    return {
      ok: false,
      code: 'ACTIVITY_NOT_STARTED',
      status,
      error: '活动尚未开始，请等待 2027-01-01 00:00 开启。',
    }
  }
  if (status === 'ended') {
    return {
      ok: false,
      code: 'ACTIVITY_ENDED',
      status,
      error: '本次跨年开箱活动已结束。',
    }
  }

  const picked = pickWeightedItem(prizes, input.randomInt ?? secureRandomInt)
  if (!picked) {
    return { ok: false, code: 'SERVICE_UNAVAILABLE', error: '奖池暂无可抽取奖品，请稍后重试。' }
  }

  for (let attempt = 0; attempt < MAX_DRAW_ATTEMPTS; attempt += 1) {
    const existing = await findDrawByRequestId(database, requestId)
    if (existing) {
      return resolveExistingOutcome(
        database,
        existing,
        input.userId,
        input.config.maxDrawsPerUser,
        true,
      )
    }

    const usedDraws = await countUserDraws(database, input.userId)
    if (usedDraws >= input.config.maxDrawsPerUser) {
      return {
        ok: false,
        code: 'DRAW_LIMIT_REACHED',
        remainingDraws: 0,
        error: '你的抽奖次数已用完。',
      }
    }

    const drawId = createOpaqueToken()
    try {
      await database
        .prepare(
          `INSERT INTO newyear_2027_draw
            (id, user_id, prize_id, tier, draw_number, created_at, request_id, redeemed)
           SELECT ?, ?, prize.id, prize.tier,
                  (SELECT COUNT(*) + 1 FROM newyear_2027_draw WHERE user_id = ?),
                  ?, ?, 0
           FROM newyear_2027_prize AS prize
           WHERE prize.id = COALESCE((
             SELECT candidate.id FROM newyear_2027_prize AS candidate
             WHERE candidate.id = ? AND candidate.active = 1
               AND (candidate.is_fallback = 1 OR (candidate.stock_left > 0 AND NOT EXISTS (
                 SELECT 1 FROM newyear_2027_draw WHERE user_id = ? AND tier <> 'blue'
               )))
           ), ?)
             AND prize.active = 1
             AND (prize.is_fallback = 1 OR prize.stock_left > 0)
             AND (SELECT COUNT(*) FROM newyear_2027_draw WHERE user_id = ?) < ?
             AND NOT EXISTS (SELECT 1 FROM newyear_2027_draw WHERE request_id = ?)`,
        )
        .bind(
          drawId,
          input.userId,
          input.userId,
          input.now,
          requestId,
          picked.id,
          input.userId,
          NEWYEAR_2027_FALLBACK_ID,
          input.userId,
          input.config.maxDrawsPerUser,
          requestId,
        )
        .run()
    } catch (error) {
      if (!isRetryableDrawError(error)) throw error
    }

    const stored = await findDrawByRequestId(database, requestId)
    if (stored) {
      return resolveExistingOutcome(
        database,
        stored,
        input.userId,
        input.config.maxDrawsPerUser,
        stored.id !== drawId,
      )
    }
  }

  return {
    ok: false,
    code: 'SERVICE_UNAVAILABLE',
    error: '当前开箱人数较多，请稍后再试。',
  }
}
