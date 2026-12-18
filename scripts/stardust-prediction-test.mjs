import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { assertStardustRegistrationReward } from './stardust-registration-reward-fixture.mjs'

const dataModule = code => `data:text/javascript,${encodeURIComponent(code)}`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only') return { url: dataModule('export {}'), shortCircuit: true }
    if (specifier === 'next/headers') {
      return {
        url: dataModule(`export async function cookies() { throw new Error('unexpected') }`),
        shortCircuit: true,
      }
    }
    if (specifier === '../cloudflare-bindings.ts') {
      return {
        url: dataModule(`export function cloudflareBindings() { throw new Error('unexpected') }`),
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})

const {
  checkedInToday,
  dailyCheckIn,
  LUCKY_CHECK_IN_TIERS,
  luckyCheckInReward,
  stardustBalance,
  stardustWallet,
} = await import('../lib/stardust.ts')
const { matchPredictionBoard, placeMatchPrediction } = await import('../lib/match-prediction.ts')
const { accountIds, createIdentityKernelFixture, credentialIds, passwordCredentialIds } =
  await import('./identity-kernel-test-fixture.mjs')
const { approveMembership } = await import('./membership-approval-fixture.mjs')

await assertStardustRegistrationReward()
const { spinPrize, SPIN_COST } = await import('../lib/slot-rules.ts')
const { spinStardust } = await import('../lib/stardust-spin.ts')
const rewards = Array.from({ length: 100 }, (_, roll) => spinPrize(roll).reward)
assert.equal(SPIN_COST, 10)
assert.equal(
  rewards.reduce((a, b) => a + b, 0),
  950,
)
assert.throws(() => spinPrize(100), RangeError)
assert.throws(() => spinPrize(-1), RangeError)
{
  const { database, db, now } = await createIdentityKernelFixture()
  try {
    const id = accountIds.owner
    const spin = key => spinStardust(db, id, 'web', key, now)
    const before = await stardustBalance(db, id)
    const [first, retry] = await Promise.all([spin('one'), spin('one')])
    assert.equal(first.ok, true)
    assert.deepEqual(retry, first)
    assert.equal(first.balance, before - SPIN_COST + first.reward)
    database
      .prepare("INSERT INTO stardust_adjustment VALUES ('test', ?, ?, 'fixture', ?)")
      .run(id, 9 - first.balance, now)
    assert.equal((await spin('low')).ok, false)
    assert.equal((await spin('one')).reward, first.reward)
    assert.equal(await stardustBalance(db, id), 9)
    database.prepare("UPDATE stardust_adjustment SET amount=amount+1 WHERE id='test'").run()
    assert.equal((await spin('exact')).ok, true)
  } finally {
    database.close()
  }
}

{
  const counts = new Map()
  for (let roll = 0; roll < 1000; roll++) {
    const reward = luckyCheckInReward(roll)
    counts.set(reward, (counts.get(reward) ?? 0) + 1)
  }
  assert.deepEqual(
    [...counts.keys()].sort((a, b) => a - b),
    Array.from({ length: 20 }, (_, i) => i + 1),
  )
  for (const tier of LUCKY_CHECK_IN_TIERS) {
    const size = tier.max - tier.min + 1
    for (let reward = tier.min; reward <= tier.max; reward++)
      assert.equal(
        counts.get(reward),
        tier.permille / size,
        `reward ${reward} is uniform in its tier`,
      )
  }
  const mean = [...counts].reduce((sum, [reward, count]) => sum + reward * count, 0) / 1000
  assert.ok(mean > 8.5 && mean < 9.5, `lucky check-in averages about 9, got ${mean}`)
  assert.throws(() => luckyCheckInReward(1000), RangeError)
  assert.throws(() => luckyCheckInReward(-1), RangeError)
}

{
  const { database, db, now, session } = await createIdentityKernelFixture()
  try {
    const member = await session(accountIds.owner, {
      method: 'passkey',
      authenticatorCredentialId: credentialIds.owner,
    })
    const reviewer = await session(accountIds.reviewer, {
      method: 'password',
      passwordCredentialId: passwordCredentialIds.reviewer,
    })
    await approveMembership(db, member.context, reviewer.context, now + 1)
    const lucky = await dailyCheckIn(db, accountIds.owner, now + 10, 'lucky')
    assert.ok(Number.isInteger(lucky.reward) && lucky.reward >= 1 && lucky.reward <= 20)
    assert.equal(
      database
        .prepare("SELECT amount FROM stardust_grant WHERE account_id = ? AND kind = 'check_in'")
        .get(accountIds.owner).amount,
      lucky.reward,
      'a lucky check-in records the drawn amount',
    )
    assert.equal(
      (await dailyCheckIn(db, accountIds.owner, now + 11)).reward,
      0,
      'a steady check-in after a lucky one on the same day grants nothing',
    )
  } finally {
    database.close()
  }
}

const fixture = await createIdentityKernelFixture()
const { database, db, now } = fixture
const later = new Date(now + 3 * 60 * 60 * 1000).toISOString()
const balances = () =>
  Promise.all([
    stardustBalance(db, accountIds.owner),
    stardustBalance(db, accountIds.platformOwner),
  ])

try {
  const owner = await fixture.session(accountIds.owner, {
    method: 'passkey',
    authenticatorCredentialId: credentialIds.owner,
  })
  const second = await fixture.session(accountIds.platformOwner, {
    method: 'passkey',
    authenticatorCredentialId: credentialIds.platformOwner,
  })
  const reviewer = await fixture.session(accountIds.reviewer, {
    method: 'password',
    passwordCredentialId: passwordCredentialIds.reviewer,
  })

  assert.deepEqual(await dailyCheckIn(db, accountIds.manager, now), {
    fresh: true,
    streak: 1,
    signedAt: now,
    reward: 0,
  })
  assert.equal(await checkedInToday(db, accountIds.manager, now + 1), true)
  assert.equal(await checkedInToday(db, accountIds.owner, now + 1), false)
  await approveMembership(db, owner.context, reviewer.context, now + 1)
  await approveMembership(db, second.context, reviewer.context, now + 10)

  assert.deepEqual(await dailyCheckIn(db, accountIds.owner, now + 20), {
    fresh: true,
    streak: 1,
    signedAt: now + 20,
    reward: 10,
  })
  assert.deepEqual(await dailyCheckIn(db, accountIds.owner, now + 21, 'lucky'), {
    fresh: false,
    streak: 1,
    signedAt: now + 20,
    reward: 0,
  })
  const wallet = await stardustWallet(db, accountIds.owner, now + 22)
  assert.equal(wallet.eligible, true)
  assert.equal(wallet.checkedInToday, true)
  assert.equal(wallet.matchdayToday, true)
  assert.equal(wallet.balance, 318)
  assert.equal((await stardustWallet(db, accountIds.owner, now + 23)).balance, 318)
  await dailyCheckIn(db, accountIds.platformOwner, now + 24)
  await stardustWallet(db, accountIds.platformOwner, now + 25)
  await stardustWallet(db, accountIds.manager, now + 25)
  assert.equal(await stardustBalance(db, accountIds.manager), 288)
  assert.equal(
    database.prepare('SELECT COUNT(*) AS count FROM stardust_grant').get().count,
    4,
    'grants are idempotent per member, kind and Shanghai day',
  )

  database.exec(`
    INSERT INTO team (id, tournament_id, name, tag, captain, contact, status)
    VALUES (7101, 71, 'Pool Alpha', 'PAL', 'A', 'x', 'approved'),
           (7102, 71, 'Pool Bravo', 'PBR', 'B', 'x', 'approved'),
           (7103, 71, 'Pool Charlie', 'PCH', 'C', 'x', 'approved');
    INSERT INTO match (id, tournament_id, round, slot, round_label, team_a_id, team_b_id, scheduled_at)
    VALUES (7001, 71, 0, 0, 'Semi', 7101, 7102, '${later}'),
           (7002, 71, 0, 1, 'Semi', 7101, 7103, '${new Date(now - 1000).toISOString()}');
  `)

  const place = (accountId, teamId, stake, at = now + 100, matchId = 7001) =>
    placeMatchPrediction(db, { accountId, matchId, teamId, stake }, at)

  assert.deepEqual(await place(accountIds.owner, 7101, 0), { ok: false, reason: 'invalid_stake' })
  assert.deepEqual(await place(accountIds.manager, 7101, 1), {
    ok: false,
    reason: 'membership_required',
  })
  assert.deepEqual(await place(accountIds.owner, 7103, 5), { ok: false, reason: 'closed' })
  assert.deepEqual(await place(accountIds.owner, 7101, 5, now + 100, 7002), {
    ok: false,
    reason: 'closed',
  })
  assert.deepEqual(await place(accountIds.owner, 7101, 319), {
    ok: false,
    reason: 'insufficient_balance',
  })
  assert.deepEqual(await place(accountIds.owner, 7101, 30), { ok: true })
  assert.deepEqual(await place(accountIds.owner, 7102, 1), { ok: false, reason: 'already_placed' })
  assert.deepEqual(await place(accountIds.platformOwner, 7102, 10), { ok: true })
  assert.deepEqual(await balances(), [288, 308])
  assert.throws(() => database.prepare('UPDATE match_prediction SET stake = 1').run())

  const open = await matchPredictionBoard(db, 7001, null, now + 200)
  assert.equal(open.phase, 'open')
  assert.equal(open.viewer, 'anonymous')
  assert.deepEqual(
    open.sides.map(side => [side.tag, side.stake, side.backers]),
    [
      ['PAL', 30, 1],
      ['PBR', 10, 1],
    ],
  )
  assert.equal((await matchPredictionBoard(db, 7001, accountIds.owner, later)).phase, 'closed')

  const settle = winner =>
    database.prepare('UPDATE match SET winner_team_id = ? WHERE id = 7001').run(winner)
  settle(7101)
  assert.deepEqual(await balances(), [328, 308])
  const settled = await matchPredictionBoard(db, 7001, accountIds.owner, now + 300)
  assert.equal(settled.phase, 'settled')
  assert.deepEqual(settled.mine, { teamId: 7101, stake: 30, status: 'won', delta: 10 })

  settle(7102)
  assert.deepEqual(await balances(), [288, 348], 'a corrected result re-settles the pool')

  settle(null)
  database
    .prepare('DELETE FROM match_prediction WHERE account_id = ?')
    .run(accountIds.platformOwner)
  settle(7102)
  assert.deepEqual(await balances(), [318, 318], 'nobody backed the winner, so every stake returns')

  settle(null)
  database.prepare('UPDATE match SET team_b_id = 7103 WHERE id = 7001').run()
  database.prepare('UPDATE match SET team_a_id = 7103, team_b_id = 7102 WHERE id = 7001').run()
  assert.equal(
    (await matchPredictionBoard(db, 7001, accountIds.owner, now + 400)).mine.status,
    'void',
  )
  assert.deepEqual(await balances(), [318, 318], 'a stake on a team no longer in the match returns')

  database.prepare('DELETE FROM match WHERE id = 7001').run()
  assert.deepEqual(await balances(), [318, 318])
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM match_prediction').get().count, 0)

  const third = await fixture.session(accountIds.manager, {
    method: 'passkey',
    authenticatorCredentialId: credentialIds.manager,
  })
  await approveMembership(db, third.context, reviewer.context, now + 30)
  database
    .prepare(
      `INSERT INTO stardust_grant (account_id, kind, grant_date, amount, granted_at)
       VALUES (?, 'check_in', '2026-01-01', 20, 1)`,
    )
    .run(accountIds.manager)
  database.exec(`
    INSERT INTO match (id, tournament_id, round, slot, round_label, team_a_id, team_b_id, scheduled_at)
    VALUES (7003, 71, 1, 0, 'Final', 7101, 7102, '${later}');
  `)
  assert.deepEqual(await place(accountIds.owner, 7101, 3, now + 500, 7003), { ok: true })
  assert.deepEqual(await place(accountIds.platformOwner, 7101, 4, now + 500, 7003), { ok: true })
  assert.deepEqual(await place(accountIds.manager, 7102, 5, now + 500, 7003), { ok: true })
  database.prepare('UPDATE match SET winner_team_id = 7101 WHERE id = 7003').run()

  const payouts = database
    .prepare(
      'SELECT account_id, stake, status, delta FROM match_prediction_outcome WHERE match_id = 7003',
    )
    .all()
  assert.equal(
    payouts.reduce((sum, row) => sum + row.delta, 0),
    0,
    'an uneven pool pays out exactly what it took in',
  )
  const paid = Object.fromEntries(payouts.map(row => [row.stake, row.delta]))
  assert.deepEqual(paid, { 3: 2, 4: 3, 5: -5 })
  assert.deepEqual(await balances(), [320, 321], 'the larger winning stake earns the larger share')
  assert.equal(await stardustBalance(db, accountIds.manager), 303)

  console.log('stardust prediction tests passed')
} finally {
  database.close()
}
