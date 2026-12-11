import assert from 'node:assert/strict'
import { saveProFixtureSnapshot } from '../lib/pro-fixtures.ts'
import { closedProOdds, proStardustBoard } from '../lib/pro-stardust.ts'
import { syncPinnacleStardust } from '../lib/pro-stardust-pinnacle.ts'
import { requestQqClub } from './qq-club-service-fixture.mjs'

export async function assertStardustPickCard({
  env,
  db,
  database,
  fixture,
  now,
  png,
  clubPost,
  group,
  member,
}) {
  database.exec('SAVEPOINT qq_stardust_card')
  try {
    env.QQ_CLUB_SERVICE_CALL = true
    const club = (accept, kind = 'pro_stardust_list') =>
      requestQqClub(clubPost, { action: 'command', group, member, command: { kind } }, accept)
    database.prepare('UPDATE pro_stardust_match SET closes_at = ?').run(now - 10_000)
    assert.equal(await (await club('image/png')).text(), '暂时没有开放星尘竞猜的职业赛。')

    const insert = database.prepare(`
      INSERT INTO pro_stardust_match (
        id, event_id, event, team_a_id, team_b_id, team_a, team_b, best_of, closes_at, pandascore_id
      ) VALUES (?, '309', '本地赛事名称', '2', '1', 'Bravo', 'A & B', 3, ?, ?)
    `)
    const pandaIds = [fixture.external_id, fixture.external_id + 20, ...Array(7).fill(null)]
    for (const [i, pandaId] of pandaIds.entries()) {
      const closesAt = now + (i + 1) * 60_000
      insert.run(9801 + i, closesAt, pandaId)
      database
        .prepare('INSERT INTO pro_stardust_odds VALUES (?, 1685, 2250, ?, ?)')
        .run(9801 + i, closesAt, closesAt)
    }
    await saveProFixtureSnapshot(db, {
      syncedAt: now + 1,
      fixtures: [
        {
          ...fixture,
          scheduled_at: new Date(now + 60_000).toISOString(),
          status: 'upcoming',
          score: null,
        },
        {
          ...fixture,
          external_id: fixture.external_id + 10,
          teams: [
            fixture.teams[0],
            {
              ...fixture.teams[1],
              image_url: 'https://cdn-api.pandascore.co/images/team/image/2/logo.png',
            },
          ],
        },
      ],
    })

    env.BROWSER = { quickAction: () => new Response(null, { status: 503 }) }
    const fallback = await (await club('image/png')).text()
    assert.match(fallback, /#9801 A Bravo 1\.685 倍 vs B A & B 2\.25 倍/)
    assert.match(fallback, /\/星尘竞猜 9801 A 50/)
    assert.match(fallback, /更多场次 https?:\/\/.*\/pro-matches\/picks/)
    assert.match(fallback, /#9808/)
    assert.doesNotMatch(fallback, /#9809/)

    let renders = 0
    env.BROWSER = {
      quickAction(action, { html, screenshotOptions }) {
        renders++
        assert.equal(action, 'screenshot')
        assert.equal(screenshotOptions.fullPage, true)
        assert.match(html, /<h1>职业赛星尘竞猜<\/h1>/)
        assert.match(html, /截止时间 · 北京时间/)
        assert.equal(html.match(/<span>可竞猜<\/span>/g)?.length, 8)
        assert.match(html, /PGL 新加坡 Major 2026 · 淘汰赛/)
        const first = html.match(/<div class="match pick">[\s\S]*?<\/section>/)?.[0]
        assert.match(
          first,
          /\/api\/pro-fixtures\/logos\/2\/[a-f0-9]{16}[^\n]*<small>A 队 · 1\.685 倍<\/small><strong>Bravo<\/strong>/,
        )
        assert.match(
          first,
          /\/api\/pro-fixtures\/logos\/1\/[a-f0-9]{16}[^\n]*<small>B 队 · 2\.25 倍<\/small><strong>A &amp; B<\/strong>/,
        )
        assert.match(first, /#9801/)
        assert.equal(html.match(/\/api\/pro-fixtures\/logos\/2\/[a-f0-9]{16}/g)?.length, 2)
        assert.equal(html.match(/\/api\/pro-fixtures\/logos\/1\/[a-f0-9]{16}/g)?.length, 2)
        assert.match(html, /\/星尘竞猜 9801 A 50/)
        assert.match(html, /Pinnacle 赛前赔率 · 提交时锁定/)
        assert.match(html, /最近 8 场 · 更多见官网/)
        assert.equal(html.match(/class="match pick"/g)?.length, 8)
        assert.match(html, /#9808/)
        assert.doesNotMatch(html, /#9809/)
        return new Response(Buffer.from(png, 'base64'), {
          headers: { 'content-type': 'image/png' },
        })
      },
    }
    const bridgeText = await club('*/*')
    assert.equal(await bridgeText.text(), fallback)
    const bridgeImage = await club('image/png')
    assert.equal(bridgeImage.headers.get('content-type'), 'image/png')
    assert.equal(Buffer.from(await bridgeImage.arrayBuffer()).toString('base64'), png)
    assert.equal(renders, 1)
    env.BROWSER = {
      quickAction(_, { html }) {
        assert.match(html, /<h1>赛事竞猜榜<\/h1>/)
        assert.match(html, /暂无已结算的职业赛胜负竞猜/)
        return new Response(Buffer.from(png, 'base64'), {
          headers: { 'content-type': 'image/png' },
        })
      },
    }
    const accuracy = await club('image/png', 'pro_stardust_accuracy')
    assert.equal(accuracy.headers.get('content-type'), 'image/png')
    assert.equal(Buffer.from(await accuracy.arrayBuffer()).toString('base64'), png)
    const inSavepoint = {
      ...db,
      batch: statements => Promise.all(statements.map(statement => statement.run())),
    }
    await syncPinnacleStardust(inSavepoint, 'fixture-key', now, async () =>
      Response.json({ events: [] }),
    )
    assert.equal((await proStardustBoard(db, 9801, null, now)).match.oddsA, null)
    const upcoming = {
      ...fixture,
      status: 'upcoming',
      scheduled_at: new Date(now + 60_000).toISOString(),
    }
    assert.equal((await closedProOdds(db, [upcoming], now)).size, 0)
    const closed = await closedProOdds(db, [upcoming], now + 60_000)
    assert.deepEqual(closed.get(fixture.external_id), [2250, 1685])
  } finally {
    delete env.QQ_CLUB_SERVICE_CALL
    database.exec('ROLLBACK TO qq_stardust_card; RELEASE qq_stardust_card')
  }
}
