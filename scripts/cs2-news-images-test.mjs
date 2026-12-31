import assert from 'node:assert/strict'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'
import { handleCs2NewsIngest } from '../lib/cs2-news-ingest.ts'
import { previewIngest } from '../lib/cs2-news-preview.ts'
import { submitFlash } from '../lib/cs2-news-flash.ts'
import { bulletinImage, isBulletinMediaKey } from '../lib/cs2-news-images.ts'
import { bulletinAttempt, dispatchBulletin } from '../lib/qq-bulletin.ts'
import { assertRumorImageAndLongHead } from './cs2-news-images-regression-fixture.mjs'

const sqlite = await createMigratedDatabase()
const database = d1Adapter(sqlite)
const token = 'secret-cs2-news-image-test-token'
const group = 'official-group'
const noon = Date.parse('2026-12-31T14:00:00+08:00')
const now = noon - 60000
const base = 'https://cn.nbtesportsclub.online/api/cs2-news/ingest'
const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
const jpegBase64 = Buffer.from(jpegBytes).toString('base64')
const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
const pngBase64 = Buffer.from(pngBytes).toString('base64')

const bucketData = new Map()
const media = {
  async get(key) {
    const entry = bucketData.get(key)
    if (!entry) return null
    return {
      async arrayBuffer() {
        return entry.bytes.buffer.slice(0)
      },
    }
  },
  async put(key, value, options) {
    const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value)
    bucketData.set(key, { bytes, contentType: options?.httpMetadata?.contentType })
  },
}

const post = (path, body) =>
  new Request(base + path, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const baseStory = (overrides = {}) => ({
  key: 'muse:2026-12-31:hltv-heavygod',
  time: now - 30000,
  section: 'news',
  event: 'hltv-top20-heavygod',
  credibility: 'official',
  title: 'HLTV公布年度Top20第14名HeavyGod',
  summary: 'HeavyGod凭借全年稳定发挥首次进入HLTV年度Top20榜单。',
  url: 'https://www.hltv.org/news/46330/top-20-heavygod',
  ...overrides,
})

const originalFetch = globalThis.fetch
const originalWarn = console.warn
const warnings = []

try {
  console.warn = (...args) => warnings.push(args.map(String).join(' '))

  for (const bad of [
    baseStory({ imageBase64: jpegBase64, imageUrl: 'https://img-cdn.hltv.org/a.jpg' }),
    baseStory({ imageBase64: '' }),
    baseStory({ imageBase64: 'not*base64' }),
    baseStory({ imageBase64: `data:image/jpeg;base64,${jpegBase64}` }),
    baseStory({ imageBase64: Buffer.from('<html>403</html>').toString('base64') }),
    baseStory({ imageBase64: jpegBase64, imageContentType: 'image/png' }),
    baseStory({ imageContentType: 'image/jpeg' }),
    baseStory({ imageBase64: Buffer.alloc(5 * 1024 * 1024 + 1, 0xff).toString('base64') }),
  ]) {
    const res = await handleCs2NewsIngest(post('', { stories: [bad], scheduledAt: noon }), {
      database,
      media,
      token,
      now,
    })
    assert.equal(res.status, 400)
    const pre = await previewIngest(post('/preview?slot=noon', { stories: [bad] }), {
      database,
      media,
      token,
      group,
      links: false,
      now,
    })
    assert.equal(pre.status, 400)
  }

  const noMediaRes = await handleCs2NewsIngest(
    post('', {
      stories: [baseStory({ imageBase64: jpegBase64, imageContentType: 'image/jpeg' })],
      scheduledAt: noon,
    }),
    { database, token, now },
  )
  assert.equal(noMediaRes.status, 503)

  const previewBytesRes = await previewIngest(
    post('/preview?slot=noon', {
      stories: [
        baseStory({ imageBase64: jpegBase64, imageContentType: 'image/jpeg' }),
        baseStory({
          key: 'muse:2026-12-31:hupu-url',
          event: 'hupu-void-result',
          title: '5star横扫晋级总决赛',
          url: 'https://bbs.hupu.com/645007129.html',
          imageUrl: 'https://i1.hoopchina.com.cn/newsPost/photo.png',
        }),
        baseStory({
          key: 'muse:2026-12-31:no-img',
          event: 'plain-update',
          title: '赛事方公布新赛季规则',
          url: 'https://www.hltv.org/news/46331/rules',
        }),
      ],
    }),
    { database, media, token, group, links: false, now },
  )
  assert.equal(previewBytesRes.status, 200)
  const previewJson = await previewBytesRes.json()
  assert.deepEqual(
    previewJson.items.map(i => [i.imageAccepted, i.imageSource]),
    [
      [true, 'bytes'],
      [true, 'url'],
      [false, null],
    ],
  )
  assert.equal(bucketData.size, 0)

  const ingestOk = await handleCs2NewsIngest(
    post('', {
      stories: [
        baseStory({
          key: 'muse:2026-12-31:hltv-403-first',
          event: 'hltv-403-first',
          title: 'HLTV发布年度颁奖预告',
          imageUrl: 'https://img-cdn.hltv.org/gallerypicture/blocked.jpg',
        }),
        baseStory({ imageBase64: jpegBase64, imageContentType: 'image/jpeg' }),
      ],
      scheduledAt: noon,
    }),
    { database, media, token, now },
  )
  assert.equal(ingestOk.status, 200)
  assert.equal(bucketData.size, 1)
  const storedPayload = JSON.parse(
    sqlite
      .prepare('SELECT payload FROM cs2_bulletin_item WHERE item_key=?')
      .get('muse:2026-12-31:hltv-heavygod').payload,
  )
  assert.ok(isBulletinMediaKey(storedPayload.imageKey))
  assert.equal(storedPayload.imageUrl, undefined)

  let fetchCalls = 0
  globalThis.fetch = async () => {
    fetchCalls += 1
    throw new Error('Must not fetch HLTV when R2 bytes are available')
  }
  const deliveries = []
  const delivery = {
    async sendGroupMessage(target, content) {
      deliveries.push({ kind: 'text', target, content })
      return { messageId: 'txt-1', timestamp: '1' }
    },
    async sendGroupImage() {
      throw new Error('Unexpected split image')
    },
    async sendGroupMessageWithImage(target, content, url) {
      deliveries.push({ kind: 'url', target, content, url })
      return { messageId: 'url-1', timestamp: '2' }
    },
    async sendGroupMessageWithImageBytes(target, content, bytes) {
      deliveries.push({ kind: 'bytes', target, content, bytes: Array.from(new Uint8Array(bytes)) })
      return { messageId: 'bytes-1', timestamp: '3' }
    },
  }
  await dispatchBulletin(database, delivery, group, bulletinAttempt(noon, group), false, media)
  assert.equal(fetchCalls, 0)
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].kind, 'bytes')
  assert.deepEqual(deliveries[0].bytes, Array.from(jpegBytes))

  deliveries.length = 0
  const flashStory = {
    key: 'muse:2026-12-31:flash-bytes',
    time: now - 30000,
    event: 'move:niko:g2:falcons',
    section: 'transfer',
    title: 'Falcons官宣签约NiKo',
    summary: '俱乐部正式宣布NiKo加盟出战新赛季。',
    credibility: 'official',
    url: 'https://www.hltv.org/news/46339/niko',
    imageBase64: pngBase64,
    imageContentType: 'image/png',
  }
  const flashPreview = await (
    await previewIngest(post('/preview?slot=flash', { stories: [flashStory] }), {
      database,
      token,
      group,
      links: false,
      now,
    })
  ).json()
  assert.equal(flashPreview.imageAccepted, true)
  assert.equal(flashPreview.imageSource, 'bytes')

  const flashRes = await submitFlash(post('/flash', { stories: [flashStory] }), {
    database,
    token,
    group,
    delivery,
    now,
  })
  assert.equal(flashRes.status, 200)
  assert.equal((await flashRes.json()).mode, 'image')
  assert.equal(fetchCalls, 0)
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].kind, 'bytes')
  assert.deepEqual(deliveries[0].bytes, Array.from(pngBytes))

  warnings.length = 0
  globalThis.fetch = async url => {
    const host = new URL(url).hostname
    if (host === 'img-cdn.hltv.org') return new Response('<html>403</html>', { status: 403 })
    if (host === 'i1.hoopchina.com.cn')
      return new Response('<html>bad</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    if (host === 'media.esportslord.com') throw new DOMException('Timed out', 'TimeoutError')
    return new Response('not found', { status: 404 })
  }
  const none = await bulletinImage([
    {
      key: 'muse:f1',
      time: now,
      title: 'T1',
      source: 'muse',
      imageUrl: 'https://img-cdn.hltv.org/gallerypicture/a.jpg',
    },
    {
      key: 'muse:f2',
      time: now,
      title: 'T2',
      source: 'muse',
      imageUrl: 'https://i1.hoopchina.com.cn/newsPost/b.png',
    },
    {
      key: 'muse:f3',
      time: now,
      title: 'T3',
      source: 'muse',
      imageUrl: 'https://media.esportslord.com/c.jpg',
    },
  ])
  assert.equal(none, undefined)
  const joinedWarnings = warnings.join('\n')
  assert.match(joinedWarnings, /"host":"img-cdn\.hltv\.org".*"reason":"http_status","status":403/)
  assert.match(joinedWarnings, /"host":"i1\.hoopchina\.com\.cn".*"reason":"invalid_content_type"/)
  assert.match(joinedWarnings, /"host":"media\.esportslord\.com".*"reason":"timeout"/)
  assert.match(joinedWarnings, /bulletin image unavailable; falling back to text/)

  globalThis.fetch = async url => {
    assert.equal(new URL(url).hostname, 'i1.hoopchina.com.cn')
    return new Response(pngBytes, {
      status: 200,
      headers: { 'content-type': 'image/png', 'content-length': String(pngBytes.byteLength) },
    })
  }
  const legacyUrl = await bulletinImage([
    {
      key: 'muse:legacy',
      time: now,
      title: 'Legacy',
      source: 'muse',
      imageUrl: 'https://i1.hoopchina.com.cn/newsPost/ok.png',
    },
  ])
  assert.deepEqual(legacyUrl, {
    kind: 'url',
    url: 'https://i1.hoopchina.com.cn/newsPost/ok.png',
    storyKey: 'muse:legacy',
  })

  await assertRumorImageAndLongHead({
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
  })
} finally {
  globalThis.fetch = originalFetch
  console.warn = originalWarn
  sqlite.close()
}

console.log('CS2 bulletin inline imageBase64, R2 storage, flash and structured logs tests passed')
