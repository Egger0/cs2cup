import assert from 'node:assert/strict'
import { createMigratedDatabase } from './sqlite-fixture.mjs'
import {
  CS2_NEWS_FEED,
  cs2BriefMessage,
  cs2DailyBrief,
  listCs2News,
  parseCs2News,
  syncCs2News,
} from '../lib/cs2-news.ts'

const item = (id, title, description, date) => `<item>
  <title>${title}</title>
  <description>${description}</description>
  <link>https://store.steampowered.com/news/app/730/view/${id}</link>
  <pubDate>${date}</pubDate>
</item>`

const xml = `<?xml version="1.0"?><rss><channel>
${item('101', '《反恐精英》更新', '&lt;p class=&quot;bb_paragraph&quot;&gt;[ 地图 ]&lt;/p&gt;&lt;p&gt;修复了 B 点&amp;中路的穿墙点位&lt;/p&gt;', 'Sat, 05 Dec 2026 23:02:07 +0000')}
${item('102', '<![CDATA[通往新加坡的古堡之路]]>', `<![CDATA[<p>${'长'.repeat(200)}</p>]]>`, 'Tue, 17 Nov 2026 23:38:40 +0000')}
<item><title>missing link</title><pubDate>Tue, 17 Nov 2026 23:38:40 +0000</pubDate></item>
${item('103', 'bad date', 'x', 'not a date')}
<item><title>elsewhere</title><link>https://example.com/news/app/730/view/104</link><pubDate>Tue, 17 Nov 2026 23:38:40 +0000</pubDate></item>
</channel></rss>`

const parsed = parseCs2News(xml)
assert.deepEqual(
  parsed.map(news => news.id),
  ['101', '102'],
)
assert.equal(parsed[0].summary, '修复了 B 点&中路的穿墙点位')
assert.equal(parsed[1].title, '通往新加坡的古堡之路')
assert.equal([...parsed[1].summary].length, 120)
assert.ok(parsed[1].summary.endsWith('…'))

const sqlite = await createMigratedDatabase()
const database = {
  prepare(query) {
    const statement = sqlite.prepare(query)
    return {
      bind(...values) {
        return {
          async first() {
            return statement.get(...values) ?? null
          },
          async all() {
            return { results: statement.all(...values).map(row => ({ ...row })) }
          },
          async run() {
            return statement.run(...values)
          },
        }
      },
    }
  },
  async batch(statements) {
    return Promise.all(statements.map(statement => statement.run()))
  },
}

const now = Date.parse('2026-12-06T01:00:00Z')
let requested
const result = await syncCs2News(
  database,
  async (url, init) => {
    requested = { url, agent: init.headers['user-agent'] }
    return new Response(xml)
  },
  now,
)
assert.deepEqual(result, { saved: 2 })
assert.deepEqual(requested, { url: CS2_NEWS_FEED, agent: 'CS2Cup-News-Sync/1.0' })
await syncCs2News(database, async () => new Response(xml), now)
const stored = await listCs2News(database, { now })
assert.deepEqual(
  (await listCs2News(database, { now, days: 14 })).map(news => news.id),
  ['101'],
)
assert.deepEqual(
  stored.map(news => news.id),
  ['101', '102'],
)
await assert.rejects(
  syncCs2News(database, async () => new Response('', { status: 503 }), now),
  /503/,
)

const team = (id, name) => ({ id, name })
const fixture = (id, scheduledAt, status, score = null) => ({
  external_id: id,
  tier: 's',
  league: 'IEM',
  series: 'Cologne 2026',
  tournament: 'Playoffs',
  scheduled_at: scheduledAt,
  best_of: 3,
  teams: [team(1, 'Alpha'), team(2, 'Bravo')],
  status,
  score,
})
const fixtures = [
  fixture(1, '2026-12-05T08:00:00Z', 'finished', [2, 1]),
  fixture(2, '2026-12-04T08:00:00Z', 'finished', [2, 0]),
  fixture(3, '2026-12-06T10:00:00Z', 'upcoming'),
  fixture(4, '2026-12-06T14:00:00Z', 'upcoming'),
]
const brief = cs2DailyBrief(fixtures, stored, now)
assert.deepEqual(
  brief.results.map(match => match.external_id),
  [1],
)
assert.deepEqual(
  brief.today.map(match => match.external_id),
  [3, 4],
)
assert.deepEqual(
  brief.news.map(news => news.id),
  ['101'],
)

const message = cs2BriefMessage(brief, 'https://example.test')
assert.equal(
  message,
  [
    '【昨日赛果】',
    'Alpha 2 : 1 Bravo · IEM Cologne 2026',
    '【今日赛程】2 场 S 级比赛，首场 18:00 Alpha vs Bravo',
    '【官方更新】《反恐精英》更新：修复了 B 点&中路的穿墙点位',
    '完整赛程和更新：https://example.test/pro-matches',
  ].join('\n'),
)
assert.equal(cs2BriefMessage({ results: [], today: [], news: [] }, 'https://example.test'), null)

console.log('CS2 news: parsing, storage and the daily brief behave')
