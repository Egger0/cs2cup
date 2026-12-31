import {
  newsImageUrl,
  storeBulletinImage,
  type BulletinMediaBucket,
  type InlineBulletinImage,
} from './cs2-news-images.ts'
import { bulletinSlot } from './cs2-bulletin.ts'
import type { Story } from './cs2-bulletin-stories.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import {
  MAX_ANNOUNCE_BODY_BYTES,
  parseInlineImage,
  readBoundedJson,
} from './qq-announce-payload.ts'

const MAX_BODY_BYTES = MAX_ANNOUNCE_BODY_BYTES
const MAX_STORIES = 20
const MAX_KEY_LENGTH = 120
const MAX_TITLE_LENGTH = 120
const MAX_SUMMARY_LENGTH = 300
const MAX_EVENT_LENGTH = 80
const MAX_URL_LENGTH = 2048
const MAX_AGE_MS = 48 * 3600 * 1000
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000
const KEY_PREFIX = 'muse:'
const NO_STORE = { 'Cache-Control': 'no-store' }
const CREDIBILITIES = new Set(['official', 'reported', 'rumor'])
const SECTIONS = new Set(['news', 'transfer', 'roster', 'interview', 'update'])

async function sha256(value: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}

export async function validIngestAuthorization(header: string | null, expectedToken: string) {
  const expected = expectedToken.trim()
  if (!expected || !header) return false
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  if (!match) return false
  const [actualDigest, expectedDigest] = await Promise.all([sha256(match[1]!), sha256(expected)])
  let diff = 0
  for (let index = 0; index < actualDigest.length; index++) {
    diff |= actualDigest[index]! ^ expectedDigest[index]!
  }
  return diff === 0
}

function validHttpsUrl(value: unknown) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password)
    return null
  return trimmed
}

function normalizeText(value: string) {
  return value.replace(/\s+/g, ' ').trim()
}

function validateStory(
  raw: unknown,
  now: number,
): { story: Story; inlineImage?: InlineBulletinImage } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'story must be an object' }
  }
  const record = raw as Record<string, unknown>
  if (typeof record.key !== 'string') return { error: 'invalid key' }
  const key = record.key.trim()
  if (
    !key.startsWith(KEY_PREFIX) ||
    key.length <= KEY_PREFIX.length ||
    [...key].length > MAX_KEY_LENGTH
  ) {
    return { error: 'invalid key' }
  }

  if (typeof record.title !== 'string') return { error: 'invalid title' }
  const title = normalizeText(record.title)
  if (!title || [...title].length > MAX_TITLE_LENGTH) return { error: 'invalid title' }

  let summary: string | undefined
  if (record.summary !== undefined && record.summary !== null) {
    if (typeof record.summary !== 'string') return { error: 'invalid summary' }
    const normalizedSummary = normalizeText(record.summary)
    if ([...normalizedSummary].length > MAX_SUMMARY_LENGTH) return { error: 'invalid summary' }
    if (normalizedSummary) summary = normalizedSummary
  }

  const url = validHttpsUrl(record.url)
  if (!url) return { error: 'invalid url' }

  if (typeof record.time !== 'number' || !Number.isSafeInteger(record.time)) {
    return { error: 'invalid time' }
  }
  if (record.time < now - MAX_AGE_MS || record.time > now + MAX_FUTURE_SKEW_MS) {
    return { error: 'time out of range' }
  }

  let event: string | undefined
  if (record.event !== undefined && record.event !== null) {
    if (typeof record.event !== 'string') return { error: 'invalid event' }
    const normalizedEvent = normalizeText(record.event)
    if ([...normalizedEvent].length > MAX_EVENT_LENGTH) return { error: 'invalid event' }
    if (normalizedEvent) event = normalizedEvent
  }

  const credibility = record.credibility
  if (
    credibility !== undefined &&
    (typeof credibility !== 'string' || !CREDIBILITIES.has(credibility))
  )
    return { error: 'invalid credibility' }
  const hasImageUrlField =
    record.imageUrl !== undefined &&
    record.imageUrl !== null &&
    String(record.imageUrl).trim() !== ''
  const inlineImage = parseInlineImage(record.imageBase64, record.imageContentType)
  if (!inlineImage.ok) return { error: inlineImage.error }
  if (hasImageUrlField && inlineImage.bytes) {
    return { error: 'cannot provide both imageUrl and imageBase64' }
  }
  const imageUrl = inlineImage.bytes ? undefined : newsImageUrl(record.imageUrl)
  const section = record.section
  if (section !== undefined) {
    if (typeof section !== 'string' || !SECTIONS.has(section)) return { error: 'invalid section' }
    if (!summary || !event || !credibility) return { error: 'missing editorial fields' }
    if (
      [...title].length > 40 ||
      !/\p{Script=Han}/u.test(title) ||
      /https?:|www\.|@|[<>]|加群|私聊|博彩|下注|充值/i.test(title)
    )
      return { error: 'invalid headline' }
  }
  const story: Story = {
    ...(section ? { section: section as Story['section'] } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    key,
    time: record.time,
    title,
    source: 'muse',
    ...(credibility ? { credibility: credibility as Story['credibility'] } : {}),
    url,
    ...(summary ? { summary } : {}),
    ...(event ? { event } : {}),
  }
  return inlineImage.bytes && inlineImage.contentType
    ? { story, inlineImage: { bytes: inlineImage.bytes, contentType: inlineImage.contentType } }
    : { story }
}

export function parseIngestPayload(
  input: unknown,
  now: number,
):
  | { stories: Story[]; inlineImages: Map<string, InlineBulletinImage> }
  | { error: string; index?: number } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Invalid JSON body' }
  }
  const rawStories = (input as Record<string, unknown>).stories
  if (!Array.isArray(rawStories) || rawStories.length < 1 || rawStories.length > MAX_STORIES) {
    return { error: 'stories must contain between 1 and 20 items' }
  }
  const stories: Story[] = []
  const inlineImages = new Map<string, InlineBulletinImage>()
  const keys = new Set<string>()
  for (let index = 0; index < rawStories.length; index++) {
    const result = validateStory(rawStories[index], now)
    if ('error' in result) {
      return { error: `Invalid story at index ${index}: ${result.error}`, index }
    }
    if (keys.has(result.story.key)) return { error: 'Duplicate story key', index }
    keys.add(result.story.key)
    stories.push(result.story)
    if (result.inlineImage) inlineImages.set(result.story.key, result.inlineImage)
  }
  return { stories, inlineImages }
}

export async function saveIngestedStories(database: IdentityDatabase, stories: Story[]) {
  const statements = stories.map(item =>
    database
      .prepare(
        'INSERT INTO cs2_bulletin_item(item_key,published_at,payload) VALUES(?,?,?) ON CONFLICT(item_key) DO UPDATE SET payload=excluded.payload,published_at=excluded.published_at',
      )
      .bind(item.key, item.time, JSON.stringify(item)),
  )
  const edition = stories[0]?.edition
  if (edition)
    statements.unshift(
      database
        .prepare(
          "DELETE FROM cs2_bulletin_item WHERE item_key LIKE 'muse:%' AND json_extract(payload,'$.edition.time')=?",
        )
        .bind(edition.time),
    )
  await database.batch(statements)
  return stories.length
}

interface IngestOptions {
  database?: IdentityDatabase
  media?: BulletinMediaBucket
  token?: string
  now?: number
  previewAt?: number
  flash?: boolean
}

export async function readIngestRequest(request: Request, options: IngestOptions) {
  const expectedToken = options.token?.trim()
  if (!expectedToken || !options.database) {
    return new Response(null, { status: 503, headers: NO_STORE })
  }
  if (!(await validIngestAuthorization(request.headers.get('authorization'), expectedToken))) {
    return new Response(null, { status: 401, headers: NO_STORE })
  }
  const parsedBody = await readBoundedJson(request, MAX_BODY_BYTES)
  if (!parsedBody.ok) {
    if (parsedBody.status === 413) {
      return Response.json({ error: 'Payload too large' }, { status: 413, headers: NO_STORE })
    }
    return Response.json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE })
  }
  const now = options.now ?? Date.now()
  const validated = parseIngestPayload(parsedBody.value, now)
  if ('error' in validated) {
    return Response.json(
      validated.index === undefined
        ? { error: validated.error }
        : { error: validated.error, index: validated.index },
      { status: 400, headers: NO_STORE },
    )
  }
  const { stories, inlineImages } = validated
  if (options.flash) {
    if (
      stories.length !== 1 ||
      !stories[0]?.section ||
      'scheduledAt' in (parsedBody.value as object)
    )
      return Response.json(
        { error: 'Expected a single flash story with section and no scheduledAt' },
        { status: 400, headers: NO_STORE },
      )
    return { database: options.database, stories, inlineImages, now }
  }
  const scheduledAt = options.previewAt ?? (parsedBody.value as Record<string, unknown>).scheduledAt
  if (stories.some(story => story.section)) {
    if (
      stories.some(story => !story.section) ||
      typeof scheduledAt !== 'number' ||
      scheduledAt % 60000 !== 0 ||
      scheduledAt < now - 600000 ||
      scheduledAt > now + 86400000 ||
      !bulletinSlot(scheduledAt)
    )
      return Response.json(
        { error: 'Invalid edition. Use preview scheduledAt and section on every story.' },
        { status: 400, headers: NO_STORE },
      )
    for (const [order, story] of stories.entries()) story.edition = { time: scheduledAt, order }
  }
  return { database: options.database, stories, inlineImages, now }
}

export async function handleCs2NewsIngest(request: Request, options: IngestOptions) {
  const input = await readIngestRequest(request, options)
  if (input instanceof Response) return input
  if (input.inlineImages.size > 0) {
    if (!options.media) return new Response(null, { status: 503, headers: NO_STORE })
    for (const story of input.stories) {
      const inline = input.inlineImages.get(story.key)
      if (inline) story.imageKey = await storeBulletinImage(options.media, inline)
    }
  }
  const saved = await saveIngestedStories(input.database, input.stories)
  return Response.json({ saved }, { headers: NO_STORE })
}
