export const MAX_ANNOUNCE_BODY_BYTES = 8 * 1024 * 1024
export const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024

const MAX_KEY_LENGTH = 120
const MAX_CONTENT_LENGTH = 1000
const MAX_IMAGE_URL_LENGTH = 2048
const MAX_INLINE_IMAGE_BASE64_CHARS = Math.ceil(MAX_INLINE_IMAGE_BYTES / 3) * 4
const KEY_PREFIX = 'muse-announce:'
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

export interface ValidAnnouncePayload {
  key: string
  content: string
  imageUrl?: string
  imageBytes?: Uint8Array
  imageContentType?: string
}

export function detectImageContentType(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return 'image/gif'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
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

export function parseInlineImage(
  base64Value: unknown,
  contentTypeValue: unknown,
):
  | { ok: true; bytes: Uint8Array | undefined; contentType: string | undefined }
  | { ok: false; error: string } {
  if (base64Value === undefined) {
    if (contentTypeValue !== undefined) {
      return { ok: false, error: 'imageContentType requires imageBase64' }
    }
    return { ok: true, bytes: undefined, contentType: undefined }
  }
  if (typeof base64Value !== 'string') return { ok: false, error: 'Invalid imageBase64' }
  const normalized = base64Value.replace(/[\r\n]/g, '').trim()
  if (!normalized || normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    return { ok: false, error: 'Invalid imageBase64' }
  }
  if (normalized.length > MAX_INLINE_IMAGE_BASE64_CHARS) {
    return { ok: false, error: 'Image exceeds 5MB limit' }
  }
  const bytes = new Uint8Array(Buffer.from(normalized, 'base64'))
  if (!bytes.byteLength || bytes.byteLength > MAX_INLINE_IMAGE_BYTES) {
    return { ok: false, error: 'Image exceeds 5MB limit' }
  }
  const detectedType = detectImageContentType(bytes)
  if (!detectedType) return { ok: false, error: 'Unsupported image format' }
  if (contentTypeValue !== undefined) {
    if (typeof contentTypeValue !== 'string') {
      return { ok: false, error: 'Invalid imageContentType' }
    }
    const declared = contentTypeValue.trim().toLowerCase()
    if (!ALLOWED_IMAGE_TYPES.has(declared) || declared !== detectedType) {
      return { ok: false, error: 'Invalid imageContentType' }
    }
  }
  return { ok: true, bytes, contentType: detectedType }
}

export async function readBoundedJson(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 }> {
  const contentLength = request.headers.get('content-length')
  if (contentLength !== null && (!/^\d+$/.test(contentLength) || Number(contentLength) > maxBytes))
    return { ok: false, status: 413 }
  const reader = request.body?.getReader()
  if (!reader) return { ok: false, status: 400 }
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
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
    return { ok: true, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(merged)) }
  } catch {
    return { ok: false, status: 400 }
  }
}

export function parseAnnouncePayload(input: unknown): ValidAnnouncePayload | { error: string } {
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
  const inlineImage = parseInlineImage(record.imageBase64, record.imageContentType)
  if (!inlineImage.ok) return { error: inlineImage.error }
  if (image.value && inlineImage.bytes) {
    return { error: 'Cannot provide both imageUrl and imageBase64' }
  }
  if (inlineImage.bytes) {
    return {
      key,
      content,
      imageBytes: inlineImage.bytes,
      imageContentType: inlineImage.contentType,
    }
  }
  return image.value ? { key, content, imageUrl: image.value } : { key, content }
}
