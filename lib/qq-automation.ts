import type { QqGroupDelivery, QqGroupMessageReceipt } from './qq-delivery.ts'

export interface QqAutomationStatement {
  first<T>(): Promise<T | null>
  run(): Promise<unknown>
}

export interface QqAutomationDatabase {
  prepare(query: string): { bind(...values: unknown[]): QqAutomationStatement }
}

export const QQ_BULLETIN_CRON = '0 1,4,13 * * *'
export const QQ_MORNING_MESSAGE = '【CS2 早报】\n早上好，宁理电竞社！'
type BulletinSlot = 'morning' | 'noon' | 'evening'

const bulletinGreeting: Record<BulletinSlot, string> = {
  morning: QQ_MORNING_MESSAGE,
  noon: '【CS2 午报】\n中午好，宁理电竞社！',
  evening: '【CS2 晚报】\n晚上好，宁理电竞社！',
}

export function qqBulletinWindow(now: number): { slot: BulletinSlot; since: number } | null {
  const date = new Date(now)
  if (date.getUTCMinutes() !== 0) return null
  const hour = 3_600_000
  switch (date.getUTCHours()) {
    case 1:
      return { slot: 'morning', since: now - 12 * hour }
    case 4:
      return { slot: 'noon', since: now - 3 * hour }
    case 13:
      return { slot: 'evening', since: now - 9 * hour }
    default:
      return null
  }
}
export const QQ_STARDUST_REGISTRATION_NOTICE =
  '【星尘注册福利】注册宁理电竞社官网账号即赠 288 星尘，已有账号也已补发 288 星尘。每个账号领取一次，可在官网「我的星尘」查看余额。'

function deliveryKey(kind: 'welcome' | 'morning', groupOpenId: string, value: string) {
  return `${kind}:${groupOpenId}:${value}`
}

export function shanghaiDate(value: number | Date = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value instanceof Date ? value : new Date(value))
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${fields.year}-${fields.month}-${fields.day}`
}

export function previousDate(date: string) {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
}

async function claimDelivery(
  database: QqAutomationDatabase,
  key: string,
  kind: 'welcome' | 'morning',
  groupOpenId: string,
) {
  const row = await database
    .prepare(
      `INSERT OR IGNORE INTO qq_bot_delivery_log (delivery_key, kind, group_openid)
       VALUES (?, ?, ?)
       RETURNING delivery_key`,
    )
    .bind(key, kind, groupOpenId)
    .first<{ delivery_key: string }>()
  return Boolean(row?.delivery_key)
}

async function releaseDelivery(database: QqAutomationDatabase, key: string) {
  await database.prepare('DELETE FROM qq_bot_delivery_log WHERE delivery_key = ?').bind(key).run()
}

async function recordDeliveryReceipt(
  database: QqAutomationDatabase,
  key: string,
  receipt: QqGroupMessageReceipt,
) {
  await database
    .prepare(
      `UPDATE qq_bot_delivery_log
       SET qq_message_id = ?, qq_accepted_at = ?
       WHERE delivery_key = ?`,
    )
    .bind(receipt.messageId, receipt.timestamp, key)
    .run()
}

export function claimQqWelcome(
  database: QqAutomationDatabase,
  groupOpenId: string,
  eventId: string,
) {
  return claimDelivery(
    database,
    deliveryKey('welcome', groupOpenId, eventId),
    'welcome',
    groupOpenId,
  )
}

export function releaseQqWelcome(
  database: QqAutomationDatabase,
  groupOpenId: string,
  eventId: string,
) {
  return releaseDelivery(database, deliveryKey('welcome', groupOpenId, eventId))
}

export async function sendQqMorning(
  config: QqGroupDelivery,
  database: QqAutomationDatabase,
  groupOpenId: string,
  now = Date.now(),
  brief: string | null = null,
  slot: BulletinSlot = 'morning',
) {
  const date = shanghaiDate(now)
  const key = deliveryKey('morning', groupOpenId, slot === 'morning' ? date : `${date}:${slot}`)
  const greeting = bulletinGreeting[slot]
  if (!(await claimDelivery(database, key, 'morning', groupOpenId))) return false
  let receipt: QqGroupMessageReceipt
  try {
    receipt = await config.sendGroupMessage(
      groupOpenId,
      brief ? `${greeting}\n\n${brief}` : greeting,
    )
  } catch (error) {
    await releaseDelivery(database, key)
    throw error
  }
  await recordDeliveryReceipt(database, key, receipt)
  return true
}

export async function sendQqStardustRegistrationNotice(
  config: QqGroupDelivery,
  database: QqAutomationDatabase,
  groupOpenId: string,
  now = Date.now(),
) {
  const claimed = await database
    .prepare(
      `UPDATE qq_stardust_registration_notice SET next_attempt_at = ?
       WHERE id = 1 AND sent_at IS NULL AND next_attempt_at <= ? RETURNING id`,
    )
    .bind(now + 15 * 60_000, now)
    .first()
  if (!claimed) return false

  const receipt = await config.sendGroupMessage(groupOpenId, QQ_STARDUST_REGISTRATION_NOTICE)
  await database
    .prepare(
      `UPDATE qq_stardust_registration_notice
       SET sent_at = ?, qq_message_id = ?, qq_accepted_at = ?
       WHERE id = 1`,
    )
    .bind(Date.now(), receipt.messageId, receipt.timestamp)
    .run()
  console.info('[qq-bot] stardust registration notice api accepted', {
    groupOpenId,
    messageId: receipt.messageId,
    timestamp: receipt.timestamp,
  })
  return true
}
