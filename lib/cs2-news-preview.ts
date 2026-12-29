import { composeBulletin } from './cs2-bulletin.ts'
import { isRumor, rumorKeys, storyKeys } from './cs2-bulletin-stories.ts'
import { expandHistory } from './cs2-news-events.ts'
import { readIngestRequest } from './cs2-news-ingest.ts'
import { loadBulletin } from './qq-bulletin.ts'
import { shanghaiDate } from './qq-automation.ts'

export async function previewIngest(
  request: Request,
  options: Parameters<typeof readIngestRequest>[1] & { group?: string; links: boolean },
) {
  const headers = { 'Cache-Control': 'no-store' }
  const input = await readIngestRequest(request, options)
  if (input instanceof Response) return input
  const group = options.group?.trim()
  if (!group) return new Response(null, { status: 503, headers })
  const slot = new URL(request.url).searchParams.get('slot')
  if (slot !== 'morning' && slot !== 'noon' && slot !== 'evening')
    return Response.json({ error: 'Invalid slot' }, { status: 400, headers })
  const times = { morning: '09:00', noon: '14:00', evening: '23:59' }
  const today = Date.parse(shanghaiDate(input.now) + 'T' + times[slot] + ':00+08:00')
  const now = today + 60000 <= input.now ? today + 86400000 : today
  const data = await loadBulletin(input.database, group, slot, now)
  const stories = new Map(data.stories.map(story => [story.key, story]))
  for (const item of input.stories) stories.set(item.key, item)
  const ordered = [...stories.values()].sort(
    (a, b) => b.time - a.time || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  )
  const edition = await composeBulletin({
    ...data,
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
    return { key: item.key, status, rumor, imageAccepted: Boolean(item.imageUrl) }
  })
  return Response.json({ saved: 0, slot, scheduledAt: now, items }, { headers })
}
