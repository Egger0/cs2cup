import { validIngestAuthorization } from './cs2-news-ingest.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import type { QqGroupDelivery } from './qq-delivery.ts'

const MAX_BODY_BYTES = 16 * 1024
const MAX_KEY_LENGTH = 120
const MAX_CONTENT_LENGTH = 1000
const MAX_IMAGE_URL_LENGTH = 2048
const KEY_PREFIX = 'muse-announce:'
const RATE_LIMIT_WINDOW_MS = 3600 * 1000
const MAX_PER_HOUR = 10
const NO_STORE = { 'Cache-Control': 'no-store' }

interface AnnounceRow {
  content_hash: string
  state: 'sending' | 'sent' | 'failed'
  qq_message_id: string | null
  qq_accepted_at: string | null
}

async function sha256Hex(value: string) {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
  )
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

function sqliteTimestamp(ms: number) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ')
}

async function readBoundedJson(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 }> {
  const contentLength = request.headers.get('content-length')
  if (
    contentLength !== null &&
    (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_BODY_BYTES)
  ) {
    return { ok: false, status: 413 }
  }
  const reader = request.body?.getReader()
  if (!reader) return { ok: false, status: 400 }
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined)
      return { ok: false, status: 413 }
    }
    chunks.push(value)
  }
  if (!total) return { ok: false, status: 400 }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(merged)
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false, status: 400 }
  }
}

function parseImageUrl(value: unknown): { ok: true; value: string | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'string') return { ok: false }
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LENGTH || /\s/.test(trimmed)) {
    return { ok: false }
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' || !parsed.hostname) return { ok: false }
    return { ok: true, value: trimmed }
  } catch {
    return { ok: false }
  }
}

export function parseAnnouncePayload(
  input: unknown,
): { key: string; content: string; imageUrl?: string } | { error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Invalid JSON body' }
  }
  const record = input as Record<string, unknown>
  if (typeof record.key !== 'string') return { error: 'Invalid key' }
  const key = record.key.trim()
  if (
    !key.startsWith(KEY_PREFIX) ||
    key.length <= KEY_PREFIX.length ||
    [...key].length > MAX_KEY_LENGTH
  ) {
    return { error: 'Invalid key' }
  }
  if (typeof record.content !== 'string') return { error: 'Invalid content' }
  const content = record.content.trim()
  if (!content || [...content].length > MAX_CONTENT_LENGTH) {
    return { error: 'Invalid content' }
  }
  const image = parseImageUrl(record.imageUrl)
  if (!image.ok) return { error: 'Invalid imageUrl' }
  return image.value ? { key, content, imageUrl: image.value } : { key, content }
}

function readAnnouncement(database: IdentityDatabase, key: string) {
  return database
    .prepare(
      'SELECT content_hash, state, qq_message_id, qq_accepted_at FROM qq_announce_log WHERE idempotency_key = ?',
    )
    .bind(key)
    .first<AnnounceRow>()
}

function sentResponse(messageId: string | null, timestamp: string | null, hasImage: boolean) {
  const body = hasImage
    ? { sent: true, mode: 'single', messageId, timestamp, imageMessageId: messageId }
    : { sent: true, mode: 'text', messageId, timestamp }
  return Response.json(body, { headers: NO_STORE })
}

function existingRowResponse(row: AnnounceRow, contentHash: string, hasImage: boolean) {
  if (row.content_hash !== contentHash) {
    return Response.json({ error: 'Idempotency key conflict' }, { status: 409, headers: NO_STORE })
  }
  if (row.state === 'sent') return sentResponse(row.qq_message_id, row.qq_accepted_at, hasImage)
  if (row.state === 'sending') {
    return Response.json(
      { error: 'Announcement is already in progress' },
      { status: 409, headers: NO_STORE },
    )
  }
  return null
}

async function claimNewAnnouncement(
  database: IdentityDatabase,
  key: string,
  contentHash: string,
  nowText: string,
  windowStart: string,
) {
  const row = await database
    .prepare(
      `INSERT INTO qq_announce_log (idempotency_key, content_hash, state, created_at)
       SELECT ?, ?, 'sending', ?
       WHERE (
         SELECT COUNT(*) FROM qq_announce_log
         WHERE state IN ('sent', 'sending') AND created_at > ?
       ) < ?
       ON CONFLICT(idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
    )
    .bind(key, contentHash, nowText, windowStart, MAX_PER_HOUR)
    .first()
  return Boolean(row)
}

async function reclaimFailedAnnouncement(
  database: IdentityDatabase,
  key: string,
  contentHash: string,
  nowText: string,
  windowStart: string,
) {
  const row = await database
    .prepare(
      `UPDATE qq_announce_log
       SET state = 'sending', qq_message_id = NULL, qq_accepted_at = NULL, created_at = ?
       WHERE idempotency_key = ?
         AND state = 'failed'
         AND content_hash = ?
         AND (
           SELECT COUNT(*) FROM qq_announce_log
           WHERE state IN ('sent', 'sending') AND created_at > ?
         ) < ?
       RETURNING idempotency_key`,
    )
    .bind(nowText, key, contentHash, windowStart, MAX_PER_HOUR)
    .first()
  return Boolean(row)
}

async function acquireSendSlot(
  database: IdentityDatabase,
  key: string,
  contentHash: string,
  hasImage: boolean,
  nowText: string,
  windowStart: string,
): Promise<Response | null> {
  const existing = await readAnnouncement(database, key)
  if (existing) {
    const resolved = existingRowResponse(existing, contentHash, hasImage)
    if (resolved) return resolved
    if (await reclaimFailedAnnouncement(database, key, contentHash, nowText, windowStart)) {
      return null
    }
    const latest = await readAnnouncement(database, key)
    if (latest) {
      const latestResolved = existingRowResponse(latest, contentHash, hasImage)
      if (latestResolved) return latestResolved
    }
    return Response.json({ error: 'Rate limit exceeded' }, { status: 429, headers: NO_STORE })
  }

  if (await claimNewAnnouncement(database, key, contentHash, nowText, windowStart)) {
    return null
  }
  const raced = await readAnnouncement(database, key)
  if (raced) {
    const resolved = existingRowResponse(raced, contentHash, hasImage)
    if (resolved) return resolved
    if (await reclaimFailedAnnouncement(database, key, contentHash, nowText, windowStart)) {
      return null
    }
    const latest = await readAnnouncement(database, key)
    if (latest) {
      const latestResolved = existingRowResponse(latest, contentHash, hasImage)
      if (latestResolved) return latestResolved
    }
  }
  return Response.json({ error: 'Rate limit exceeded' }, { status: 429, headers: NO_STORE })
}

export async function handleQqAnnounce(
  request: Request,
  options: {
    database?: IdentityDatabase
    delivery?: QqGroupDelivery
    groupOpenId?: string
    token?: string
    now?: number
  },
) {
  const expectedToken = options.token?.trim()
  const groupOpenId = options.groupOpenId?.trim()
  if (!expectedToken || !options.database || !options.delivery || !groupOpenId) {
    return new Response(null, { status: 503, headers: NO_STORE })
  }
  if (!(await validIngestAuthorization(request.headers.get('authorization'), expectedToken))) {
    return new Response(null, { status: 401, headers: NO_STORE })
  }
  const parsedBody = await readBoundedJson(request)
  if (!parsedBody.ok) {
    if (parsedBody.status === 413) {
      return Response.json({ error: 'Payload too large' }, { status: 413, headers: NO_STORE })
    }
    return Response.json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE })
  }
  const validated = parseAnnouncePayload(parsedBody.value)
  if ('error' in validated) {
    return Response.json({ error: validated.error }, { status: 400, headers: NO_STORE })
  }
  const contentHash = await sha256Hex(
    JSON.stringify([validated.content, validated.imageUrl ?? null]),
  )
  const now = options.now ?? Date.now()
  const nowText = sqliteTimestamp(now)
  const windowStart = sqliteTimestamp(now - RATE_LIMIT_WINDOW_MS)
  const hasImage = Boolean(validated.imageUrl)
  const blocked = await acquireSendSlot(
    options.database,
    validated.key,
    contentHash,
    hasImage,
    nowText,
    windowStart,
  )
  if (blocked) return blocked

  try {
    const receipt = validated.imageUrl
      ? await options.delivery.sendGroupMessageWithImage(
          groupOpenId,
          validated.content,
          validated.imageUrl,
        )
      : await options.delivery.sendGroupMessage(groupOpenId, validated.content)
    const messageId = receipt.messageId ?? null
    const timestamp = receipt.timestamp ?? null
    await options.database
      .prepare(
        "UPDATE qq_announce_log SET state = 'sent', qq_message_id = ?, qq_accepted_at = ? WHERE idempotency_key = ?",
      )
      .bind(messageId, timestamp, validated.key)
      .run()
    return sentResponse(messageId, timestamp, hasImage)
  } catch (error) {
    await options.database
      .prepare(
        "UPDATE qq_announce_log SET state = 'failed', qq_message_id = NULL, qq_accepted_at = NULL WHERE idempotency_key = ?",
      )
      .bind(validated.key)
      .run()
    const mode = hasImage ? 'single' : 'text'
    const reason = (error instanceof Error ? error.message : 'unknown').replaceAll(
      expectedToken,
      '[redacted]',
    )
    console.error('[qq-announce] delivery failed', validated.key, mode, reason)
    return Response.json({ error: 'Delivery failed' }, { status: 502, headers: NO_STORE })
  }
}
