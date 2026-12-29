import { WorkerEntrypoint } from 'cloudflare:workers'
import nextWorker from './.open-next/worker.js'
import type { IdentityDatabase } from './lib/identity/internal/contracts'
import { syncOfficialLoadouts } from './lib/loadout-official-sync'
import { sendQqStardustRegistrationNotice, type QqAutomationDatabase } from './lib/qq-automation'
import type { QqDeliveryBinding } from './lib/qq-delivery'
import { sendQqScoreResults } from './lib/qq-score-picks'
import { sendProStardustResults } from './lib/pro-stardust'
import { expireProStardustMatches, syncLegacyProStardust } from './lib/pro-stardust-sync'
import { syncPandaStardust, type PandaStardustUpdate } from './lib/pro-stardust-pandascore'
import { syncPinnacleStardust } from './lib/pro-stardust-pinnacle'
import { validFixtureSignature } from './lib/pro-fixtures'
import { syncProFixtures, type ProFixtureLogoBucket } from './lib/pro-fixture-sync'
import { bulletinAttempt, dispatchBulletin, flashAttempt } from './lib/qq-bulletin'
import { collectCs2News } from './lib/cs2-news-schedule'
import { edgeCached } from './lib/edge-cache'
import { httpsRedirect } from './lib/site-config'

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void
}

interface WorkerEnvironment {
  NEXT_PUBLIC_SITE_URL?: string
  CS2CUP_DB?: QqAutomationDatabase & IdentityDatabase
  CS2CUP_MEDIA?: ProFixtureLogoBucket
  PANDASCORE_TOKEN?: string
  CITO_API_KEY?: string
  CS2_NEWS_INGEST_TOKEN?: string
  MUSE_QQ_ANNOUNCE_TOKEN?: string
  QQ_PERFECT_WORLD_LINKS?: string
  DINO_API_KEY?: string
  PRO_FIXTURES_PUBLIC_KEY?: string
  QQ_BOT_ALLOWED_GROUP_OPEN_ID?: string
  CF_VERSION_METADATA?: { id: string }
  CRAWL_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> }
  QQ_CLUB_SERVICE_CALL?: true
  QQ_DELIVERY?: QqDeliveryBinding
}

const THROTTLED_PATH = /^\/(?:games\/[^/]+\/loadouts|sitemap\.xml|feed\.xml)(?:\/|$)/

async function throttled(request: Request, environment: WorkerEnvironment) {
  if (!environment.CRAWL_LIMIT || request.method !== 'GET') return false
  if (!THROTTLED_PATH.test(new URL(request.url).pathname)) return false
  const key = request.headers.get('cf-connecting-ip') ?? 'unknown'
  return !(await environment.CRAWL_LIMIT.limit({ key })).success
}

function settleSyncedFixtures(
  database: IdentityDatabase,
  environment: WorkerEnvironment,
  now: number,
) {
  return async (updates: PandaStardustUpdate[]) => {
    const { settled, rescheduled } = await syncPandaStardust(database, updates, now)
    if (rescheduled) await refreshPinnacleOdds(database, environment.DINO_API_KEY?.trim())
    if (!settled.length) return
    const delivery = environment.QQ_DELIVERY
    const group = environment.QQ_BOT_ALLOWED_GROUP_OPEN_ID?.trim()
    if (delivery && group)
      await sendProStardustResults(database, delivery, group, Date.now(), settled)
  }
}

async function refreshPinnacleOdds(database: IdentityDatabase, key: string | undefined) {
  if (!key) return
  try {
    const result = await syncPinnacleStardust(database, key)
    if (result) console.log('[pro-stardust] Pinnacle sync', result)
  } catch (error) {
    console.error(
      '[pro-stardust] Pinnacle sync failed',
      (error instanceof Error ? error.message : 'unknown').replaceAll(key, '[redacted]'),
    )
  }
}

const MINUTE_CRON = '* * * * *'
const LOADOUT_SYNC_CRON = '30 19 * * *'
const QQ_SCORE_RESULTS_CRON = '*/5 * * * *'

async function refreshProFixtures(request: Request, environment: WorkerEnvironment, time: string) {
  const now = Date.now()
  const key = environment.PRO_FIXTURES_PUBLIC_KEY
  const signature = request.headers.get('x-fixture-signature') ?? ''
  const stardust = request.headers.get('x-fixture-refresh-kind') === 'stardust'
  const scope = stardust ? 'cs2cup-stardust-refresh' : 'cs2cup-fixture-refresh'
  if (
    !key ||
    !/^\d{13}$/.test(time) ||
    Math.abs(now - Number(time)) > 90_000 ||
    !validFixtureSignature(key, Buffer.from(`${scope}:${time}`), signature)
  )
    return new Response(null, { status: 403 })
  if (stardust) {
    const citoKey = environment.CITO_API_KEY?.trim()
    if (!citoKey || !environment.CS2CUP_DB) return new Response(null, { status: 503 })
    try {
      const result = await syncLegacyProStardust(
        environment.CS2CUP_DB,
        citoKey,
        now,
        (url, options) => fetch(url, options),
      )
      return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
      const reason = (error instanceof Error ? error.message : 'Cito sync failed')
        .replaceAll(citoKey, '[redacted]')
        .slice(0, 180)
      return Response.json(
        { error: reason },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      )
    }
  }
  const token = environment.PANDASCORE_TOKEN?.trim()
  if (!token || !environment.CS2CUP_DB || !environment.CS2CUP_MEDIA) {
    return new Response(null, { status: 503 })
  }
  try {
    const result = await syncProFixtures(
      environment.CS2CUP_DB,
      environment.CS2CUP_MEDIA,
      token,
      (input, init) => fetch(input, init),
      now,
      false,
      settleSyncedFixtures(environment.CS2CUP_DB, environment, now),
    )
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown fixture sync error'
    const safeReason = reason.replaceAll(token, '[redacted]').slice(0, 180)
    console.error('[pro-fixtures] refresh failed', safeReason)
    return Response.json(
      { error: safeReason },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

const worker = {
  async fetch(request: Request, environment: WorkerEnvironment, context: WorkerExecutionContext) {
    const redirect = httpsRedirect(request, environment.NEXT_PUBLIC_SITE_URL)
    if (redirect) return redirect
    if (new URL(request.url).pathname === '/api/qq/webhook') {
      if (request.method !== 'POST')
        return new Response(null, { status: 405, headers: { Allow: 'POST' } })
      return environment.QQ_DELIVERY?.fetch(request) ?? new Response(null, { status: 503 })
    }
    const refreshTime = request.headers.get('x-fixture-refresh-time')
    if (
      refreshTime &&
      request.method === 'POST' &&
      new URL(request.url).pathname === '/api/pro-fixtures/sync'
    ) {
      return refreshProFixtures(request, environment, refreshTime)
    }
    if (await throttled(request, environment)) {
      return new Response('too many requests', { status: 429, headers: { 'Retry-After': '60' } })
    }
    return edgeCached(
      request,
      context,
      renderRequest => nextWorker.fetch(renderRequest, environment, context),
      (caches as unknown as { default: Cache }).default,
      environment.CF_VERSION_METADATA?.id ?? 'local',
    )
  },

  async scheduled(
    controller: { scheduledTime: number; cron: string },
    environment: WorkerEnvironment,
    ctx: WorkerExecutionContext,
  ) {
    const delivery = environment.QQ_DELIVERY
    const groupOpenId = environment.QQ_BOT_ALLOWED_GROUP_OPEN_ID?.trim()
    if (controller.cron === MINUTE_CRON) {
      const scheduled = bulletinAttempt(controller.scheduledTime, groupOpenId ?? '')
      if (scheduled && delivery && groupOpenId && environment.CS2CUP_DB) {
        ctx.waitUntil(
          dispatchBulletin(
            environment.CS2CUP_DB,
            delivery,
            groupOpenId,
            scheduled,
            environment.QQ_PERFECT_WORLD_LINKS === '1',
          ),
        )
      } else if (scheduled) {
        console.error('[qq-bot] bulletin skipped: bot is not configured')
      }
      const token = environment.PANDASCORE_TOKEN?.trim()
      if (token && environment.CS2CUP_DB && environment.CS2CUP_MEDIA) {
        const result = await syncProFixtures(
          environment.CS2CUP_DB,
          environment.CS2CUP_MEDIA,
          token,
          (input, init) => fetch(input, init),
          controller.scheduledTime,
          true,
          settleSyncedFixtures(environment.CS2CUP_DB, environment, controller.scheduledTime),
        )
        if (result) console.log('[pro-fixtures] scheduled sync', result)
      }
      return
    }
    if (controller.cron === LOADOUT_SYNC_CRON) {
      if (!environment.CS2CUP_DB) return
      const result = await syncOfficialLoadouts(
        environment.CS2CUP_DB,
        fetch,
        controller.scheduledTime,
      )
      console.log('[loadouts] official sync', result)
      return
    }
    if (controller.cron === QQ_SCORE_RESULTS_CRON) {
      if (delivery && groupOpenId && environment.CS2CUP_DB) {
        try {
          if (await sendQqStardustRegistrationNotice(delivery, environment.CS2CUP_DB, groupOpenId))
            console.log('[qq-bot] stardust registration notice recorded')
        } catch (error) {
          console.error('[qq-bot] stardust registration notice failed', error)
        }
      }
      const date = new Date(controller.scheduledTime)
      const citoKey = environment.CITO_API_KEY?.trim()
      const database = environment.CS2CUP_DB
      if (database)
        ctx.waitUntil(
          (async () => {
            if (date.getUTCMinutes() % 10 === 5)
              await collectCs2News(database, controller.scheduledTime, citoKey)
            const flash = flashAttempt(controller.scheduledTime, groupOpenId ?? '')
            if (flash && delivery && groupOpenId)
              await dispatchBulletin(
                database,
                delivery,
                groupOpenId,
                flash,
                environment.QQ_PERFECT_WORLD_LINKS === '1',
              )
          })(),
        )
      if (
        citoKey &&
        environment.CS2CUP_DB &&
        date.getUTCMinutes() === 0 &&
        date.getUTCHours() % 2 === 0
      ) {
        try {
          const result = await syncLegacyProStardust(
            environment.CS2CUP_DB,
            citoKey,
            Date.now(),
            (url, options) => fetch(url, options),
          )
          console.log('[pro-stardust] scheduled sync', result)
        } catch (error) {
          console.error(
            '[pro-stardust] scheduled sync failed',
            (error instanceof Error ? error.message : 'unknown').replaceAll(citoKey, '[redacted]'),
          )
        }
      }
      if (environment.CS2CUP_DB) await expireProStardustMatches(environment.CS2CUP_DB)
      if (delivery && groupOpenId && environment.CS2CUP_DB) {
        await Promise.all([
          sendQqScoreResults(
            delivery,
            environment.CS2CUP_DB,
            groupOpenId,
            controller.scheduledTime,
          ),
          sendProStardustResults(environment.CS2CUP_DB, delivery, groupOpenId),
        ])
      }

      if (environment.CS2CUP_DB && date.getUTCMinutes() % 15 === 0)
        await refreshPinnacleOdds(environment.CS2CUP_DB, environment.DINO_API_KEY?.trim())
    }
  },
}

export default worker

export class QqClub extends WorkerEntrypoint<WorkerEnvironment> {
  fetch(request: Request) {
    const internal = new Request('https://nbt.internal/api/qq/club-service', request)
    return nextWorker.fetch(internal, { ...this.env, QQ_CLUB_SERVICE_CALL: true }, this.ctx)
  }
}
