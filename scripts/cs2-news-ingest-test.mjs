import assert from 'node:assert/strict'
import { composeBulletin } from '../lib/cs2-bulletin.ts'
import { handleCs2NewsIngest, validIngestAuthorization } from '../lib/cs2-news-ingest.ts'
import { readBulletin } from '../lib/qq-bulletin.ts'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'

const sqlite = await createMigratedDatabase()
const database = d1Adapter(sqlite)
const now = Date.parse('2026-12-25T13:55:00+08:00')
const noon = Date.parse('2026-12-25T14:00:00+08:00')
const token = 'secret-muse-ingest-token-2026'

const post = (body, headers = {}) =>
  new Request('https://cn.nbtesportsclub.online/api/cs2-news/ingest', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const authHeaders = { authorization: `Bearer ${token}` }

assert.equal(await validIngestAuthorization(`Bearer ${token}`, token), true)
assert.equal(await validIngestAuthorization(`bearer ${token}`, token), true)
assert.equal(await validIngestAuthorization(`Bearer ${token}-wrong`, token), false)
assert.equal(await validIngestAuthorization(`Basic ${token}`, token), false)
assert.equal(await validIngestAuthorization(null, token), false)

const unconfiguredToken = await handleCs2NewsIngest(post({ stories: [] }, authHeaders), {
  database,
  now,
})
assert.equal(unconfiguredToken.status, 503)
assert.equal(await unconfiguredToken.text(), '')

const unconfiguredDb = await handleCs2NewsIngest(post({ stories: [] }, authHeaders), {
  token,
  now,
})
assert.equal(unconfiguredDb.status, 503)
assert.equal(await unconfiguredDb.text(), '')

for (const headers of [
  {},
  { authorization: 'Bearer wrong-token' },
  { authorization: 'Bearer short' },
  { authorization: `Basic ${token}` },
  { authorization: 'Bearer ' },
]) {
  const denied = await handleCs2NewsIngest(post({ stories: [] }, headers), { database, token, now })
  assert.equal(denied.status, 401)
  assert.equal(await denied.text(), '')
}

const badJson = await handleCs2NewsIngest(post('{not-json', authHeaders), { database, token, now })
assert.equal(badJson.status, 400)

const emptyStories = await handleCs2NewsIngest(post({ stories: [] }, authHeaders), {
  database,
  token,
  now,
})
assert.equal(emptyStories.status, 400)

const validStory = (overrides = {}) => ({
  key: 'muse:2026-12-25:tyloo-jee-bench',
  title: 'TYLOO宣布下放Jee，z4KR有望接替狙击位',
  summary: 'TYLOO调整首发名单，z4KR有望担任狙击手。',
  url: 'https://www.hltv.org/news/40001/tyloo-bench-jee',
  time: now - 10 * 60 * 1000,
  event: 'move:jee:tyloo:',
  ...overrides,
})

const tooMany = await handleCs2NewsIngest(
  post(
    {
      stories: Array.from({ length: 21 }, (_, i) => validStory({ key: `muse:2026-12-25:n-${i}` })),
    },
    authHeaders,
  ),
  { database, token, now },
)
assert.equal(tooMany.status, 400)

const invalidCases = [
  validStory({ key: 'perfect:2026-12-25:wrong-prefix' }),
  validStory({ key: 'muse:' }),
  validStory({ key: 'muse:' + 'a'.repeat(116) }),
  validStory({ title: '   ' }),
  validStory({ title: '测'.repeat(121) }),
  validStory({ summary: '摘'.repeat(301) }),
  validStory({ url: 'http://www.hltv.org/news/1' }),
  validStory({ url: 'javascript:alert(1)' }),
  validStory({ url: 'not-a-url' }),
  validStory({ time: now - 48 * 3600 * 1000 - 1 }),
  validStory({ time: now + 5 * 60 * 1000 + 1 }),
  validStory({ time: now + 0.5 }),
  validStory({ event: 'e'.repeat(81) }),
]

for (const badStory of invalidCases) {
  const rejected = await handleCs2NewsIngest(
    post({ stories: [validStory(), badStory] }, authHeaders),
    { database, token, now },
  )
  assert.equal(rejected.status, 400)
  const payload = await rejected.json()
  assert.equal(payload.index, 1)
  assert.match(payload.error, /index 1/)
}

assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM cs2_bulletin_item').get().count, 0)

const accepted = await handleCs2NewsIngest(
  post(
    {
      stories: [
        validStory({ source: 'valve', time: now + 4 * 60 * 1000 }),
        validStory({
          key: 'muse:2026-12-25:navi-roster',
          title: 'NAVI官宣调整首发阵容，新指挥进入主力名单',
          summary: '新指挥将随队出战下届赛事。',
          url: 'https://www.hltv.org/news/40002/navi-roster',
          time: now - 30 * 60 * 1000,
          event: undefined,
        }),
        validStory({
          key: 'muse:2026-12-25:apex-interview',
          title: 'apEX：我想在最高点结束自己的CS生涯',
          url: 'https://www.hltv.org/news/40003/apex-interview',
          time: now - 40 * 60 * 1000,
          summary: undefined,
          event: undefined,
        }),
        validStory({
          key: 'muse:2026-12-25:old-but-allowed',
          title: '旧闻在48小时入库窗口内',
          url: 'https://www.hltv.org/news/40004/older',
          time: now - 47 * 3600 * 1000,
        }),
      ],
    },
    authHeaders,
  ),
  { database, token, now },
)
assert.equal(accepted.status, 200)
assert.deepEqual(await accepted.json(), { saved: 4 })

const storedRumor = JSON.parse(
  sqlite
    .prepare('SELECT payload FROM cs2_bulletin_item WHERE item_key=?')
    .get('muse:2026-12-25:tyloo-jee-bench').payload,
)
assert.equal(storedRumor.source, 'muse')
assert.equal(storedRumor.event, 'move:jee:tyloo:')

const updated = await handleCs2NewsIngest(
  post(
    {
      stories: [
        validStory({
          title: 'TYLOO宣布下放Jee，z4KR有望接替狙击位（更新）',
          time: now - 2 * 60 * 1000,
        }),
      ],
    },
    authHeaders,
  ),
  { database, token, now },
)
assert.equal(updated.status, 200)
assert.deepEqual(await updated.json(), { saved: 1 })
assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM cs2_bulletin_item').get().count, 4)
assert.equal(
  JSON.parse(
    sqlite
      .prepare('SELECT payload FROM cs2_bulletin_item WHERE item_key=?')
      .get('muse:2026-12-25:tyloo-jee-bench').payload,
  ).title,
  'TYLOO宣布下放Jee，z4KR有望接替狙击位（更新）',
)

const noonWithoutLinks = await readBulletin(database, 'official', 'noon', noon, false)
assert.ok(noonWithoutLinks)
assert.match(noonWithoutLinks.content, /阵容调整\n· NAVI官宣调整首发阵容/)
assert.match(noonWithoutLinks.content, /选手采访\n· apEX：我想在最高点结束自己的CS生涯/)
assert.match(
  noonWithoutLinks.content,
  /转会传闻（未确认）\n· TYLOO宣布下放Jee，z4KR有望接替狙击位（更新）/,
)
assert.doesNotMatch(noonWithoutLinks.content, /https:\/\/www\.hltv\.org/)

const noonWithLinks = await readBulletin(database, 'official', 'noon', noon, true)
assert.ok(noonWithLinks)
assert.match(noonWithLinks.content, /https:\/\/www\.hltv\.org\/news\/40001\/tyloo-bench-jee/)
assert.match(noonWithLinks.content, /https:\/\/www\.hltv\.org\/news\/40002\/navi-roster/)
assert.match(noonWithLinks.content, /https:\/\/www\.hltv\.org\/news\/40003\/apex-interview/)

const composed = await composeBulletin({
  stories: [
    {
      key: 'muse:2026-12-25:major-title',
      title: 'Vitality夺得IEM卡托维兹冠军',
      url: 'https://www.hltv.org/news/40005/vitality-title',
      time: now - 60 * 1000,
      source: 'muse',
    },
  ],
  fixtures: [],
  history: [],
  now: noon,
  slot: 'morning',
  syncedAt: null,
  links: true,
  editor: null,
})
assert.ok(composed)
assert.match(composed.content, /今日要闻\n· Vitality夺得IEM卡托维兹冠军/)
assert.match(composed.content, /https:\/\/www\.hltv\.org\/news\/40005\/vitality-title/)

sqlite.close()
console.log('CS2 news ingest auth, validation, upsert and bulletin integration passed')
