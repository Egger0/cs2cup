export interface QqBotApiConfig {
  appId: string
  appSecret: string
}

export interface QqGroupMessageReceipt {
  messageId: string | null
  timestamp: string | null
}

export interface QqDeliveryBinding {
  fetch(request: Request): Promise<Response>
  sendGroupMessage(group: string, content: string): Promise<QqGroupMessageReceipt | void>
  syncCommandPanel(): Promise<{ ok: true } | { ok: false; error: string }>
}

interface QqAccessToken {
  value: string
  expiresAt: number
}

const TOKEN_ENDPOINT = 'https://bots.qq.com/app/getAppAccessToken'
const API_ORIGIN = 'https://api.sgroup.qq.com'
const PANEL_API_BASE = 'https://api.bot.qq.com/v2'
let cachedAccessToken: QqAccessToken | null = null

export class QqBotApiError extends Error {
  readonly status: number
  readonly code: number | null

  constructor(status: number, code: number | null) {
    super(`QQ bot API request failed with ${status}${code === null ? '' : ` (${code})`}`)
    this.status = status
    this.code = code
  }
}

function qqApiCode(value: { err_code?: unknown; code?: unknown } | null) {
  const code = value?.err_code ?? value?.code
  return typeof code === 'number' && Number.isSafeInteger(code) ? code : null
}

async function accessToken(config: QqBotApiConfig, forceRefresh = false) {
  const now = Date.now()
  if (!forceRefresh && cachedAccessToken && cachedAccessToken.expiresAt > now + 60_000) {
    return cachedAccessToken.value
  }
  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ appId: config.appId, clientSecret: config.appSecret }),
  })
  const payload = (await response.json().catch(() => null)) as {
    access_token?: unknown
    expires_in?: unknown
    err_code?: unknown
    code?: unknown
  } | null
  if (!response.ok || !payload || typeof payload.access_token !== 'string') {
    throw new QqBotApiError(response.status, qqApiCode(payload))
  }
  const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 300
  cachedAccessToken = {
    value: payload.access_token,
    expiresAt: now + Math.max(60, expiresIn) * 1000,
  }
  return cachedAccessToken.value
}

export async function qqBotApiRequest(
  config: QqBotApiConfig,
  path: string,
  method: 'GET' | 'POST' | 'PUT',
  body?: unknown,
  retry = true,
) {
  const token = await accessToken(config, !retry)
  const base = path.startsWith('/panels')
    ? PANEL_API_BASE
    : path.startsWith('/interactions/')
      ? API_ORIGIN
      : `${API_ORIGIN}/v2`
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      authorization: `QQBot ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (response.status === 401 && retry) return qqBotApiRequest(config, path, method, body, false)
  if (!response.ok) {
    throw new QqBotApiError(response.status, qqApiCode(await response.json().catch(() => null)))
  }
  return response
}

export function sendQqGroupMessage(
  config: QqBotApiConfig,
  groupOpenId: string,
  content: string,
  eventId?: string,
) {
  return qqBotApiRequest(config, `/groups/${encodeURIComponent(groupOpenId)}/messages`, 'POST', {
    content,
    msg_type: 0,
    ...(eventId ? { event_id: eventId } : {}),
  })
}

export type QqGroupDelivery = QqBotApiConfig | Pick<QqDeliveryBinding, 'sendGroupMessage'>

function normalizeQqReceiptString(value: unknown) {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

export function normalizeQqMessageReceipt(
  receipt: QqGroupMessageReceipt | void | null | undefined,
): QqGroupMessageReceipt {
  if (!receipt || typeof receipt !== 'object') return { messageId: null, timestamp: null }
  return {
    messageId: normalizeQqReceiptString(receipt.messageId),
    timestamp: normalizeQqReceiptString(receipt.timestamp),
  }
}

export async function readQqMessageReceipt(response: Response): Promise<QqGroupMessageReceipt> {
  const payload = (await response.json().catch(() => null)) as {
    id?: unknown
    timestamp?: unknown
  } | null
  return {
    messageId: typeof payload?.id === 'string' && payload.id.trim() ? payload.id.trim() : null,
    timestamp: normalizeQqReceiptString(payload?.timestamp),
  }
}

export async function deliverQqGroupMessage(
  delivery: QqGroupDelivery,
  group: string,
  content: string,
): Promise<QqGroupMessageReceipt> {
  if ('sendGroupMessage' in delivery) {
    return normalizeQqMessageReceipt(await delivery.sendGroupMessage(group, content))
  }
  return readQqMessageReceipt(await sendQqGroupMessage(delivery, group, content))
}

function directSendDenied(error: unknown): error is QqBotApiError {
  return error instanceof QqBotApiError && (error.code === 40034105 || error.code === 40034100)
}

export async function sendQqGroupPng(
  config: QqBotApiConfig,
  message: { groupOpenId: string; messageId: string },
  image: ArrayBuffer,
  fileName = 'cs2-today.png',
) {
  const group = `/groups/${encodeURIComponent(message.groupOpenId)}`
  const body = {
    file_type: 1,
    file_name: fileName,
    file_data: Buffer.from(image).toString('base64'),
  }
  try {
    await qqBotApiRequest(config, `${group}/files`, 'POST', { ...body, srv_send_msg: true })
    return
  } catch (error) {
    if (!directSendDenied(error)) throw error
    console.info('[qq-bot] direct group image denied; replying to command', { code: error.code })
  }

  const upload = await qqBotApiRequest(config, `${group}/files`, 'POST', {
    ...body,
    srv_send_msg: false,
  })
  const { file_info } = (await upload.json()) as { file_info?: string }
  if (!file_info) throw new Error('QQ media upload did not return file_info')
  await qqBotApiRequest(config, `${group}/messages`, 'POST', {
    msg_type: 7,
    media: { file_info },
    msg_id: message.messageId,
    msg_seq: 1,
  })
}

export async function sendQqGroupQuery(
  config: QqBotApiConfig,
  message: { groupOpenId: string; messageId: string },
  content: string,
) {
  const path = `/groups/${encodeURIComponent(message.groupOpenId)}/messages`
  const body = { msg_type: 0, content }
  try {
    await qqBotApiRequest(config, path, 'POST', body)
  } catch (error) {
    if (!directSendDenied(error)) throw error
    console.info('[qq-bot] direct group query denied; replying to command', { code: error.code })
    await qqBotApiRequest(config, path, 'POST', { ...body, msg_id: message.messageId, msg_seq: 1 })
  }
}

export function sendQqGroupMarkdown(
  config: QqBotApiConfig,
  groupOpenId: string,
  content: string,
  eventId?: string,
) {
  return qqBotApiRequest(config, `/groups/${encodeURIComponent(groupOpenId)}/messages`, 'POST', {
    msg_type: 2,
    markdown: { content },
    ...(eventId ? { event_id: eventId } : {}),
  })
}
