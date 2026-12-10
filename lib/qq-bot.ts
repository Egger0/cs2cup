import 'server-only'

import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { qqBotApiRequest, type QqBotApiConfig } from './qq-bot-api.ts'
import { qqProStardustCommand, type QqProStardustCommand } from './qq-pro-stardust.ts'

export interface QqBotConfig extends QqBotApiConfig {
  allowedGroupOpenId: string | null
}

export interface QqGroupMessage {
  eventId: string
  messageId: string
  groupOpenId: string
  memberOpenId: string
  content: string
  avatar?: string
}

export interface QqGroupMemberAdd {
  eventId: string
  groupOpenId: string
  memberOpenId: string
}

export interface QqWebhookExecutionContext {
  waitUntil(promise: Promise<unknown>): void
}

export type QqCommand =
  | { kind: 'check_in' }
  | { kind: 'lucky_check_in' }
  | { kind: 'leaderboard' }
  | { kind: 'current_tournament' }
  | { kind: 'today_pro_matches' }
  | { kind: 'help' }
  | { kind: 'kook_voice' }
  | { kind: 'stardust' }
  | QqProStardustCommand
  | { kind: 'loadouts'; query: string }
  | { kind: 'bind'; username: string }
  | { kind: 'unbind' }

interface UnknownRecord {
  [key: string]: unknown
}

interface QqBotEnvironment {
  QQ_BOT_APP_ID?: string
  QQ_BOT_APP_SECRET?: string
  QQ_BOT_ALLOWED_GROUP_OPEN_ID?: string
}

const FIVE_MINUTES_MS = 5 * 60 * 1000
function stringValue(value: unknown) {
  return typeof value === 'string' ? value : null
}

function timestampValue(value: unknown) {
  if (typeof value === 'string') return value
  return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : null
}

function recordValue(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null
}

function eventData(payload: UnknownRecord) {
  return recordValue(payload.d) ?? recordValue(payload.data) ?? recordValue(payload.msg) ?? payload
}

function eventType(payload: UnknownRecord) {
  return (
    stringValue(payload.t) ??
    stringValue(payload.type) ??
    stringValue(payload.eventType) ??
    stringValue(payload.event_type)
  )
}

function privateKey(secret: string) {
  const source = Buffer.from(secret, 'utf8')
  if (!source.length) throw new Error('QQ bot secret is empty')
  const seed = Buffer.alloc(32)
  for (let index = 0; index < seed.length; index += 1) {
    seed[index] = source[index % source.length] ?? 0
  }
  const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed])
  return createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' })
}

function parsedTimestamp(value: string | null, now: number) {
  if (!value || !/^\d{10,13}$/.test(value)) return false
  const source = Number(value)
  const milliseconds = value.length === 10 ? source * 1000 : source
  return Number.isSafeInteger(milliseconds) && Math.abs(now - milliseconds) <= FIVE_MINUTES_MS
}

export function qqBotConfig(
  environment: QqBotEnvironment = process.env as QqBotEnvironment,
): QqBotConfig | null {
  const appId = environment.QQ_BOT_APP_ID?.trim()
  const appSecret = environment.QQ_BOT_APP_SECRET?.trim()
  const allowedGroupOpenId = environment.QQ_BOT_ALLOWED_GROUP_OPEN_ID?.trim() || null
  return appId && appSecret ? { appId, appSecret, allowedGroupOpenId } : null
}

export function verifyQqWebhookSignature(
  headers: Headers,
  body: string,
  secret: string,
  now = Date.now(),
) {
  const timestamp = headers.get('x-signature-timestamp')
  const signature = headers.get('x-signature-ed25519')
  if (!parsedTimestamp(timestamp, now) || !signature || !/^[a-f0-9]{128}$/i.test(signature)) {
    return false
  }
  try {
    return verify(
      null,
      Buffer.from(`${timestamp}${body}`, 'utf8'),
      createPublicKey(privateKey(secret)),
      Buffer.from(signature, 'hex'),
    )
  } catch {
    return false
  }
}

export function qqWebhookVerification(payload: unknown, secret: string) {
  const source = recordValue(payload)
  const data = source ? eventData(source) : null
  const plainToken = data ? stringValue(data.plain_token) : null
  const eventTimestamp = data ? timestampValue(data.event_ts) : null
  if (!plainToken || !eventTimestamp) return null
  try {
    return {
      plain_token: plainToken,
      signature: sign(
        null,
        Buffer.from(`${eventTimestamp}${plainToken}`, 'utf8'),
        privateKey(secret),
      ).toString('hex'),
    }
  } catch {
    return null
  }
}

export function qqGroupMessage(payload: unknown): QqGroupMessage | null {
  const source = recordValue(payload)
  if (!source) return null
  const type = eventType(source)
  if (type !== 'GROUP_AT_MESSAGE_CREATE' && type !== 'GROUP_MESSAGE_CREATE') return null
  const data = eventData(source)
  const author = data ? recordValue(data.author) : null
  if (author?.bot === true) return null
  const content = data ? stringValue(data.content) : null
  if (content === null) return null
  if (type === 'GROUP_MESSAGE_CREATE') {
    const mentions = Array.isArray(data?.mentions) ? data.mentions.map(recordValue) : []
    const addressed = mentions.some(mention => mention?.is_you === true)
    if (
      !addressed &&
      (mentions.length || !content.trimStart().startsWith('/') || !qqCommand(content))
    )
      return null
  }
  const messageId = data ? stringValue(data.id) : null
  const eventId =
    stringValue(source.id) ??
    stringValue(source.event_id) ??
    stringValue(source.eventId) ??
    messageId
  const groupOpenId = data ? stringValue(data.group_openid) : null
  const memberOpenId = author ? stringValue(author.member_openid) : null
  if (!eventId || !messageId || !groupOpenId || !memberOpenId) return null
  const avatar = stringValue(author?.avatar)
  return { eventId, messageId, groupOpenId, memberOpenId, content, ...(avatar ? { avatar } : {}) }
}

export function qqGroupMemberAdd(payload: unknown): QqGroupMemberAdd | null {
  const source = recordValue(payload)
  if (!source) return null
  const type = eventType(source)
  if (type !== 'GROUP_MEMBER_ADD') return null
  const data = eventData(source)
  const groupOpenId = data ? stringValue(data.group_openid) : null
  const memberOpenId = data
    ? (stringValue(data.member_openid) ?? stringValue(data.user_openid))
    : null
  const timestamp = data ? timestampValue(data.timestamp) : null
  const eventId =
    stringValue(source.id) ??
    stringValue(source.event_id) ??
    stringValue(source.eventId) ??
    (groupOpenId && memberOpenId && timestamp
      ? `GROUP_MEMBER_ADD:${groupOpenId}:${memberOpenId}:${timestamp}`
      : null)
  if (!eventId || !groupOpenId || !memberOpenId) return null
  return { eventId, groupOpenId, memberOpenId }
}

export function qqCommand(content: string): QqCommand | null {
  const normalized = content
    .replace(/<@!?[^>]+>/g, '')
    .trim()
    .replace(/\s+/g, ' ')
  const command = normalized.startsWith('/') ? normalized.slice(1) : normalized
  if (command === '签到') return { kind: 'check_in' }
  if (command === '随机签到') return { kind: 'lucky_check_in' }
  if (command === '签到排行') return { kind: 'leaderboard' }
  if (command === '最近赛事') return { kind: 'current_tournament' }
  if (command === '今日赛事') return { kind: 'today_pro_matches' }
  if (command === '帮助') return { kind: 'help' }
  if (command.toLowerCase() === 'kook') return { kind: 'kook_voice' }
  if (command === '星尘') return { kind: 'stardust' }
  const proStardust = qqProStardustCommand(command)
  if (proStardust) return proStardust
  const loadouts = /^改枪码(?:\s+(.{1,20}))?$/.exec(command)
  if (loadouts) return { kind: 'loadouts', query: loadouts[1]?.trim() ?? '' }
  const binding = /^\/绑定(?: (\S+))?$/.exec(normalized)
  if (binding) return { kind: 'bind', username: binding[1] ?? '' }
  return normalized === '/解绑' ? { kind: 'unbind' } : null
}

export function qqGroupButton(payload: unknown) {
  const source = recordValue(payload)
  if (!source || eventType(source) !== 'INTERACTION_CREATE') return null
  const event = eventData(source)
  const data = recordValue(event.data)
  if ((event.type ?? data?.type) !== 11 || (event.scene !== 'group' && event.chat_type !== 1))
    return null
  const interactionId = stringValue(event.id)?.replace(/^INTERACTION_CREATE:/, '')
  const groupOpenId = stringValue(event.group_openid)
  const buttonData = stringValue(recordValue(data?.resolved)?.button_data)
  if (!interactionId || !groupOpenId || !buttonData) return null
  const eventId =
    (source !== event ? stringValue(source.id) : null) || `INTERACTION_CREATE:${interactionId}`
  return { eventId, interactionId, groupOpenId, buttonData }
}

export function deferQqWebhookEvent(
  context: QqWebhookExecutionContext,
  task: Promise<void>,
  report: (message: string, error: unknown) => void = console.error,
) {
  context.waitUntil(task.catch(error => report('[qq-bot] event handling unavailable', error)))
}

async function postGroupReply(config: QqBotConfig, message: QqGroupMessage, content: string) {
  await qqBotApiRequest(
    config,
    `/groups/${encodeURIComponent(message.groupOpenId)}/messages`,
    'POST',
    { content, msg_type: 0, msg_id: message.messageId, msg_seq: 1 },
  )
}

export function replyToQqGroup(config: QqBotConfig, message: QqGroupMessage, content: string) {
  return postGroupReply(config, message, content)
}

export { sendQqGroupMessage } from './qq-bot-api.ts'
