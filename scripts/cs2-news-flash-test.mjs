import assert from 'node:assert/strict'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'
import {
  readBulletin,
  claimBulletin,
  flashAttempt,
  bulletinAttempt,
  dispatchBulletin,
} from '../lib/qq-bulletin.ts'
import { parseIngestPayload, saveIngestedStories } from '../lib/cs2-news-ingest.ts'
import { newsImageUrl, bulletinImage } from '../lib/cs2-news-images.ts'
import { parseCs2News, storeCs2News } from '../lib/cs2-news.ts'
import { saveProFixtureSnapshot } from '../lib/pro-fixtures.ts'

const sqlite = await createMigratedDatabase()
const db = d1Adapter(sqlite)
const now = Date.parse('2026-12-29T14:00:00+08:00')
const hour = 3600000
const group = 'official'
const read = (slot, time) => readBulletin(db, group, slot, time, false)
const save = (key, title, time) => saveIngestedStories(db, [{ key, title, time, source: 'muse' }])
const clear = () =>
  sqlite.exec(
    'DELETE FROM cs2_bulletin_item;DELETE FROM cs2_official_news;DELETE FROM qq_bot_delivery_log',
  )
assert.equal(flashAttempt(now, group), null)
assert.equal(flashAttempt(now + 15 * 60000, group), null)
assert.equal(flashAttempt(now + 10 * hour, group), null)
assert.equal(flashAttempt(now + hour, group).slot, 'flash')
for (const delay of [0, 5, 10])
  await dispatchBulletin(db, null, group, bulletinAttempt(now + delay * 60000, group), false)
assert.deepEqual(
  { ...sqlite.prepare('SELECT bulletin_state,bulletin_attempt FROM qq_bot_delivery_log').get() },
  { bulletin_state: 'empty', bulletin_attempt: 3 },
)
clear()
await save('score', 'VOID大师赛5star 2-0胜Morningstar', now - hour)
assert.match((await read('noon', now)).content, /5star/)
assert.equal(await read('flash', now), null)
await save('rank', 'HLTV年度排行榜公布！2026职业选手排名TOP 15：NiKo', now)
await save('rank2', 'HLTV宣布NiKo位列Top20第15', now)
const brief = await read('noon', now)
assert.equal(brief.content.match(/NiKo/g).length, 1)
assert.ok(await claimBulletin(db, group, 'edition', now, 1, brief.keys))
assert.doesNotMatch((await read('evening', now + hour)).content, /NiKo/)
await save('invite', 'PGL公布罗兹站战队邀请名单', now)
const pgl = await read('noon', now)
assert.ok(await claimBulletin(db, group, 'daily', now, 1, pgl.keys))
await save('invite2', 'PGL宣布罗兹站14队 Spirit等缺席', now)
assert.doesNotMatch((await read('evening', now + hour)).content, /PGL/)
clear()
await save('old', 'HLTV排名更新：Vitality回归前三', now - 26 * hour)
assert.match((await read('noon', now)).content, /12-28/)
assert.equal(await read('evening', now + 23 * hour), null)
await save('rumor', '据传Falcons即将签约新人', now)
await save('bait', 'Falcons否认官宣签约新人', now)
assert.equal(await read('flash', now), null)
clear()
await saveIngestedStories(db, [
  {
    key: 'confirmed',
    title: 'Falcons官宣签约NiKo',
    time: now,
    source: 'muse',
    url: 'https://www.hltv.org/news/40000/transfer',
    summary: '俱乐部公布了下一阶段正式阵容。',
    credibility: 'official',
    event: 'falcons-niko',
  },
])
assert.equal(await read('flash', now + hour), null)
const flash = await read('flash', now)
assert.match(flash.content, /快讯.*\n.*NiKo/)
assert.ok(await claimBulletin(db, group, 'flash:1', now, 1, flash.keys))
assert.equal(await claimBulletin(db, group, 'daily', now, 1, flash.keys), false)
await save('other', 'NiKo正式加盟Falcons', now)
assert.equal(await read('evening', now + hour), null)
for (const [i, allowed] of [
  [0.5, false],
  [1, true],
  [2, true],
  [4, false],
])
  assert.equal(
    await claimBulletin(db, group, 'flash:' + String(i + 1), now + i * hour, 1, ['event' + i]),
    allowed,
  )
clear()
const imageUrl = 'https://clan.fastly.steamstatic.com/images/3381077/news.png'
assert.equal(newsImageUrl('https://cdn.wmpvp.com.example.org/file.png'), undefined)
assert.equal(await bulletinImage([]), undefined)
const story = {
  key: 'muse:img',
  title: 'NAVI官宣签约新人',
  time: now,
  url: 'https://www.hltv.org/news/123/player',
  imageUrl,
}
assert.equal(parseIngestPayload({ stories: [story] }, now).stories[0].imageUrl, imageUrl)
const data = parseCs2News(
  '<item><link>https://store.steampowered.com/news/app/730/view/123</link><title>CS2重大更新上线</title><description>&lt;img src=&quot;' +
    imageUrl +
    '&quot;&gt;</description><pubDate>' +
    new Date(now).toUTCString() +
    '</pubDate></item>',
)
await storeCs2News(db, data, now)
assert.equal((await read('flash', now)).sources[0].imageUrl, imageUrl)
clear()
await saveProFixtureSnapshot(db, {
  syncedAt: now,
  fixtures: [
    {
      external_id: 1,
      tier: 's',
      league: 'IEM',
      series: 'Cologne 2026',
      tournament: 'Grand Final',
      scheduled_at: new Date(now - 2 * hour).toISOString(),
      finishedAt: now - 60000,
      best_of: 3,
      teams: [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ],
      status: 'finished',
      score: [2, 1],
    },
  ],
})
const final = await read('flash', now)
assert.match(final.content, /决赛.*Alpha 2:1 Bravo/)
assert.ok(await claimBulletin(db, group, 'flash:final', now, 1, final.keys))
assert.equal(await read('evening', now + hour), null)
await save('delayed-title', 'Alpha夺得IEM科隆站冠军', now + 60000)
assert.equal(await read('flash', now + 300000), null)
assert.equal(await read('evening', now + hour), null)
sqlite.close()
console.log(
  'CS2 source images, fallback, flash limits, concurrent claims and event deduplication passed',
)
