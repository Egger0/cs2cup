import assert from 'node:assert/strict'

export async function assertTodaySupporters({ database, env, group, now, png, send, clubPost }) {
  const { accountIds } = await import('./identity-kernel-test-fixture.mjs')
  const restoreBrowser = env.BROWSER
  const restoreFetch = globalThis.fetch
  database.exec('SAVEPOINT today_supporters')
  try {
    const [, keeper, rival, ...others] = Object.values(accountIds)
    database.exec('DROP TRIGGER pro_stardust_pick_guard')
    const match = database.prepare(
      `INSERT INTO pro_stardust_match
       (id, pandascore_id, event_id, event, team_a_id, team_b_id, team_a, team_b, best_of, closes_at)
       VALUES (?, ?, '25', 'Test', '2', ?, 'Bravo', 'Opponent', 3, ?)`,
    )
    match.run(9701, 75, '1', now)
    match.run(9702, 76, '99', now)
    const odds = database.prepare('INSERT INTO pro_stardust_odds VALUES (?, ?, ?, ?, ?)')
    odds.run(9701, 1685, 2250, now - 1000, now - 60_000)
    odds.run(9702, 1210, 3330, now - 1000, now - 60_000)
    const pick = database.prepare(
      `INSERT INTO pro_stardust_pick
       (match_id, account_id, score_a, score_b, stake, placed_at, winner_side)
       VALUES (?, ?, 0, 0, 10, ?, ?)`,
    )
    pick.run(9701, keeper, now - 9000, 'B')
    pick.run(9701, rival, now - 8000, 'A')
    for (const [index, account] of others.entries())
      pick.run(9701, account, now - 7000 + index, 'B')
    pick.run(9702, rival, now - 8000, 'A')
    const avatar = database.prepare(
      `INSERT INTO qq_account_link (account_id, group_openid, member_openid, linked_at, avatar_url)
       VALUES (?, ?, ?, ?, ?)`,
    )
    avatar.run(keeper, group, 'home-member', now, null)
    avatar.run(rival, 'other-group', 'away-member', now, 'https://thirdqq.qlogo.cn/away-avatar')
    const savedAvatar = database.prepare(
      'SELECT avatar_url FROM qq_account_link WHERE member_openid = ?',
    )
    const homeAvatar = 'https://thirdqq.qlogo.cn/home-avatar'
    const fillAvatar = (member, avatar, eventGroup = group) =>
      clubPost(
        new Request('https://local.test/api/qq/club-service', {
          method: 'POST',
          body: JSON.stringify({ action: 'fill-avatar', group: eventGroup, member, avatar }),
        }),
      )
    assert.equal((await fillAvatar('home-member', homeAvatar)).status, 404)
    env.QQ_CLUB_SERVICE_CALL = true
    assert.equal((await fillAvatar('home-member', homeAvatar, 'other-group')).status, 403)
    assert.equal((await fillAvatar('home-member', 'https://untrusted.test/image')).status, 204)
    assert.equal(savedAvatar.get('home-member').avatar_url, null)
    assert.equal((await fillAvatar('unbound-member', homeAvatar)).status, 204)
    assert.equal(savedAvatar.get('unbound-member'), undefined)
    assert.equal((await fillAvatar('home-member', homeAvatar)).status, 204)
    assert.equal((await fillAvatar('home-member', 'https://thirdqq.qlogo.cn/other')).status, 204)
    assert.equal(savedAvatar.get('home-member').avatar_url, homeAvatar)
    delete env.QQ_CLUB_SERVICE_CALL
    const pngResponse = () =>
      new Response(Buffer.from(png, 'base64'), {
        headers: { 'content-type': 'image/png' },
      })
    let avatarRequests = 0
    globalThis.fetch = (input, options) => {
      const url = new URL(input)
      if (url.hostname !== 'thirdqq.qlogo.cn') return restoreFetch(input, options)
      assert.equal(url.pathname, '/home-avatar')
      avatarRequests++
      return Promise.resolve(pngResponse())
    }
    let rendered = 0
    env.BROWSER = {
      quickAction(_, { html }) {
        const ordinal = ++rendered
        const [, withPicks, other] = html.split('<div class="match')
        assert.match(withPicks, /<time>00:00<\/time>/)
        assert.match(withPicks, /<b>2 : 1<\/b>/)
        assert.match(withPicks, /\/api\/pro-fixtures\/logos\/1\//)
        assert.match(
          withPicks,
          ordinal < 3
            ? /<small>2\.25 倍<\/small><strong>A &amp; B<\/strong>/
            : /<small>2\.31 倍<\/small><strong>A &amp; B<\/strong>/,
        )
        assert.match(withPicks, /<small>1\.685 倍<\/small><strong>Bravo<\/strong>/)
        assert.doesNotMatch(other, /倍<\/small>/)
        assert.match(other, /<small>暂无赔率<\/small>/)
        const [, home, away] = withPicks.split('<div class="supporters')
        assert.ok(home.startsWith(' left with-logo"'))
        assert.equal(home.match(/class="supporter"/g)?.length, 3)
        assert.ok(home.includes(`data:image/png;base64,${png}`))
        assert.ok(home.includes(`class="supporter-more">+${Math.min(ordinal, 2)}`))
        assert.ok(away.startsWith(' right"'))
        assert.equal(away.match(/class="supporter"/g)?.length, 1)
        assert.doesNotMatch(away, /<img/)
        assert.doesNotMatch(other, /<div class="supporters/)
        return pngResponse()
      },
    }
    const live = await send('/今日赛事', 'today-with-supporters', {
      eventType: 'GROUP_MESSAGE_CREATE',
    })
    assert.equal(live.file_name, 'cs2-today.png')
    assert.equal(live.srv_send_msg, true)
    assert.equal(rendered, 1)
    pick.run(9701, accountIds.owner, now - 1000, 'B')
    env.QQ_CLUB_SERVICE_CALL = true
    const requestCard = () =>
      clubPost(
        new Request('https://local.test/api/qq/club-service', {
          method: 'POST',
          body: JSON.stringify({ action: 'today', group }),
        }),
      )
    const bridge = await requestCard()
    assert.equal(bridge.headers.get('content-type'), 'image/png')
    assert.equal(Buffer.from(await bridge.arrayBuffer()).toString('base64'), png)
    assert.equal(rendered, 2)
    assert.equal(avatarRequests, 2)
    database.prepare('UPDATE pro_stardust_odds SET odds_b = 2310 WHERE match_id = 9701').run()
    assert.equal((await requestCard()).headers.get('content-type'), 'image/png')
    assert.equal(rendered, 3)
    env.BROWSER = undefined
    const text = await (await requestCard()).text()
    assert.match(text, /封盘赔率 2\.31 \/ 1\.685 倍/)
    assert.match(text, /进行中 · 暂无赔率/)
    const { qqAvatarImage } = await import('../lib/qq-avatar.ts')
    globalThis.fetch = async (_url, { redirect }) => {
      assert.equal(redirect, 'manual')
      return Response.redirect('https://untrusted.test/photo')
    }
    assert.equal(await qqAvatarImage('https://thirdqq.qlogo.cn/home-avatar'), '')
  } finally {
    env.BROWSER = restoreBrowser
    delete env.QQ_CLUB_SERVICE_CALL
    globalThis.fetch = restoreFetch
    database.exec('ROLLBACK TO today_supporters; RELEASE today_supporters')
  }
}
