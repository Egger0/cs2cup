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

const group = 'official'
const read = at => readBulletin(database, group, bulletinSlot(at), at, false)
const noon = Date.parse('2026-12-06T14:00:00+08:00')
for (const minute of [0, 5, 10]) {
  assert.equal(bulletinAttempt(now + 3 * 3600000 + minute * 60000, group), null)
  assert.equal(bulletinAttempt(noon + minute * 60000, group).attempt, 1 + minute / 5)
}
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
assert.match(first.content, /今日赛事/)
assert.match(first.content, /决赛　Alpha 2:1 Bravo/)
assert.doesNotMatch(first.content, /https:|击败/)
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
insert('gossip', '爆料：下个版本将引入新皮肤', noon)
insert('8', '普通赛事动态', noon)
assert.equal(await read(noon), null)
insert(
  'apex',
  '【AtlasCedar翻译·新加坡Major赛后复盘】apEX：我想在最高点结束自己的CS生涯',
  noon - 60000,
)
const interviewOnly = await read(noon)
assert.match(interviewOnly.content, /选手采访\n· apEX：我想在最高点结束自己的CS生涯/)
assert.doesNotMatch(interviewOnly.content, /AtlasCedar|FalleN|激烈的对决/)
insert('roster', '完美专访队长：转会后我会负责队内指挥', noon)
insert('doubt', '主教练谈夺冠传闻：下赛季会更新打法', noon)
const featured = await read(noon)
assert.match(featured.content, /选手采访\n· 完美专访队长/)
assert.doesNotMatch(featured.content, /apEX|传闻|转会动态/)
assert.equal(await claimBulletin(database, group, 'interview-only', noon, 1, featured.keys), true)
sqlite.exec("UPDATE qq_bot_delivery_log SET bulletin_state='sent'")
assert.doesNotMatch((await read(evening)).content, /完美专访队长/)
insert('rumor', '爆料：Falcons 即将签约新人', now)
insert('move', '据传 G2 或将引入新指挥', noon)
insert('older', '网传 Spirit 将下放一名选手', now - 60000)
insert('bait', '爆料：G2 转会抽奖', noon)
insert('standin', 'Alpha 调整首发阵容，Bravo 转为替补', noon)
const roster = await read(noon)
assert.match(
  roster.content,
  /转会传闻（未确认）\n· 据传 G2 或将引入新指挥\n· 爆料：Falcons 即将签约新人/,
)
assert.match(roster.content, /阵容调整\n· Alpha 调整首发阵容/)
assert.doesNotMatch(roster.content, /抽奖|皮肤|转会动态|Spirit/)
assert.doesNotMatch((await read(now))?.content ?? '', /Falcons/)
assert.doesNotMatch((await read(evening)).content, /爆料|据传/)
assert.ok(await claimBulletin(database, group, 'roster-news', noon, 1, roster.keys))
assert.match((await read(noon)).content, /网传 Spirit/)
assert.doesNotMatch((await read(noon)).content, /Falcons|据传|Alpha/)
insert('signed', 'Falcons 官宣签约新人', noon)
assert.match((await read(evening)).content, /转会动态\n· Falcons 官宣签约新人/)
insert('9', 'Major 总决赛冠军出炉', noon)
const midday = await read(noon)
assert.match(midday.content, /午报/)
assert.doesNotMatch(midday.content, /普通赛事|完整赛程|激烈的对决|群访|前瞻|爆料|FalleN/)
for (const name of [
  '欧洲',
  '亚洲',
  '北美',
  '南美',
  '非洲',
  '大洋洲',
  '东南亚',
  '中亚',
  '中东',
  '东亚',
  '西欧',
])
  insert(name, name + '战队官宣名单', noon)
assert.equal((await read(noon)).keys.filter(key => key.startsWith('title:')).length, 8)
assert.equal((await read(evening)).keys.filter(key => key.startsWith('title:')).length, 10)
const nextDay = Date.parse('2026-12-07T01:00:00+08:00')
sqlite.exec('DELETE FROM cs2_bulletin_item; DELETE FROM cs2_official_news')
await storeCs2News(
  database,
  [
    {
      ...parsed[0],
      title: 'The PGL Singapore Major Grand Finals',
      summary: 'Two teams remain and the Grand Finals…',
      publishedAt: evening - 60000,
    },
  ],
  evening,
)
const final = {
  ...fixture(21, '2026-12-06T10:45:00Z', 'finished', [1, 3]),
  league: 'PGL Major',
  series: 'Singapore 2026',
  teams: [team(1, 'Natus Vincere'), team(2, 'FURIA')],
  best_of: 5,
  finishedAt: evening - 3600000,
}
const bronze = {
  ...final,
  external_id: 22,
  teams: [team(3, 'G2 Esports'), team(4, 'THE ONE')],
  score: [2, 1],
  best_of: 3,
}
const old = {
  ...final,
  external_id: 20,
  scheduled_at: '2026-12-05T14:00:00Z',
  finishedAt: evening - 86400000 + 30000,
  teams: [team(2, 'FURIA'), team(4, 'THE ONE')],
  best_of: 3,
  score: [2, 0],
}
const running = { ...fixture(23, '2026-12-06T15:00:00Z', 'running', [1, 0]), round: 'Semi-final' }
const preview = fixture(24, new Date(nextDay + 19 * 3600000).toISOString(), 'upcoming')
const finals = [old, final, bronze, running, preview]
await saveProFixtureSnapshot(database, { syncedAt: evening - 360000, fixtures: finals })
insert('old', 'FURIA 2-0 击败 THE ONE 晋级决赛', evening - 5000)
insert('junk', 'PGL新加坡Major决赛日集锦合集', evening - 3000)
insert('bronze', 'PGL新加坡Major：G2 2-1击败The One拿下季军', evening - 60000)
insert('mvp', 'molodoy荣膺PGL新加坡Major MVP', evening - 60000)
assert.doesNotMatch((await read(evening)).content, /进行中|🥇/)
insert('title', 'FURIA夺得PGL新加坡Major冠军', evening - 60000)
await saveProFixtureSnapshot(database, { syncedAt: evening, fixtures: finals })
const compact = await read(evening)
assert.match(compact.content, /🥇 决赛　FURIA 3:1 NAVI/)
assert.match(compact.content, /🥉 季军赛　G2 2:1 THE ONE/)
assert.match(compact.content, /MVP　molodoy/)
assert.equal(compact.content.match(/新加坡/g).length, 1)
assert.match(compact.content, /进行中　Alpha 1:0 Bravo/)
assert.match(compact.content, /明日焦点/)
assert.match(compact.content, /20:00 Alpha vs Bravo/)
assert.doesNotMatch(compact.content, /集锦|Grand Finals|2:0|晋级|https:|…/)
assert.ok(compact.keys.includes('live:23:1:0'))
assert.ok(!compact.keys.includes('result:20'))
assert.equal(await claimBulletin(database, group, 'evening', evening, 1, compact.keys), true)
sqlite.exec("UPDATE qq_bot_delivery_log SET bulletin_state='sent'")
assert.equal(await read(evening), null)
const morning = now + 86400000
await saveProFixtureSnapshot(database, {
  syncedAt: morning,
  fixtures: [
    ...finals.filter(row => row !== running),
    { ...running, status: 'finished', score: [2, 1], finishedAt: nextDay },
  ],
})
const overnight = await read(morning)
assert.match(overnight.content, /半决赛　Alpha 2:1 Bravo/)
assert.doesNotMatch(overnight.content, /MVP|明日|NAVI|FURIA|进行中/)
for (let i = 0; i < 12; i++)
  insert(
    'brief' + i,
    '第' + i + '组公布下一阶段职业联赛小组赛参赛名单以及资格赛相关详细安排',
    morning - i,
  )
const dense = await read(morning)
assert.ok([...dense.content].length <= 420)
assert.ok(dense.keys.some(k => k.startsWith('brief')))
const many = Array.from({ length: 12 }, (_, i) => ({
  ...final,
  external_id: 40 + i,
  round: 'Grand Final',
  league: 'Championship League ' + i,
  series: 'Winter 2026',
  finishedAt: nextDay,
  teams: [team(100 + i, 'Very Long Team Name ' + i), team(150 + i, 'Another Team ' + i)],
}))
await saveProFixtureSnapshot(database, { syncedAt: morning + 1, fixtures: many })
const capped = await read(morning)
assert.ok([...capped.content].length <= 420)
assert.ok(capped.keys.filter(key => key.startsWith('result:')).length >= 2)
assert.ok(capped.keys.filter(key => key.startsWith('result:')).length < 8)
assert.doesNotMatch(capped.content, /…/)

sqlite.close()
console.log('CS2 bulletin storage, ranking, windows and delivery claims passed')
