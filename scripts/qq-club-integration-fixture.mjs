import assert from 'node:assert/strict'
import {
  assertQqChatActivity,
  assertQqClubService,
  requestQqClub,
} from './qq-club-service-fixture.mjs'
import { siteDayKey } from '../lib/datetime.ts'
import { saveProFixtureSnapshot } from '../lib/pro-fixtures.ts'
import { assertStardustPickCard } from './qq-stardust-card-fixture.mjs'
import { assertTodaySupporters } from './qq-today-supporters-fixture.mjs'

export async function assertQqClubIntegration({ db, database, group, member }) {
  const { POST: clubPost } = await import('../app/api/qq/club-service/route.ts')
  const env = { QQ_BOT_ALLOWED_GROUP_OPEN_ID: group }
  globalThis.qqFixture = { env, db }
  const club = (data, accept) => requestQqClub(clubPost, { group, member, ...data }, accept)
  const command = async (kind, params = {}) =>
    (await club({ action: 'command', command: { kind, ...params } })).text()
  try {
    await assertQqClubService({ clubPost, env, group, member })
    env.QQ_CLUB_SERVICE_CALL = true
    const odds = await command('stardust_spin_odds')
    assert.match(odds, /888 ｜ 1% ｜ 175 星尘/)
    assert.match(odds, /未连线 ｜ 50% ｜ 0 星尘/)
    assert.equal(odds.match(/%/g).length, 6)
    assert.match(await command('stardust_spin', { messageId: 'test-spin' }), /请先发送/)
    assert.equal(
      (await club({ action: 'command', command: { kind: 'stardust_spin' } })).status,
      400,
    )
    for (const kind of ['check_in', 'lucky_check_in', 'stardust', 'unbind']) {
      assert.match(await command(kind), /请先发送/)
    }
    assert.match(
      await command('pro_stardust_pick', { matchId: 240, stake: 11, winnerSide: 'A' }),
      /请先发送/,
    )
    assert.match(await command('bind', { username: 'no-such-username' }), /该用户名未注册/)
    assert.match(await command('bind', { username: 'Reviewer.User' }), /绑定成功/)
    assert.match(await command('bind', { username: 'Reviewer.User' }), /这个 QQ 已绑定/)
    await assertQqChatActivity({ clubPost, env, group, member })
    env.QQ_CLUB_SERVICE_CALL = true
    assert.match(await command('check_in'), /签到成功/)
    assert.match(await command('lucky_check_in'), /随机签到成功|今天已经签到/)
    assert.match(await command('stardust'), /我的星尘/)
    assert.doesNotMatch(
      await command('pro_stardust_pick', { matchId: 240, stake: 11, winnerSide: 'A' }),
      /请先发送/,
    )
    const spin = () => command('stardust_spin', { messageId: 'same-message' })
    const reply = await spin()
    assert.match(
      reply,
      /🎰 星尘老虎机\n. ｜ . ｜ .\n消耗 10，获得 \d+ 星尘\n净变化 [+-]\d+，余额 \d+ 星尘/,
    )
    assert.equal(await spin(), reply)
    assert.match(await command('unbind'), /已解除当前 QQ 的网站账号绑定/)
    for (const kind of ['leaderboard', 'current_tournament', 'loadouts', 'pro_stardust_help']) {
      assert.ok(await command(kind, kind === 'loadouts' ? { query: 'm4' } : {}), kind)
    }
    assert.equal(await (await club({ action: 'today' })).text(), '职业赛程正在等待首次同步。')
    const now = Date.now()
    const day = siteDayKey(now)
    const midnight = Date.parse(`${day}T00:00:00+08:00`)
    const fixture = {
      external_id: 75,
      tier: 's',
      league: 'PGL Major',
      series: 'Singapore 2026',
      tournament: 'Playoffs',
      scheduled_at: new Date(midnight).toISOString(),
      best_of: 3,
      teams: [
        {
          id: 1,
          name: 'A & B',
          image_url: 'https://cdn-api.pandascore.co/images/team/image/1/logo.png',
        },
        { id: 2, name: 'Bravo' },
      ],
      status: 'finished',
      score: [2, 1],
    }
    await saveProFixtureSnapshot(db, {
      syncedAt: now,
      fixtures: [
        {
          ...fixture,
          external_id: 74,
          scheduled_at: new Date(midnight - 60_000).toISOString(),
          league: 'Previous day',
        },
        fixture,
        {
          ...fixture,
          external_id: 76,
          scheduled_at: new Date(midnight + 60_000).toISOString(),
          status: 'running',
          score: [1, 0],
        },
      ],
    })
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFioAAAAASUVORK5CYII='
    let renders = 0
    env.ASSETS = {
      fetch(request) {
        assert.equal(new URL(request.url).pathname, '/fonts/noto-serif-sc-display.woff2')
        return new Response('test-font')
      },
    }
    env.BROWSER = {
      quickAction(action, options) {
        renders++
        assert.equal(action, 'screenshot')
        assert.equal(options.screenshotOptions.fullPage, true)
        assert.ok(options.html.includes(day))
        assert.match(options.html, /data:font\/woff2;base64,dGVzdC1mb250/)
        assert.equal(options.html.match(/<h2>PGL 新加坡 Major 2026 · 淘汰赛<\/h2>/g)?.length, 1)
        assert.equal(options.html.match(/class="match"/g)?.length, 2)
        assert.match(options.html, /已完赛/)
        assert.match(options.html, /2 : 1/)
        assert.match(options.html, /A &amp; B/)
        assert.match(options.html, /\/api\/pro-fixtures\/logos\/1\/[a-f0-9]{16}/)
        assert.doesNotMatch(options.html, /Previous day/)
        return new Response(Buffer.from(png, 'base64'), {
          headers: { 'content-type': 'image/png' },
        })
      },
    }
    const image = await club({ action: 'today' })
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.equal(Buffer.from(await image.arrayBuffer()).toString('base64'), png)
    assert.equal(renders, 1)
    delete env.QQ_CLUB_SERVICE_CALL
    await assertTodaySupporters({ database, env, group, now, png, clubPost })
    await assertStardustPickCard({ env, db, database, fixture, now, png, clubPost, group, member })
  } finally {
    delete globalThis.qqFixture
  }
}
