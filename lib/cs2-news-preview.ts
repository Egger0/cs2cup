import { composeBulletin, editionTimes } from './cs2-bulletin.ts'
import { isRumor, rumorKeys, storyKeys } from './cs2-bulletin-stories.ts'
import { expandHistory } from './cs2-news-events.ts'
import { readIngestRequest } from './cs2-news-ingest.ts'
import { loadBulletin } from './qq-bulletin.ts'
import { shanghaiDate } from './qq-automation.ts'
import { previewFlash } from './cs2-news-flash.ts'

export async function previewIngest(
  request: Request,
  options: Parameters<typeof readIngestRequest>[1] & { group?: string; links: boolean },
) {
  const headers = { 'Cache-Control': 'no-store' }
  const slot = new URL(request.url).searchParams.get('slot')
  if (slot === 'flash') return previewFlash(request, options)
  const received = options.now ?? Date.now()
  const earliest = received - 600000
  const validSlot = slot === 'morning' || slot === 'noon' || slot === 'evening'
  const today = validSlot
    ? Date.parse(shanghaiDate(earliest) + 'T' + editionTimes[slot] + ':00+08:00')
    : NaN
  const scheduledAt = today < earliest ? today + 86400000 : today
  const input = await readIngestRequest(request, {
    ...options,
    now: received,
    previewAt: scheduledAt,
  })
  if (input instanceof Response) return input
  const group = options.group?.trim()
  if (!group) return new Response(null, { status: 503, headers })
  if (!validSlot) return Response.json({ error: 'Invalid slot' }, { status: 400, headers })
  const now = scheduledAt + Math.max(0, Math.ceil((received - scheduledAt) / 300000)) * 300000
  const data = await loadBulletin(input.database, group, slot, now)
  const stories = new Map(data.stories.map(story => [story.key, story]))
  if (input.stories[0]?.edition)
    for (const [key, story] of stories) {
      if (story.edition?.time === scheduledAt) stories.delete(key)
    }
  for (const item of input.stories) stories.set(item.key, item)
  const ordered = [...stories.values()].sort(
    (a, b) => b.time - a.time || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  )
  const edition = await composeBulletin({
    ...data,
    editionTime: scheduledAt,
    stories: ordered,
    links: options.links,
    editor: null,
  })
  const history = new Set(expandHistory(data.history))
  const items = input.stories.map(item => {
    const rumor = isRumor(item)
    const keys = rumor ? rumorKeys(item) : storyKeys(item)
    const status = keys.some(key => history.has(key))
      ? 'duplicate'
      : edition?.selected.includes(item.key)
        ? 'selected'
        : keys.some(key => edition?.keys.includes(key))
          ? 'merged'
          : 'not_selected'
    const imageSource = input.inlineImages.has(item.key) ? 'bytes' : item.imageUrl ? 'url' : null
    return {
      key: item.key,
      status,
      rumor,
      imageAccepted: Boolean(imageSource),
      imageSource,
    }
  })
  return Response.json(
    { saved: 0, slot, scheduledAt, items, content: edition?.content ?? null },
    { headers },
  )
}
