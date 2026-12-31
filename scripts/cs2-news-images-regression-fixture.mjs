import assert from 'node:assert/strict'
import { handleCs2NewsIngest } from '../lib/cs2-news-ingest.ts'
import { bulletinImage } from '../lib/cs2-news-images.ts'
import { bulletinAttempt, dispatchBulletin } from '../lib/qq-bulletin.ts'

export async function assertRumorImageAndLongHead({
  sqlite,
  database,
  media,
  token,
  group,
  noon,
  now,
  post,
  baseStory,
  pngBytes,
  pngBase64,
  delivery,
  deliveries,
}) {
  sqlite.exec('DELETE FROM cs2_bulletin_item;DELETE FROM qq_bot_delivery_log')
  deliveries.length = 0
  const rumorIngest = await handleCs2NewsIngest(
    post('', {
      stories: [
        baseStory({
          key: 'muse:2026-12-31:kl1m-rumor-img',
          section: 'transfer',
          credibility: 'rumor',
          event: 'move:kl1m::team-kylin',
          title: '传闻：kl1m有望加盟Team Kylin',
          summary: '前G2青训主狙休战至今，俱乐部未官宣。',
          url: 'https://bbs.hupu.com/645052560.html',
          imageBase64: pngBase64,
          imageContentType: 'image/png',
        }),
        baseStory({
          key: 'muse:2026-12-31:l1seyoung-confirmed',
          section: 'roster',
          credibility: 'reported',
          event: 'move:l1seyoung:academy:main',
          title: 'Inner Circle提拔L1seYoung至主队',
          summary: '青训选手接替离队队员。',
          url: 'https://www.esportslord.com/cs2/news/l1seyoung-joins-inner-circle',
        }),
      ],
      scheduledAt: noon,
    }),
    { database, media, token, now },
  )
  assert.equal(rumorIngest.status, 200)
  let fetchCalls = 0
  globalThis.fetch = async () => {
    fetchCalls += 1
    throw new Error('Must use rumor R2 image bytes without fetching article')
  }
  await dispatchBulletin(database, delivery, group, bulletinAttempt(noon, group), false, media)
  assert.equal(fetchCalls, 0)
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].kind, 'bytes')
  assert.deepEqual(deliveries[0].bytes, Array.from(pngBytes))
  assert.equal(
    sqlite.prepare('SELECT bulletin_mode FROM qq_bot_delivery_log').get().bulletin_mode,
    'image',
  )

  const longHead =
    '<html><head>' +
    ' '.repeat(70000) +
    '<meta property="og:image" content="https://media.esportslord.com/cs2/articles/a/featured.webp"></head><body></body></html>'
  globalThis.fetch = async url => {
    if (url.startsWith('https://www.esportslord.com/'))
      return new Response(longHead, { status: 200 })
    return new Response(pngBytes, {
      status: 200,
      headers: { 'content-type': 'image/webp', 'content-length': String(pngBytes.byteLength) },
    })
  }
  const ogAfter64k = await bulletinImage([
    {
      key: 'muse:long-head',
      time: now,
      title: 'Long head',
      source: 'muse',
      url: 'https://www.esportslord.com/cs2/news/l1seyoung-joins-inner-circle',
    },
  ])
  assert.deepEqual(ogAfter64k, {
    kind: 'url',
    url: 'https://media.esportslord.com/cs2/articles/a/featured.webp',
    storyKey: 'muse:long-head',
  })
}
