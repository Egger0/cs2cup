import { bulletinImage } from './cs2-news-images.ts'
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
  const since = now - (slot === 'flash' ? 45 * 60000 : 2 * 86400000)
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
        "SELECT bulletin_keys AS keys FROM qq_bot_delivery_log WHERE group_openid=? AND bulletin_at > ? AND bulletin_state IN ('sent','sending') AND bulletin_keys IS NOT NULL",
      )
      .bind(group, now - 7 * 86400000)
      .all<{ keys: string }>(),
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
  const local = (minute + 480) % 1440
  if (minute % 5 !== 0 || [540, 840, 1439, -1].some(t => Math.abs(local - t) <= 15)) return null
  return {
    slot: 'flash' as const,
    time: minute * 60000,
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

export async function dispatchBulletin(
  database: IdentityDatabase,
  delivery: QqGroupDelivery,
  group: string,
  scheduled: Scheduled,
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
  let brief
  try {
    brief = await readBulletin(database, group, slot, time + (attempt - 1) * 300000, links, time)
  } catch (error) {
    if (slot !== 'flash') await recordSkip(database, group, scheduled, 'error')
    throw error
  }
  if (!brief) {
    if (slot !== 'flash') await recordSkip(database, group, scheduled, 'empty')
    return
  }
  if (!(await claimBulletin(database, group, key, time, attempt, brief.keys))) return
  let receipt
  let mode = 'text'
  try {
    const image = await bulletinImage(brief.sources)
    if (image) {
      try {
        receipt = await delivery.sendGroupMessageWithImage(group, brief.content, image)
        mode = 'image'
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !/Image fetch failed|Image response was empty|Image exceeds|Image URL did not return|QQ media (?:prepare|complete) did not return/.test(
            error.message,
          )
        )
          throw error
        receipt = await delivery.sendGroupMessage(group, brief.content)
      }
    } else receipt = await delivery.sendGroupMessage(group, brief.content)
  } catch (error) {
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
}
