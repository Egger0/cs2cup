import {
  bulletinImage,
  type BulletinMediaBucket,
  type InlineBulletinImage,
} from './cs2-news-images.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import type { QqGroupDelivery } from './qq-delivery.ts'
import { shanghaiDate } from './qq-automation.ts'
import { listProFixtures } from './pro-fixtures.ts'
import { listCs2News } from './cs2-news.ts'
import { bulletinSlot, composeBulletin, type Story, type Slot } from './cs2-bulletin.ts'

export async function readBulletin(
  database: IdentityDatabase,
  group: string,
  slot: Slot,
  now: number,
  links: boolean,
  editionTime = now,
) {
  const input = await loadBulletin(database, group, slot, now)
  return composeBulletin({ ...input, editionTime, links, editor: null })
}

export async function loadBulletin(
  database: IdentityDatabase,
  group: string,
  slot: Slot,
  now: number,
) {
  const since = now - 2 * 86400000
  const [cached, official, snapshot, logs] = await Promise.all([
    database
      .prepare(
        'SELECT payload FROM cs2_bulletin_item WHERE published_at > ? AND published_at <= ? ORDER BY published_at DESC,item_key',
      )
      .bind(since, now)
      .all<{ payload: string }>(),
    listCs2News(database, { now, limit: 40, days: 2 }),
    listProFixtures(database, now),
    database
      .prepare(
        "SELECT bulletin_keys AS keys, CASE WHEN delivery_key LIKE 'flash:%' THEN bulletin_at END AS flashAt FROM qq_bot_delivery_log WHERE group_openid=? AND bulletin_at > ? AND bulletin_state IN ('sent','sending') AND bulletin_keys IS NOT NULL",
      )
      .bind(group, now - 7 * 86400000)
      .all<{ keys: string; flashAt: number | null }>(),
  ])
  const stories: Story[] = cached.results.map(row => JSON.parse(row.payload))
  for (const item of official)
    stories.push({
      source: 'valve',
      key: 'valve:' + item.id,
      time: item.publishedAt,
      title: item.title,
      imageUrl: item.imageUrl ?? undefined,
      summary: item.summary,
    })
  const history = logs.results.flatMap(row => JSON.parse(row.keys) as string[])
  return {
    stories,
    fixtures: snapshot.fixtures,
    history,
    flashes: logs.results.flatMap(row =>
      row.flashAt && row.flashAt > now - 86400000 ? [row.flashAt] : [],
    ),
    now,
    slot,
    syncedAt: snapshot.syncedAt,
  }
}

export async function claimBulletin(
  database: IdentityDatabase,
  group: string,
  key: string,
  time: number,
  attempt: number,
  keys: string[],
) {
  const row = await database
    .prepare(
      `INSERT INTO qq_bot_delivery_log
 (delivery_key,kind,group_openid,bulletin_at,bulletin_attempt,bulletin_keys,bulletin_state)
 SELECT ?,'morning',?,?,?,?,'sending'
 WHERE NOT EXISTS (
   SELECT 1 FROM qq_bot_delivery_log l, json_each(l.bulletin_keys) k
   WHERE l.group_openid=? AND l.bulletin_at>? AND l.bulletin_state IN ('sent','sending')
     AND k.value IN (SELECT value FROM json_each(?))
 )
 AND (?=0 OR (
   SELECT count(*)<3 AND coalesce(max(bulletin_at),0)<=?
   FROM qq_bot_delivery_log WHERE group_openid=? AND delivery_key LIKE 'flash:%'
    AND bulletin_state IN ('sent','sending') AND bulletin_at>?
 ))
 ON CONFLICT(delivery_key) DO UPDATE SET bulletin_state='sending',bulletin_attempt=excluded.bulletin_attempt,bulletin_keys=excluded.bulletin_keys
 WHERE bulletin_state IN ('failed','empty','error') AND bulletin_attempt<excluded.bulletin_attempt
 RETURNING delivery_key`,
    )
    .bind(
      key,
      group,
      time,
      attempt,
      JSON.stringify(keys),
      group,
      time - 7 * 86400000,
      JSON.stringify(keys),
      Number(key.startsWith('flash:')),
      time - 3600000,
      group,
      time - 86400000,
    )
    .first()
  return Boolean(row)
}

export function bulletinAttempt(now: number, group: string) {
  const minute = Math.floor(now / 60000) * 60000
  for (const delay of [0, 5, 10]) {
    const time = minute - delay * 60000
    const slot = bulletinSlot(time)
    if (!slot) continue
    const key =
      'morning:' + group + ':' + shanghaiDate(time) + (slot === 'morning' ? '' : ':' + slot)
    return { time, slot, key, attempt: 1 + delay / 5 }
  }
  return null
}

export function flashAttempt(time: number, group: string) {
  const minute = Math.floor(time / 60000)
  return {
    slot: 'flash' as const,
    time,
    key: 'flash:' + group + ':' + minute,
    attempt: 1,
  }
}

type Scheduled = NonNullable<ReturnType<typeof bulletinAttempt | typeof flashAttempt>>

async function recordSkip(
  database: IdentityDatabase,
  group: string,
  scheduled: Scheduled,
  state: 'error' | 'empty',
) {
  const { key, time, attempt } = scheduled
  await database
    .prepare(
      `INSERT INTO qq_bot_delivery_log(delivery_key,kind,group_openid,bulletin_at,bulletin_attempt,bulletin_state)
   VALUES (?,'morning',?,?,?,?)
   ON CONFLICT(delivery_key) DO UPDATE SET bulletin_attempt=excluded.bulletin_attempt,bulletin_state=excluded.bulletin_state
   WHERE bulletin_state IN ('empty','error') AND bulletin_attempt<excluded.bulletin_attempt`,
    )
    .bind(key, group, time, attempt, state)
    .run()
}

export async function claimEdition(
  database: IdentityDatabase,
  group: string,
  scheduled: NonNullable<ReturnType<typeof bulletinAttempt>>,
  links: boolean,
) {
  const { time, slot, key, attempt } = scheduled
  if (
    attempt > 1 &&
    (await database
      .prepare(
        "SELECT 1 FROM qq_bot_delivery_log WHERE delivery_key=? AND (bulletin_state IN ('sent','sending') OR bulletin_attempt>=?)",
      )
      .bind(key, attempt)
      .first())
  )
    return
  for (let pass = 0; pass < 2; pass++) {
    let brief
    try {
      brief = await readBulletin(database, group, slot, time + (attempt - 1) * 300000, links, time)
    } catch (error) {
      await recordSkip(database, group, scheduled, 'error')
      throw error
    }
    if (!brief) {
      await recordSkip(database, group, scheduled, 'empty')
      return
    }
    if (await claimBulletin(database, group, key, time, attempt, brief.keys)) return brief
  }
  return undefined
}

export async function dispatchBulletin(
  database: IdentityDatabase,
  delivery: QqGroupDelivery,
  group: string,
  scheduled: NonNullable<ReturnType<typeof bulletinAttempt>>,
  links: boolean,
  media?: BulletinMediaBucket,
) {
  const brief = await claimEdition(database, group, scheduled, links)
  if (brief) await deliverClaimedBulletin(database, delivery, group, scheduled, brief, { media })
}

export async function deliverClaimedBulletin(
  database: IdentityDatabase,
  delivery: QqGroupDelivery,
  group: string,
  scheduled: Scheduled,
  brief: { content: string; sources: readonly Story[] },
  extras?: {
    media?: BulletinMediaBucket
    inlineImages?: ReadonlyMap<string, InlineBulletinImage>
  },
) {
  const { key, slot, attempt } = scheduled
  let receipt
  let mode = 'text'
  try {
    const image = await bulletinImage(brief.sources, extras)
    if (image) {
      try {
        receipt =
          image.kind === 'bytes'
            ? await delivery.sendGroupMessageWithImageBytes(group, brief.content, image.bytes)
            : await delivery.sendGroupMessageWithImage(group, brief.content, image.url)
        mode = 'image'
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !/Image fetch failed|Image response was empty|Image exceeds|Image URL did not return|QQ media (?:prepare|complete) did not return/.test(
            error.message,
          )
        )
          throw error
        console.warn(
          '[cs2-news] bulletin image delivery failed; falling back to text',
          JSON.stringify({
            slot,
            storyKey: image.storyKey,
            source: image.kind === 'bytes' ? image.source : 'url',
            reason: error.message.slice(0, 160),
          }),
        )
        receipt = await delivery.sendGroupMessage(group, brief.content)
      }
    } else receipt = await delivery.sendGroupMessage(group, brief.content)
  } catch (error) {
    if (slot !== 'flash')
      await database
        .prepare(
          "UPDATE qq_bot_delivery_log SET bulletin_state='failed' WHERE delivery_key=? AND bulletin_attempt=?",
        )
        .bind(key, attempt)
        .run()
    console.error(
      '[cs2-news] delivery failed',
      slot,
      attempt,
      error instanceof Error ? error.message : 'unknown',
    )
    return
  }
  await database
    .prepare(
      "UPDATE qq_bot_delivery_log SET bulletin_state='sent',qq_message_id=?,qq_accepted_at=?,bulletin_mode=? WHERE delivery_key=? AND bulletin_attempt=?",
    )
    .bind(receipt.messageId, receipt.timestamp, mode, key, attempt)
    .run()
  console.info('[cs2-news] accepted', slot, attempt)
  return mode
}
