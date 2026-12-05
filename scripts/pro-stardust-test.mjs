import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { assertPandaStardustCutover } from './pro-stardust-pandascore-fixture.mjs'
import { assertStardustStakesMigration } from './pro-stardust-stakes-migration-fixture.mjs'
import { assertUnboundWebhookReplies } from './qq-webhook-test-fixture.mjs'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only')
      return { url: 'data:text/javascript,export {}', shortCircuit: true }
    if (specifier === 'next/headers' || specifier === '../cloudflare-bindings.ts') {
      return {
        url: `data:text/javascript,${encodeURIComponent(
          'export function cookies() { throw new Error("Unexpected cookie lookup") }; export function cloudflareBindings() { throw new Error("Unexpected binding lookup") }',
        )}`,
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})

const { accountIds, createIdentityKernelFixture, credentialIds, passwordCredentialIds } =
  await import('./identity-kernel-test-fixture.mjs')
const { approveMembership } = await import('./membership-approval-fixture.mjs')
const { qqAccountBound } = await import('../lib/qq-daily-check-in.ts')
const { syncLegacyProStardust, expireProStardustMatches } =
  await import('../lib/pro-stardust-sync.ts')
const { placeProStardustPick, proStardustBoard, sendProStardustResults } =
  await import('../lib/pro-stardust.ts')
const { qqCommand } = await import('../lib/qq-bot.ts')
const { qqStardustAccuracyCard } = await import('../lib/qq-stardust-accuracy.ts')
const { rememberQqAvatar } = await import('../lib/qq-avatar.ts')
const { stardustBalance } = await import('../lib/stardust.ts')

assert.deepEqual(qqCommand('<@bot> /星尘竞猜 #240 a 50'), {
  kind: 'pro_stardust_pick',
  matchId: 240,
  winnerSide: 'A',
  stake: 50,
})
assert.deepEqual(qqCommand('/星尘竞猜 240 B 1201'), {
  kind: 'pro_stardust_pick',
  matchId: 240,
  winnerSide: 'B',
  stake: 1201,
})
assert.deepEqual(qqCommand('/星尘竞猜 240 2:1 10'), { kind: 'pro_stardust_help' })
assert.deepEqual(qqCommand('/竞猜榜'), { kind: 'pro_stardust_accuracy' })
assert.deepEqual(qqCommand('/赛事竞猜榜'), { kind: 'pro_stardust_accuracy' })
await assertStardustStakesMigration()

const fixture = await createIdentityKernelFixture()
const { database, db, now } = fixture
const group = 'stardust-group'
const members = ['owner', 'platformOwner', 'manager']
const account = members.map(name => accountIds[name])
const originalFetch = globalThis.fetch
const event = 'cs2-event-17'
const start = new Date(now + 60 * 60_000).toISOString()
const end = new Date(now + 90 * 60_000).toISOString()
const resultTime = now + 120 * 60_000
const match = {
  id: 'cs2-match-240',
  eventId: event,
  eventName: 'Major test',
  startsAt: start,
  status: 'upcoming',
  bestOf: 3,
  team1Id: 'cs2-team-1',
  team2Id: 'cs2-team-2',
  team1Name: 'Alpha',
  team2Name: 'Bravo',
}
let feed = [match]
const provider = async (url, options) => {
  assert.equal(options.headers['x-api-key'], 'local-cito-key')
  assert.equal(options.redirect, 'manual')
  assert.equal(new URL(url).hostname, 'api.citoapi.com')
  assert.equal(new URL(url).pathname, '/api/v1/cs2/matches')
  return Response.json({
    success: true,
    data: feed,
  })
}
const sync = at => syncLegacyProStardust(db, 'local-cito-key', at, provider)
const place = (viewer, winnerSide, stake, matchId = 240, at = now + 300) =>
  placeProStardustPick(db, { ...viewer, matchId, winnerSide, stake }, at)
const web = i => ({ accountId: account[i] })
const qq = { group, member: 'my-qq' }

try {
  const reviewer = await fixture.session(accountIds.reviewer, {
    method: 'password',
    passwordCredentialId: passwordCredentialIds.reviewer,
  })
  for (const [i, name] of members.entries()) {
    const session = await fixture.session(account[i], {
      method: 'passkey',
      authenticatorCredentialId: credentialIds[name],
    })
    await approveMembership(db, session.context, reviewer.context, now + 1 + i)
    database
      .prepare("INSERT INTO stardust_grant VALUES (?, 'check_in', '2026-12-01', 100, ?)")
      .run(account[i], now)
  }
  database
    .prepare('INSERT INTO stardust_adjustment VALUES (?, ?, ?, ?, ?)')
    .run('old-adjustment', account[0], -5, 'Production compatibility', now)
  assert.equal(await stardustBalance(db, account[0]), 383)

  for (const id of [240, 241, 242, 244, 245]) {
    database
      .prepare(
        'INSERT INTO pro_stardust_match (id, event_id, event, team_a_id, team_b_id, team_a, team_b, best_of, closes_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        event,
        match.eventName,
        match.team1Id,
        match.team2Id,
        match.team1Name,
        match.team2Name,
        3,
        Date.parse(start),
      )
    database
      .prepare('INSERT INTO pro_stardust_odds VALUES (?, 2000, 2000, ?, ?)')
      .run(id, Date.parse(start), Date.parse(start))
  }
  assert.deepEqual(await sync(now), { seen: 0, updated: 0 })
  assert.equal(await proStardustBoard(db, 243, null), null)
  await assertUnboundWebhookReplies({ db, database, group, member: qq.member })
  assert.equal(await place(qq, 'A', 11), 'unbound')
  assert.equal(await place(qq, 'A', 1), 'unbound')
  database
    .prepare(
      'INSERT INTO qq_account_link (account_id, group_openid, member_openid, linked_at) VALUES (?, ?, ?, ?)',
    )
    .run(account[1], group, qq.member, now)
  assert.equal(await qqAccountBound(db, account[1], group), true)
  assert.equal(await place(qq, 'A', 11), 2000)
  assert.equal(await place(qq, 'A', 11), 'duplicate')

  assert.equal(await place(web(0), 'A', 384), 'rejected')
  assert.equal(await place(web(0), 'A', 50), 2000)
  assert.equal(await place(web(1), 'B', 50), 'duplicate')
  assert.equal(await place(web(2), 'B', 10), 2000)
  assert.equal(await place(web(0), 'A', 10, 241), 2000)
  assert.equal(await place(web(0), 'A', 10, 242), 2000)
  assert.equal(await place(web(2), 'A', 10, 242, Date.parse(start)), 'rejected')
  assert.equal(await place(web(0), 'A', 10, 244), 2000)

  const guard = database
    .prepare("SELECT sql FROM sqlite_schema WHERE name = 'pro_stardust_pick_guard'")
    .get().sql
  database.exec('DROP TRIGGER pro_stardust_pick_guard')
  const oldPick = database.prepare(
    'INSERT INTO pro_stardust_pick (match_id, account_id, score_a, score_b, stake, placed_at) VALUES (245, ?, 2, ?, 10, ?)',
  )
  oldPick.run(account[0], 1, now + 300)
  oldPick.run(account[1], 0, now + 301)
  database.exec(guard)
  assert.equal(await place(web(0), 'A', 10, 245), 'duplicate')
  assert.equal(await stardustBalance(db, account[0]), 293)

  feed = [{ ...match, status: 'running', team1Score: 1, team2Score: 0 }]
  await sync(resultTime - 5000)
  assert.equal((await proStardustBoard(db, 240, account[0])).mine.payout, null)
  feed = [
    {
      ...match,
      status: 'completed',
      endsAt: end,
      team1Id: match.team2Id,
      team2Id: match.team1Id,
      team1Score: 1,
      team2Score: 2,
      winnerTeamId: match.team1Id,
      isForfeit: false,
    },
    { ...match, id: 'cs2-match-241', status: 'completed', resultType: 'forfeit', isForfeit: true },
    {
      ...match,
      id: 'cs2-match-244',
      status: 'completed',
      endsAt: end,
      team1Score: 1,
      team2Score: 2,
      winnerTeamId: match.team2Id,
    },
    {
      ...match,
      id: 'cs2-match-245',
      status: 'completed',
      endsAt: end,
      team1Score: 2,
      team2Score: 1,
      winnerTeamId: match.team1Id,
    },
  ]
  await sync(resultTime)
  await sync(resultTime + 2000)
  const payouts = database
    .prepare(
      'SELECT payout FROM pro_stardust_pick WHERE match_id = 240 ORDER BY stake, payout DESC',
    )
    .all()
  assert.deepEqual(
    payouts.map(row => row.payout),
    [0, 22, 100],
  )
  const winning = await proStardustBoard(db, 240, account[0])
  assert.equal(winning.match.scoreA, 2)
  assert.equal(winning.match.scoreB, 1)
  assert.equal(winning.mine.winnerSide, 'A')
  assert.equal(winning.mine.payout, 100)
  assert.equal(await stardustBalance(db, account[0]), 423)
  assert.equal((await proStardustBoard(db, 241, account[0])).mine.payout, 10)
  assert.equal((await proStardustBoard(db, 244, account[0])).mine.payout, 0)
  assert.equal((await proStardustBoard(db, 245, account[0])).mine.payout, 20)
  await expireProStardustMatches(db, Date.parse(start) + 2 * 86400_000)
  assert.equal(await stardustBalance(db, account[0]), 433)
  assert.equal(await stardustBalance(db, account[1]), 389)
  assert.equal(await stardustBalance(db, account[2]), 378)
  assert.equal(database.prepare('SELECT count(*) AS n FROM pro_stardust_delivery').get().n, 5)
  assert.deepEqual(await sync(resultTime + 2 * 86400_000), { seen: 0, updated: 0 })

  const messages = []
  globalThis.fetch = async (url, options) => {
    if (url.includes('getAppAccessToken'))
      return Response.json({ access_token: 'local-test-token' })
    assert.match(url, /\/groups\/stardust-group\/messages$/)
    messages.push(JSON.parse(options.body).content)
    return Response.json({ id: 'local-test-message' })
  }
  const bot = { appId: 'test', appSecret: 'test' }
  await sendProStardustResults(db, bot, group, Date.parse(start) + 2 * 86400_000)
  await sendProStardustResults(db, bot, group, Date.parse(start) + 2 * 86400_000)
  assert.equal(messages.length, 5)
  assert.match(messages[0], /最终比分 2:1/)
  assert.match(messages[0], /返还 100 星尘/)
  assert.match(messages[1], /全额退回/)

  await assertPandaStardustCutover({
    database,
    db,
    web,
    qq,
    place,
    sync,
    account,
    messages,
    bot,
    group,
  })

  await rememberQqAvatar(db, group, qq.member, 'http://thirdqq.qlogo.cn/qq-avatar')
  await rememberQqAvatar(db, group, qq.member, 'https://untrusted.test/photo')
  const name = accountId =>
    database
      .prepare(
        `SELECT COALESCE(c.username, a.display_name) AS name FROM identity_account a
       LEFT JOIN identity_password_credential c ON c.account_id = a.id WHERE a.id = ?`,
      )
      .get(accountId).name
  let downloads = 0
  globalThis.fetch = async (url, options) => {
    downloads++
    assert.equal(url, 'https://thirdqq.qlogo.cn/qq-avatar')
    assert.equal(options.redirect, 'manual')
    return new Response(new Uint8Array([137, 80, 78, 71]), {
      headers: { 'content-type': 'image/png' },
    })
  }
  const screenshot = {
    quickAction(action, { html }) {
      assert.equal(action, 'screenshot')
      assert.match(html, /<span class="rate">准确率<\/span>/)
      const list = html.match(/<ol>([\s\S]*?)<\/ol>/)?.[1]
      const entries = Array.from(
        list.matchAll(
          /class="name">([^<]*)<\/strong><span class="hits">([^<]*)<\/span>\s*<strong class="rate">([^<]*)/g,
        ),
      )
      assert.deepEqual(
        entries.map(entry => entry.slice(1)),
        [
          [name(account[1]), '1 / 1', '100%'],
          [name(account[0]), '2 / 3', '66.7%'],
          [name(account[2]), '0 / 1', '0%'],
        ],
      )
      assert.equal(list.match(/<img /g)?.length, 1)
      assert.match(list, /src="data:image\/png;base64,iVBORw=="/)
      return new Response(new Uint8Array([137, 80, 78, 71]), {
        headers: { 'content-type': 'image/png' },
      })
    },
  }
  assert.deepEqual(
    new Uint8Array(await qqStardustAccuracyCard(db, group, screenshot)),
    new Uint8Array([137, 80, 78, 71]),
  )
  assert.equal(downloads, 1)
} finally {
  globalThis.fetch = originalFetch
  database.close()
}

console.log('Professional Stardust locked odds, legacy settlement, binding and delivery passed')
