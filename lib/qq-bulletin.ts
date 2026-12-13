import type { IdentityDatabase } from './identity/internal/contracts.ts'
import type { QqGroupDelivery } from './qq-delivery.ts'
import { shanghaiDate } from './qq-automation.ts'
import { listProFixtures } from './pro-fixtures.ts'
import { listCs2News } from './cs2-news.ts'
import { bulletinSlot, composeBulletin, type Story, type Slot } from './cs2-bulletin.ts'
import { resolveSiteOrigin } from './site-config.ts'

export async function readBulletin(
  database: IdentityDatabase,
  group: string,
  slot: Slot,
  now: number,
  origin: string,
  links: boolean,
) {
  const since = now - 86400000
  const [cached, official, snapshot, logs] = await Promise.all([
    database
      .prepare(
        'SELECT payload FROM cs2_bulletin_item WHERE published_at > ? AND published_at <= ? ORDER BY published_at DESC,item_key',
      )
      .bind(since, now)
      .all<{ payload: string }>(),
    listCs2News(database, { now, limit: 40, days: 1 }),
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
      summary: item.summary,
    })
  const history = logs.results.flatMap(row => JSON.parse(row.keys) as string[])
  return composeBulletin({
    stories,
    fixtures: snapshot.fixtures,
    history,
    now,
    slot,
    origin,
    links,
    editor: null,
  })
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
 VALUES (?,'morning',?,?,?,?,'sending')
 ON CONFLICT(delivery_key) DO UPDATE SET bulletin_state='sending',bulletin_attempt=excluded.bulletin_attempt,bulletin_keys=excluded.bulletin_keys
 WHERE bulletin_state='failed' AND bulletin_attempt<excluded.bulletin_attempt
 RETURNING delivery_key`,
    )
    .bind(key, group, time, attempt, JSON.stringify(keys))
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

export async function dispatchBulletin(
  database: IdentityDatabase,
  delivery: QqGroupDelivery,
  group: string,
  scheduled: NonNullable<ReturnType<typeof bulletinAttempt>>,
  siteUrl: string | undefined,
  links: boolean,
) {
  const { time, slot, key, attempt } = scheduled
  if (
    attempt > 1 &&
    !(await database
      .prepare(
        "SELECT 1 FROM qq_bot_delivery_log WHERE delivery_key=? AND bulletin_state='failed' AND bulletin_attempt<?",
      )
      .bind(key, attempt)
      .first())
  )
    return
  const brief = await readBulletin(database, group, slot, time, resolveSiteOrigin(siteUrl), links)
  if (!brief) {
    console.info('[cs2-news] skipped empty', slot)
    return
  }
  if (!(await claimBulletin(database, group, key, time, attempt, brief.keys))) return
  let receipt
  try {
    receipt = await delivery.sendGroupMessage(group, brief.content)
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
      "UPDATE qq_bot_delivery_log SET bulletin_state='sent',qq_message_id=?,qq_accepted_at=? WHERE delivery_key=? AND bulletin_attempt=?",
    )
    .bind(receipt.messageId, receipt.timestamp, key, attempt)
    .run()
  console.info('[cs2-news] accepted', slot, attempt)
}
