import {
  deliverQqGroupMessage,
  readQqMessageReceipt,
  sendQqGroupMarkdown,
  type QqBotApiConfig,
  type QqGroupDelivery,
  type QqGroupMessageReceipt,
} from './qq-bot-api.ts'

export interface QqAutomationStatement {
  first<T>(): Promise<T | null>
  run(): Promise<unknown>
}

export interface QqAutomationDatabase {
  prepare(query: string): { bind(...values: unknown[]): QqAutomationStatement }
}

export const QQ_WELCOME_MESSAGE = '欢迎加入宁理电竞社！请前往群公告或机器人菜单打开官网注册成员。'
export const QQ_MORNING_MESSAGE = '早安，宁理电竞社！今天记得签到哦'
export const QQ_STARDUST_REGISTRATION_NOTICE =
  '【星尘注册福利】注册宁理电竞社官网账号即赠 288 星尘，已有账号也已补发 288 星尘。每个账号领取一次，可在官网「我的星尘」查看余额。'

export function qqWelcomeMessage(memberOpenId: string) {
  return `<qqbot-at-user id="${memberOpenId}" /> ${QQ_WELCOME_MESSAGE}`
}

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

export async function sendQqWelcome(
  config: QqBotApiConfig,
  database: QqAutomationDatabase,
  groupOpenId: string,
  eventId: string,
  memberOpenId: string,
) {
  const key = deliveryKey('welcome', groupOpenId, eventId)
  if (!(await claimQqWelcome(database, groupOpenId, eventId))) return false
  let receipt: QqGroupMessageReceipt
  try {
    const response = await sendQqGroupMarkdown(
      config,
      groupOpenId,
      qqWelcomeMessage(memberOpenId),
      eventId,
    )
    receipt = await readQqMessageReceipt(response)
  } catch (error) {
    await releaseQqWelcome(database, groupOpenId, eventId)
    throw error
  }
  await recordDeliveryReceipt(database, key, receipt)
  return true
}

export async function sendQqMorning(
  config: QqGroupDelivery,
  database: QqAutomationDatabase,
  groupOpenId: string,
  now = Date.now(),
  brief: string | null = null,
) {
  const date = shanghaiDate(now)
  const key = deliveryKey('morning', groupOpenId, date)
  if (!(await claimDelivery(database, key, 'morning', groupOpenId))) return false
  let receipt: QqGroupMessageReceipt
  try {
    receipt = await deliverQqGroupMessage(
      config,
      groupOpenId,
      brief ? `${QQ_MORNING_MESSAGE}\n\n${brief}` : QQ_MORNING_MESSAGE,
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

  const receipt = await deliverQqGroupMessage(config, groupOpenId, QQ_STARDUST_REGISTRATION_NOTICE)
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
