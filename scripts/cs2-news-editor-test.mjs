import assert from 'node:assert/strict'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'
import { composeBulletin } from '../lib/cs2-bulletin.ts'
import { articleId } from '../lib/cs2-news-events.ts'
import { previewIngest } from '../lib/cs2-news-preview.ts'
import { claimBulletin, readBulletin } from '../lib/qq-bulletin.ts'
import { handleCs2NewsIngest } from '../lib/cs2-news-ingest.ts'

const now = Date.parse('2026-12-29T13:55:00+08:00')
const group = 'official'
const sqlite = await createMigratedDatabase()
const database = d1Adapter(sqlite)
const token = crypto.randomUUID()
const options = { database, group, token, now, links: false }
const base = 'https://cn.nbtesportsclub.online/api/cs2-news/ingest'
const post = (path, stories, secret, scheduledAt) =>
  new Request(base + path, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
    body: JSON.stringify({ stories, scheduledAt }),
  })
const preview = (stories, slot) =>
  previewIngest(post('/preview?slot=' + slot, stories, token), options)
const story = {
  key: 'muse:2026-12-29:void-upper',
  time: now - 60000,
  title: '5star 2-0横扫LVG晋级VOID总决赛',
  url: 'https://bbs.hupu.com/645004199.html?share=1',
  summary: '两图比分为13-10、13-7，LVG落入败者组决赛。',
  imageUrl: 'https://i1.hoopchina.com.cn/newsPost/photo.png',
  event: 'void-2026-upper-final',
  credibility: 'reported',
}
const duplicate = {
  ...story,
  key: 'muse:2026-12-29:other',
  url: 'https://bbs.hupu.com/645004199.html',
  title: 'VOID胜者组赛果公布',
  time: now - 120000,
  event: 'other-name',
}
assert.equal((await previewIngest(post('/preview?slot=noon', [story], 'bad'), options)).status, 401)
assert.equal((await preview([story], 'flash')).status, 400)
for (const wrong of [{ credibility: 'definite' }, { url: 'https://a:b@example.org/x' }]) {
  assert.equal((await preview([{ ...story, ...wrong }], 'noon')).status, 400)
}
assert.equal((await preview([story, story], 'noon')).status, 400)
const before = sqlite.prepare('select total_changes() AS n').get().n
const result = await preview([story, duplicate], 'noon')
assert.equal(result.headers.get('cache-control'), 'no-store')
const report = await result.json()
assert.equal(report.saved, 0)
assert.equal(report.scheduledAt, now + 300000)
assert.deepEqual(
  report.items.map(i => i.status),
  ['selected', 'merged'],
)
assert.equal(report.items[0].imageAccepted, true)
assert.equal(sqlite.prepare('select total_changes() AS n').get().n, before)
const accepted = await handleCs2NewsIngest(post('', [story, duplicate], token), options)
assert.deepEqual(await accepted.json(), { saved: 2 })
const brief = await readBulletin(database, group, 'noon', now + 300000, false)
assert.match(brief.content, /LVG落入败者组决赛/)
assert.doesNotMatch(brief.content, /赛果公布/)
assert.equal(brief.sources[0].imageUrl, story.imageUrl)
assert.ok(await claimBulletin(database, group, 'daily', now, 1, brief.keys))
assert.equal(
  (
    await (
      await preview(
        [{ ...duplicate, key: 'muse:third', url: 'https://www.hltv.org/news/55555/third' }],
        'evening',
      )
    ).json()
  ).items[0].status,
  'duplicate',
)
assert.equal(await readBulletin(database, group, 'evening', now + 3600000, false), null)
assert.equal(
  articleId('https://news.wmpvp.com/news.html?gameTypeStr=2&id=307700'),
  'perfect:307700',
)
assert.equal(
  articleId('https://store.steampowered.com/news/app/730/view/123?l=schinese'),
  'valve:123',
)
assert.equal(articleId('https://store.steampowered.com/news/app/731/view/123'), undefined)
assert.equal(articleId('https://www.hltv.org.example.com/news/1/foo'), undefined)
const edition = (slot, items, history = []) =>
  composeBulletin({
    stories: items.map(item => ({ ...item, source: 'muse' })),
    history,
    now,
    slot,
    syncedAt: null,
    links: false,
    editor: null,
    fixtures: [],
  })
const official = {
  ...story,
  title: 'Falcons官宣签约NiKo',
  event: 'niko-falcons',
  url: 'https://www.hltv.org/news/40000/transfer',
  summary: '他将随队参加下一站比赛。',
  credibility: 'official',
}
const recap = await edition('noon', [
  {
    ...story,
    summary:
      'VOID大师赛胜者组决赛，5star以13-10、13-7击败Lynn Vision直通总决赛，LVG落入败者组决赛。',
  },
])
assert.match(recap.content, /小分 13-10、13-7，LVG落入败者组决赛/)
assert.ok(await edition('flash', [official]))
for (const override of [
  { credibility: 'reported' },
  { credibility: 'rumor' },
  { credibility: undefined },
  { summary: '据悉仍在接触，尚未确认。' },
  { url: story.url },
  { event: undefined },
]) {
  assert.equal(await edition('flash', [{ ...official, ...override }]), null)
}
const speculation = { ...official, credibility: 'rumor', title: '据传NiKo将加盟Falcons' }
const rumors = await edition('noon', [
  speculation,
  { ...speculation, key: 'muse:other', title: '爆料：Falcons计划签约NiKo', url: story.url },
])
assert.equal(rumors.content.match(/NiKo/g).length, 1)
assert.match(rumors.content, /未确认/)
assert.equal(await edition('noon', [speculation], rumors.keys), null)
assert.ok(await edition('flash', [official], rumors.keys))
assert.doesNotMatch((await edition('noon', [speculation, official])).content, /未确认/)
assert.doesNotMatch(
  (await edition('noon', [{ ...story, summary: '请点击 https://example.org' }])).content,
  /点击|https/,
)
assert.ok(await edition('noon', [{ ...story, title: 'TYLOO新赛季战术解析' }]))
const lead = {
  ...story,
  key: 'muse:lvg',
  title: 'LVG调整阵容',
  section: 'roster',
  url: 'https://www.hltv.org/news/50001/team',
  summary: '新阵容将在下个赛季亮相。',
  event: 'lvg-roster',
  time: now - 3600000,
}
const second = {
  ...story,
  key: 'muse:tyloo',
  title: '天禄晋级决赛',
  section: 'news',
  url: 'https://www.hltv.org/news/50002/final',
  summary: '决赛对手将在另一场半决赛结束后确定。',
  event: 'tyloo-final',
}
const third = {
  ...story,
  key: 'muse:rules',
  title: '赛事方公布参赛规则',
  section: 'news',
  url: 'https://www.hltv.org/news/50003/rules',
  summary: '每支参赛队必须保留三名原首发。',
  event: 'rules',
  time: now,
}
const submit = (stories, at) => handleCs2NewsIngest(post('', stories, token, at), options)
for (const item of [
  { section: 'unknown' },
  { event: undefined },
  { summary: '' },
  { credibility: undefined },
  { title: '点击加群了解赛事规则' },
]) {
  assert.equal((await preview([{ ...lead, ...item }], 'noon')).status, 400)
}
assert.equal((await submit([lead], undefined)).status, 400)
assert.equal((await submit([lead], now)).status, 400)
assert.equal((await submit([lead], now - 5 * 3600000 + 300000)).status, 400)
assert.equal((await submit([lead, second, story], now + 300000)).status, 400)
sqlite
  .prepare('INSERT INTO cs2_bulletin_item(item_key,published_at,payload) VALUES (?,?,?)')
  .run(
    'perfect:99',
    now,
    JSON.stringify({ key: 'perfect:99', source: 'perfect', title: '其他队伍夺冠', time: now }),
  )
const edited = [lead, second, third]
const draft = await (await preview(edited, 'noon')).json()
assert.deepEqual(
  draft.items.map(item => item.status),
  ['selected', 'selected', 'selected'],
)
assert.match(draft.content, /阵容调整[^]*LVG调整阵容[^]*今日要闻[^]*天禄晋级决赛[^]*参赛规则/)
assert.doesNotMatch(draft.content, /其他队伍/)
assert.equal((await submit(edited, draft.scheduledAt)).status, 200)
const current = await readBulletin(database, group, 'noon', draft.scheduledAt, false)
assert.equal(current.content, draft.content)
assert.equal(
  (
    await readBulletin(
      database,
      group,
      'noon',
      draft.scheduledAt + 300000,
      false,
      draft.scheduledAt,
    )
  ).content,
  draft.content,
)
const next = await readBulletin(database, group, 'evening', draft.scheduledAt + 3600000, false)
assert.match(next.content, /其他队伍夺冠/)
assert.doesNotMatch(next.content, /LVG|天禄|规则/)
const revision = await (await preview([third, lead], 'noon')).json()
assert.match(revision.content, /参赛规则[^]*阵容调整/)
assert.doesNotMatch(revision.content, /天禄/)
assert.equal((await submit([third, lead], revision.scheduledAt)).status, 200)
const revised = await readBulletin(database, group, 'noon', revision.scheduledAt, false)
assert.equal(revised.content, revision.content)
assert.ok(await claimBulletin(database, group, 'revised', draft.scheduledAt, 1, revised.keys))
assert.match(
  (await readBulletin(database, group, 'noon', draft.scheduledAt, false)).content,
  /其他队伍夺冠/,
)
const midnight = Date.parse('2026-12-30T00:02:00+08:00')
const evening = await (
  await previewIngest(post('/preview?slot=evening', [second], token), { ...options, now: midnight })
).json()
assert.equal(evening.scheduledAt, midnight - 180000)
assert.match(evening.content, /12月29日[^]*天禄晋级决赛/)
const uncertain = {
  ...speculation,
  key: 'muse:uncertain',
  section: 'news',
  event: 'other-rumor',
  url: 'https://www.hltv.org/news/50005/rumor',
}
assert.match((await (await preview([uncertain], 'noon')).json()).content, /转会传闻（未确认）/)
assert.doesNotMatch((await (await preview([uncertain], 'evening')).json()).content, /NiKo/)
const { storyKeys } = await import('../lib/cs2-bulletin-stories.ts')
const { expandHistory } = await import('../lib/cs2-news-events.ts')
const { fixtureCandidates } = await import('../lib/cs2-bulletin-fixtures.ts')
const tagged = { ...story, source: 'muse', event: 'result:123' }
assert.ok(storyKeys(tagged).includes('result:123'))
assert.ok(expandHistory(['event:result:123']).includes('result:123'))
for (const event of ['preview:123', 'live:123', 'result:123:mvp', 'result:1234'])
  assert.ok(!storyKeys({ ...tagged, event }).includes('result:123'))
const rematches = [122, 123].map(external_id => ({
  external_id,
  league: 'VOID',
  series: 'Masters',
  tournament: 'Upper bracket final',
  scheduled_at: new Date(now - 7200000).toISOString(),
  teams: [{ name: '5star' }, { name: 'Lynn Vision' }],
  score: [2, 0],
  status: 'finished',
  finishedAt: now - 120000,
}))
const { rows } = fixtureCandidates(rematches, [tagged], now, 'evening', now)
assert.deepEqual(
  rows.map(row => row.keys.includes(tagged.key)),
  [false, true],
)
assert.equal(await edition('evening', [tagged], ['result:123']), null)
const negotiation = await edition('noon', [
  { ...official, title: 'NiKo接洽Falcons，双方商谈转会', credibility: 'reported' },
])
assert.match(negotiation.content, /未确认/)
assert.ok(await edition('evening', [official], negotiation.keys))
const signed = await edition('evening', [
  { ...official, title: 'Falcons官宣签约NiKo，接替主狙位置' },
])
assert.ok(signed.keys.includes('signed:falcons:niko'))
const moved = { ...official, key: 'muse:moved', event: 'move:NiKo:G2:Falcons', url: story.url }
assert.ok(
  storyKeys({ ...moved, source: 'muse', title: '官宣新阵容' }).includes('signed:falcons:niko'),
)
assert.equal(
  await edition('evening', [{ ...moved, title: 'NiKo正式加盟Falcons' }], signed.keys),
  null,
)
assert.ok(!expandHistory(['unconfirmed:move:niko:g2:falcons']).includes('signed:falcons:niko'))
sqlite.close()
console.log('Muse preview, shared history, editorial details and flash eligibility passed')
