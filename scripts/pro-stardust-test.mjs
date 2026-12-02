import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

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
const { startQqStardustBinding, claimQqStardustCode, confirmQqStardustBinding, qqStardustBound } =
  await import('../lib/qq-stardust-binding.ts')
const { syncProStardust, expireProStardustMatches } = await import('../lib/pro-stardust-sync.ts')
const { placeProStardustPick, proStardustBoard, sendProStardustResults } =
  await import('../lib/pro-stardust.ts')
const { qqCommand } = await import('../lib/qq-bot.ts')
const { stardustBalance } = await import('../lib/stardust.ts')

assert.deepEqual(qqCommand('<@bot> /星尘竞猜 #240 2：1 10'), {
  kind: 'pro_stardust_pick',
  matchId: 240,
  scoreA: 2,
  scoreB: 1,
  stake: 10,
})
assert.deepEqual(qqCommand('/星尘榜 240'), { kind: 'pro_stardust_board', matchId: 240 })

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
let feed = [
  match,
  { ...match, id: 'cs2-match-241' },
  { ...match, id: 'cs2-match-242' },
  { ...match, id: 'cs2-match-243', eventId: 'cs2-event-99' },
]
const provider = async (url, options) => {
  assert.equal(options.headers['x-api-key'], 'local-cito-key')
  assert.equal(options.redirect, 'manual')
  assert.equal(new URL(url).hostname, 'api.citoapi.com')
  const isCalendar = new URL(url).pathname.endsWith('/events/calendar')
  return Response.json({
    success: true,
    data: isCalendar
      ? [
          { id: event, tier: 'S' },
          { id: 'cs2-event-99', tier: 'A' },
        ]
      : feed,
  })
}
const sync = at => syncProStardust(db, 'local-cito-key', at, provider)
const place = (viewer, scoreA, scoreB, stake, matchId = 240, at = now + 300) =>
  placeProStardustPick(db, { ...viewer, matchId, scoreA, scoreB, stake }, at)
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
  assert.equal(await stardustBalance(db, account[0]), 95)

  await sync(now)
  assert.equal(await proStardustBoard(db, 243, null), null)
  database
    .prepare(
      'INSERT INTO qq_account_link (account_id, group_openid, member_openid, linked_at) VALUES (?, ?, ?, ?)',
    )
    .run(account[1], group, qq.member, now)
  assert.equal(await place(qq, 2, 1, 11), 'duplicate_or_unbound')
  const code = await startQqStardustBinding(db, account[1], now)
  const receipt = await claimQqStardustCode(db, code, group, qq.member, now + 30)
  assert.equal(await confirmQqStardustBinding(db, account[0], group, receipt, now + 50), false)
  assert.equal(await confirmQqStardustBinding(db, account[1], group, receipt, now + 60), true)
  assert.equal(await confirmQqStardustBinding(db, account[1], group, receipt, now + 70), false)
  assert.equal(await qqStardustBound(db, account[1], group), true)

  assert.equal(await place(web(0), 2, 1, 100), 'rejected')
  assert.equal(await place(web(0), 2, 1, 10), 'ok')
  assert.equal(await place(qq, 2, 1, 11), 'ok')
  assert.equal(await place(web(1), 1, 2, 50), 'duplicate_or_unbound')
  assert.equal(await place(web(2), 0, 2, 10), 'ok')
  assert.equal(await place(web(0), 2, 0, 10, 241), 'ok')
  assert.equal(await place(web(0), 2, 0, 10, 242), 'ok')
  assert.equal(await place(web(2), 2, 0, 10, 242, Date.parse(start)), 'rejected')
  assert.equal(await stardustBalance(db, account[0]), 65)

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
    [15, 0, 16],
  )
  const winning = await proStardustBoard(db, 240, account[0])
  assert.equal(winning.match.scoreA, 2)
  assert.equal(winning.match.scoreB, 1)
  assert.equal(winning.pot, 31)
  assert.equal(await stardustBalance(db, account[0]), 90)
  assert.equal((await proStardustBoard(db, 241, account[0])).mine.payout, 10)
  await expireProStardustMatches(db, Date.parse(start) + 2 * 86400_000)
  assert.equal(await stardustBalance(db, account[0]), 100)
  assert.equal(await stardustBalance(db, account[1]), 105)
  assert.equal(await stardustBalance(db, account[2]), 90)
  assert.equal(database.prepare('SELECT count(*) AS n FROM pro_stardust_delivery').get().n, 3)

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
  assert.equal(messages.length, 3)
  assert.match(messages[0], /最终比分 2:1/)
  assert.match(messages[0], /返还 15 星尘/)
  assert.match(messages[1], /全额退回/)
} finally {
  globalThis.fetch = originalFetch
  database.close()
}

console.log(
  'Professional Stardust source, shared pool, safe binding, settlement and delivery passed',
)
