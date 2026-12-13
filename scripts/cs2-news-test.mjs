import { bulletinAttempt, readBulletin, claimBulletin } from '../lib/qq-bulletin.ts'
import { bulletinSlot } from '../lib/cs2-bulletin.ts'
import { saveProFixtureSnapshot } from '../lib/pro-fixtures.ts'
import assert from 'node:assert/strict'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'
import { storeCs2News, listCs2News, parseCs2News } from '../lib/cs2-news.ts'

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
const database = d1Adapter(sqlite)
const now = Date.parse('2026-12-06T01:00:00Z')
await storeCs2News(database, parsed, now)
await storeCs2News(database, parsed, now)
const stored = await listCs2News(database, { now })
assert.deepEqual(
  (await listCs2News(database, { now, days: 14 })).map(news => news.id),
  ['101'],
)
assert.deepEqual(
  stored.map(news => news.id),
  ['101', '102'],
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

const origin = 'https://example.test'
const group = 'official'
const read = at => readBulletin(database, group, bulletinSlot(at), at, origin, false)
const noon = now + 3 * 3600000
const evening = Date.parse('2026-12-06T23:59:00+08:00')
const times = []
for (let offset = 0; offset < 1440; offset++) {
  const scheduled = bulletinAttempt(now + offset * 60000 + 33000, group)
  if (scheduled) times.push(scheduled)
}
assert.deepEqual(
  times,
  [
    [now, 'morning', ''],
    [noon, 'noon', ':noon'],
    [evening, 'evening', ':evening'],
  ].flatMap(([time, slot, suffix]) =>
    [1, 2, 3].map(attempt => ({
      time,
      slot,
      key: 'morning:official:2026-12-06' + suffix,
      attempt,
    })),
  ),
)
assert.equal(bulletinAttempt(Date.parse('2026-12-06T21:00:00+08:00'), group), null)
assert.equal(bulletinAttempt(Date.parse('2026-12-07T00:04:00+08:00'), group).time, evening)
assert.equal(bulletinAttempt(Date.parse('2026-12-07T00:09:00+08:00'), group).attempt, 3)
assert.equal(bulletinSlot(now), 'morning')
assert.equal(bulletinSlot(noon), 'noon')
assert.equal(bulletinSlot(evening), 'evening')
assert.equal(bulletinSlot(now + 60000), null)
assert.equal(await read(noon), null)
const late = {
  ...fixture(1, '2026-12-05T12:30:00Z', 'finished', [2, 1]),
  finishedAt: now - 2 * 3600000,
  league: 'PGL Major',
  tournament: 'Grand Final',
}
await saveProFixtureSnapshot(database, {
  syncedAt: now,
  fixtures: [late, fixture(2, '2026-12-06T10:00:00Z', 'upcoming')],
})
const insert = (key, title, time) =>
  sqlite
    .prepare('INSERT INTO cs2_bulletin_item VALUES(?,?,?)')
    .run(key, time, JSON.stringify({ key, title, time, source: 'perfect' }))
insert('1', 'Alpha 2:1 击败 Bravo 晋级', now - 3000)
insert('2', '今日抽奖活动', now)
insert('3', '过期消息', now - 86400000)
insert('4', '未来消息', evening + 1)
insert('5', '职业战队公布下一轮小组赛名单', now - 1000)
const first = await read(now)
assert.match(first.content, /CS2 早报/)
assert.match(first.content, /18:00 Alpha vs Bravo/)
assert.match(first.content, /官方更新/)
assert.match(first.content, /完整赛程/)
assert.doesNotMatch(first.content, /过期|抽奖|未来|早上好/)
assert.equal(first.keys.filter(key => key === 'result:1').length, 1)
assert.equal(first.keys.filter(key => key.startsWith('preview:')).length, 1)
const claim = attempt => claimBulletin(database, group, 'daily', now, attempt, first.keys)
assert.deepEqual(await Promise.all([claim(1), claim(1)]), [true, false])
sqlite.exec("UPDATE qq_bot_delivery_log SET bulletin_state='failed'")
assert.equal(await claim(1), false)
assert.equal(await claim(2), true)
sqlite.exec("UPDATE qq_bot_delivery_log SET bulletin_state='sent'")
assert.equal(await claim(3), false)
insert('6', 'Bravo 1-2 Alpha，Major 总决赛结束', noon)
insert('7', '职业战队公布下一轮小组赛名单！', noon)
assert.equal(await read(noon), null)
assert.equal(await read(evening), null)
insert('quote', 'FalleN：我想再捧一次Major冠军奖杯', noon)
insert('interview', 'FURIA半决赛后群访：这是一场激烈的对决', noon)
insert('preview', 'PGL Major决赛前瞻', noon)
insert('rumor', '爆料：Falcons 即将签约新人', noon)
insert('8', '普通赛事动态', noon)
assert.equal(await read(noon), null)
insert('9', 'Major 总决赛冠军出炉', noon)
const midday = await read(noon)
assert.match(midday.content, /午报/)
assert.doesNotMatch(midday.content, /普通赛事|完整赛程/)
for (const name of ['欧洲', '亚洲', '北美', '南美']) insert(name, name + '战队官宣名单', noon)
assert.equal((await read(noon)).keys.filter(key => key.startsWith('title:')).length, 3)
assert.equal((await read(evening)).keys.filter(key => key.startsWith('title:')).length, 4)
sqlite.close()
console.log('CS2 bulletin storage, ranking, windows and delivery claims passed')
