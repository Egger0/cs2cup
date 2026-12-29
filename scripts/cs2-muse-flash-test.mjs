import assert from 'node:assert/strict'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'
import { saveProFixtureSnapshot } from '../lib/pro-fixtures.ts'
import { previewIngest } from '../lib/cs2-news-preview.ts'
import { claimFlash, submitFlash } from '../lib/cs2-news-flash.ts'
import { handleCs2NewsIngest } from '../lib/cs2-news-ingest.ts'
import { bulletinAttempt, claimBulletin, claimEdition, readBulletin } from '../lib/qq-bulletin.ts'

const sqlite = await createMigratedDatabase()
const database = d1Adapter(sqlite)
const token = crypto.randomUUID()
const group = 'isolated'
const noon = Date.parse('2026-12-30T14:00:00+08:00')
const now = noon - 61000
const options = { database, token, group, links: false, now }
const story = {
  key: 'muse:flash:falcons-niko',
  time: now - 60000,
  event: 'move:niko:g2:falcons',
  section: 'transfer',
  title: 'Falcons官宣签约NiKo',
  summary: '他将随队参加下一站比赛。',
  credibility: 'official',
  url: 'https://www.hltv.org/news/40000/transfer',
  imageUrl: 'https://img-cdn.hltv.org/photo.jpg',
}
const update = {
  ...story,
  key: 'muse:major-update',
  event: 'cs2:season:4',
  section: 'update',
  title: 'CS2新赛季正式上线',
  summary: '新增两张地图并调整了比赛规则。',
  url: 'https://store.steampowered.com/news/app/730/view/99999',
}
const title = {
  ...story,
  key: 'muse:champions',
  event: 'iem-cologne-2026-final',
  section: 'news',
  title: 'Vitality夺得IEM科隆站冠军',
  summary: '决赛三比一击败对手，首次捧杯。',
  url: 'https://pro.eslgaming.com/tour/iem/cologne-2026/champion',
}
const base = 'https://cn.nbtesportsclub.online/api/cs2-news/ingest'
const post = (route, body, secret) =>
  new Request(base + route, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + secret },
    body: JSON.stringify(body),
  })
const preview = async item =>
  (await previewIngest(post('/preview?slot=flash', { stories: [item] }, token), options)).json()
const submit = item => submitFlash(post('/flash', { stories: [item] }, token), options)
const changes = () => sqlite.prepare('select total_changes() as n').get().n
const reset = () => sqlite.exec('DELETE FROM qq_bot_delivery_log;DELETE FROM cs2_bulletin_item')
const before = changes()
for (const route of ['/preview?slot=flash', '/flash']) {
  const handler = route === '/flash' ? submitFlash : previewIngest
  assert.equal((await handler(post(route, { stories: [story] }, 'bad'), options)).status, 401)
  for (const body of [
    { stories: [story, update] },
    { stories: [story], scheduledAt: noon },
    { stories: [{ ...story, section: undefined }] },
    { stories: [{ ...story, event: undefined }] },
    { stories: [{ ...story, title: '签约，点击 https://example.org' }] },
  ])
    assert.equal((await handler(post(route, body, token), options)).status, 400)
}
assert.equal((await submit(story)).status, 503)
assert.equal(
  (await handleCs2NewsIngest(post('', { stories: [story] }, token), options)).status,
  400,
)
for (const item of [story, update, title]) {
  const result = await preview(item)
  assert.equal(result.status, 'ready')
  assert.equal(result.imageAccepted, true)
  assert.equal(result.saved, 0)
  assert.equal(
    result.content,
    '⚡ CS2 快讯｜13:58\n' + item.title + '\n' + item.summary.slice(0, -1),
  )
}
for (const [overrides, status] of [
  [{ time: now - 2700000 }, 'stale'],
  [{ time: now + 1 }, 'stale'],
  [{ title: '据传Falcons官宣签约NiKo' }, 'ineligible'],
  [{ credibility: 'reported' }, 'ineligible'],
  [{ credibility: 'rumor' }, 'ineligible'],
  [{ url: 'https://navi.gg.evil.example/news/1' }, 'ineligible'],
  [{ title: 'HLTV Top20 第14名公布' }, 'ineligible'],
  [{ summary: '尚未确认转会是否成功。' }, 'ineligible'],
  [{ summary: '明日开始迎接新赛季。' }, 'invalid_summary'],
  [{ summary: '前往 https://example.org 查看。' }, 'invalid_summary'],
  [{ ...update, title: 'CS2小补丁上线' }, 'ineligible'],
  [{ ...update, url: story.url }, 'ineligible'],
  [{ title: 'NAVI宣布并未签约NiKo' }, 'ineligible'],
  [{ title: 'Falcons宣布取消签约NiKo' }, 'ineligible'],
  [{ title: 'Falcons官宣签约赞助商' }, 'ineligible'],
  [{ ...update, title: 'CS2重大更新预告' }, 'ineligible'],
  [{ ...update, title: 'CS2新赛季推迟上线' }, 'ineligible'],
  [{ ...title, title: 'NAVI夺得IEM科隆冠军的概率分析' }, 'ineligible'],
  [{ ...title, title: 'NAVI夺得IEM资格赛冠军' }, 'ineligible'],
]) {
  const item = { ...story, ...overrides }
  assert.equal((await preview(item)).status, status)
  assert.equal((await (await submit(item)).json()).status, status)
}
assert.equal(
  (await preview({ ...story, imageUrl: 'https://invalid.example/logo.png' })).imageAccepted,
  false,
)
assert.equal(changes(), before)
const daily = {
  ...story,
  key: 'muse:daily:signing',
  title: 'NiKo正式加盟Falcons',
  url: 'https://navi.gg/news/transfer-update',
  event: 'niko-falcons',
}
const ingest = async items =>
  handleCs2NewsIngest(post('', { stories: items, scheduledAt: noon }, token), options)
assert.equal((await ingest([daily, update])).status, 200)
assert.equal(await readBulletin(database, group, 'flash', noon, false), null)
const issue = bulletinAttempt(noon, group)
const draft = await readBulletin(database, group, 'noon', noon, false)
assert.match(draft.content, /NiKo/)
assert.match(draft.content, /新赛季/)
assert.equal((await preview(story)).status, 'ready')
const claim = item => claimFlash(post('/flash', { stories: [item] }, token), options)
const claims = await Promise.all([claim(story), claim(story)])
assert.equal(claims.filter(outcome => outcome instanceof Response).length, 1)
const reserved = claims.find(outcome => !(outcome instanceof Response))
assert.equal(reserved.scheduled.time, now)
assert.ok(reserved.decision.keys.includes('signed:falcons:niko'))
assert.equal(await claimBulletin(database, group, issue.key, noon, 1, draft.keys), false)
const rest = await claimEdition(database, group, issue, false)
assert.match(rest.content, /新赛季/)
assert.doesNotMatch(rest.content, /NiKo/)
assert.equal((await preview(daily)).status, 'duplicate')
assert.equal((await preview(title)).status, 'rate_limited')
assert.equal((await (await submit(title)).json()).status, 'rate_limited')
reset()
await ingest([daily])
assert.ok(await claimEdition(database, group, issue, false))
assert.equal((await preview(story)).status, 'duplicate')
assert.equal((await (await submit(story)).json()).status, 'duplicate')
assert.equal(sqlite.prepare('select count(*) n from qq_bot_delivery_log').get().n, 1)
reset()
const similarUpdate = {
  ...update,
  key: 'muse:update:next',
  title: 'CS2全新赛季正式上线并加入两张地图',
  event: 'official:season',
  url: 'https://www.counter-strike.net/news/updates/12345',
}
await ingest([similarUpdate])
const beforeFlash = await readBulletin(database, group, 'noon', noon, false)
const reservedUpdate = await claim({ ...update, title: 'CS2全新赛季正式上线并加入两张新地图' })
assert.ok(reservedUpdate.decision.keys.includes(similarUpdate.key))
assert.equal(await claimBulletin(database, group, issue.key, noon, 1, beforeFlash.keys), false)
reset()
for (const hours of [5, 3, 1]) {
  assert.ok(
    await claimBulletin(database, group, 'flash:' + hours, now - hours * 3600000, 1, [
      'other:' + hours,
    ]),
  )
  assert.equal((await preview(title)).status, hours === 1 ? 'rate_limited' : 'ready')
}
reset()
const snapshot = {
  syncedAt: now,
  fixtures: [
    {
      external_id: 123,
      tier: 's',
      league: 'IEM',
      series: 'Cologne 2026',
      tournament: 'Grand Final',
      scheduled_at: new Date(now - 2 * 3600000).toISOString(),
      finishedAt: now - 90000,
      best_of: 5,
      teams: [
        { id: 1, name: 'Vitality' },
        { id: 2, name: 'NAVI' },
      ],
      score: [3, 1],
      status: 'finished',
    },
  ],
}
await saveProFixtureSnapshot(database, snapshot)
assert.equal((await preview({ ...story, event: 'result:123' })).status, 'ineligible')
assert.equal(
  (await preview({ ...title, event: 'result:123', title: 'NAVI夺得IEM科隆冠军' })).status,
  'ineligible',
)
assert.equal((await preview({ ...title, event: 'result:123' })).status, 'ready')
await saveProFixtureSnapshot(database, {
  syncedAt: now + 1,
  fixtures: [{ ...snapshot.fixtures[0], round: 'Semi-Final', tournament: 'Semi-Final' }],
})
assert.equal((await preview({ ...title, event: 'result:123' })).status, 'ineligible')
assert.ok(await claimBulletin(database, group, 'daily:final', now - 1000, 1, ['result:123']))
assert.equal((await preview({ ...title, event: 'result:123' })).status, 'duplicate')
sqlite.close()
console.log(
  'Muse immediate alerts, authenticated preview, cross-edition conflict recovery and limits passed',
)
