import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const dataModule = code => `data:text/javascript,${encodeURIComponent(code)}`
const cookiesModule = dataModule(`
  export async function cookies() { throw new Error('Unexpected cookie access') }
`)
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only') return { url: dataModule('export {}'), shortCircuit: true }
    if (specifier === 'next/headers') return { url: cookiesModule, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const {
  checkInFromQq,
  qqAccountRegistrations,
  qqCheckInLeaderboard,
  qqLinkedAccountId,
  unlinkQqAccount,
} = await import('../lib/qq-daily-check-in.ts')
const { checkedInToday, dailyCheckIn } = await import('../lib/stardust.ts')
const { accountIds, createIdentityKernelFixture } =
  await import('./identity-kernel-test-fixture.mjs')

const groupOpenId = 'official-group-openid'
const ownerOpenId = 'owner-member-openid'
const managerOpenId = 'manager-member-openid'
const at = (day, hour = 0, minute = 0) => Date.UTC(2026, 8, day, hour - 8, minute)

const fixture = await createIdentityKernelFixture()
try {
  const displayName = accountId =>
    fixture.database
      .prepare('SELECT display_name FROM identity_account WHERE id = ?')
      .get(accountId).display_name
  const reviewerName = displayName(accountIds.reviewer)
  const staffName = displayName(accountIds.weakStaff)

  const linkAccount = fixture.database.prepare(
    'INSERT INTO qq_account_link (account_id, group_openid, member_openid, linked_at) VALUES (?, ?, ?, ?)',
  )
  linkAccount.run(accountIds.reviewer, groupOpenId, ownerOpenId, at(4, 20))
  assert.equal(await qqLinkedAccountId(fixture.db, groupOpenId, ownerOpenId), accountIds.reviewer)
  assert.equal(await qqLinkedAccountId(fixture.db, groupOpenId, 'missing-member-openid'), null)
  assert.deepEqual(await qqAccountRegistrations(fixture.db, accountIds.owner, fixture.now + 1), [
    {
      tournamentSlug: 'kernel-one',
      tournamentTitle: 'Kernel One',
      teamName: 'Kernel Alpha',
      teamTag: 'KAL',
      status: 'pending',
      checkedInAt: null,
    },
  ])
  assert.deepEqual(
    await unlinkQqAccount(fixture.db, { groupOpenId, memberOpenId: 'other-member-openid' }),
    { ok: false, reason: 'not_bound' },
  )
  assert.deepEqual(await unlinkQqAccount(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }), {
    ok: true,
  })
  assert.deepEqual(
    await checkInFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(4, 21)),
    { kind: 'unbound' },
  )
  linkAccount.run(accountIds.reviewer, groupOpenId, ownerOpenId, at(4, 22))
  linkAccount.run(accountIds.weakStaff, groupOpenId, managerOpenId, at(5, 8))

  assert.deepEqual(
    await checkInFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(4, 23, 59)),
    { kind: 'checked_in', streak: 1, rank: 1, reward: 0 },
  )
  assert.deepEqual(
    await checkInFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(4, 23, 59) + 1),
    { kind: 'already_checked_in', streak: 1 },
  )
  assert.deepEqual(
    await checkInFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(5, 0, 0)),
    { kind: 'checked_in', streak: 2, rank: 1, reward: 0 },
  )
  assert.deepEqual(
    await checkInFromQq(fixture.db, { groupOpenId, memberOpenId: managerOpenId }, at(5, 8, 4)),
    { kind: 'checked_in', streak: 1, rank: 2, reward: 0 },
  )
  assert.deepEqual(await qqCheckInLeaderboard(fixture.db, groupOpenId, at(5, 9)), [
    { displayName: reviewerName, streak: 2, lastCheckInDate: '2026-09-05' },
    { displayName: staffName, streak: 1, lastCheckInDate: '2026-09-05' },
  ])
  assert.deepEqual(
    await checkInFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(7, 8)),
    { kind: 'checked_in', streak: 1, rank: 1, reward: 0 },
  )
  assert.deepEqual(await qqCheckInLeaderboard(fixture.db, groupOpenId, at(7, 9)), [
    { displayName: reviewerName, streak: 1, lastCheckInDate: '2026-09-07' },
  ])
  assert.deepEqual(await qqCheckInLeaderboard(fixture.db, 'empty-group', at(7, 9)), [])

  assert.equal((await dailyCheckIn(fixture.db, accountIds.reviewer, at(8, 7))).streak, 2)
  assert.deepEqual(
    await checkInFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(8, 9)),
    { kind: 'already_checked_in', streak: 2 },
    'a website check-in counts for the QQ streak',
  )
  assert.equal(await checkedInToday(fixture.db, accountIds.weakStaff, at(8, 9)), false)
  await checkInFromQq(fixture.db, { groupOpenId, memberOpenId: managerOpenId }, at(8, 10))
  assert.equal(
    await checkedInToday(fixture.db, accountIds.weakStaff, at(8, 11)),
    true,
    'a QQ check-in reads as done without a stardust grant',
  )
} finally {
  fixture.database.close()
}

console.log('QQ daily check-in tests passed')
