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
  buyMakeupCardFromQq,
  checkInFromQq,
  makeupCheckInFromQq,
  qqCheckInLeaderboard,
  qqLinkedAccountId,
  unlinkQqAccount,
} = await import('../lib/qq-daily-check-in.ts')
const {
  applyMakeupCard,
  checkedInToday,
  dailyCheckIn,
  MAKEUP_CARD_PRICE,
  makeupCardBalance,
  purchaseMakeupCard,
  stardustBalance,
  stardustWallet,
} = await import('../lib/stardust.ts')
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
    await checkInFromQq(
      fixture.db,
      { groupOpenId, memberOpenId: ownerOpenId },
      at(5, 0, 0),
      'lucky',
    ),
    { kind: 'checked_in', streak: 2, rank: 1, reward: 0 },
    'a lucky check-in keeps the streak',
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

  assert.deepEqual(
    await makeupCheckInFromQq(
      fixture.db,
      { groupOpenId, memberOpenId: 'unbound-open-id' },
      at(8, 12),
    ),
    { kind: 'unbound' },
  )
  assert.deepEqual(
    await buyMakeupCardFromQq(
      fixture.db,
      { groupOpenId, memberOpenId: 'unbound-open-id' },
      at(8, 12),
    ),
    { kind: 'unbound' },
  )

  fixture.database
    .prepare(
      `INSERT INTO check_in_makeup_card_ledger (id, account_id, delta, kind, target_date, created_at)
       VALUES (?, ?, 1, 'launch_gift', NULL, ?)`,
    )
    .run(`launch-gift:${accountIds.reviewer}`, accountIds.reviewer, at(4, 0))
  assert.equal(await makeupCardBalance(fixture.db, accountIds.reviewer), 1)
  assert.equal(await makeupCardBalance(fixture.db, accountIds.weakStaff), 0)

  const balanceBeforeMakeup = await stardustBalance(fixture.db, accountIds.reviewer)
  assert.deepEqual(
    await makeupCheckInFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(8, 12)),
    { kind: 'made_up', date: '2026-09-06', streak: 5, remainingCards: 0 },
  )
  assert.equal(
    await stardustBalance(fixture.db, accountIds.reviewer),
    balanceBeforeMakeup,
    'makeup check-in does not grant extra check-in stardust',
  )
  assert.deepEqual(
    await makeupCheckInFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(8, 13)),
    { kind: 'no_cards' },
  )

  fixture.database
    .prepare(
      `INSERT INTO stardust_adjustment (id, account_id, amount, reason, created_at)
       VALUES ('test-drain', ?, ?, 'test drain', ?)`,
    )
    .run(accountIds.reviewer, -(balanceBeforeMakeup - 100), at(8, 13))
  assert.deepEqual(
    await buyMakeupCardFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(8, 14)),
    { kind: 'insufficient_stardust', balance: 100 },
  )
  fixture.database
    .prepare(
      `INSERT INTO stardust_adjustment (id, account_id, amount, reason, created_at)
       VALUES ('test-topup', ?, ?, 'test topup', ?)`,
    )
    .run(accountIds.reviewer, MAKEUP_CARD_PRICE, at(8, 14))
  assert.deepEqual(
    await buyMakeupCardFromQq(fixture.db, { groupOpenId, memberOpenId: ownerOpenId }, at(8, 15)),
    { kind: 'purchased', balance: 100, cards: 1 },
  )
  const wallet = await stardustWallet(fixture.db, accountIds.reviewer, at(8, 15))
  assert.equal(wallet.makeupCards, 1)
  assert.equal(wallet.balance, 100)

  for (const day of [1, 2, 3]) {
    fixture.database
      .prepare(
        'INSERT OR IGNORE INTO qq_daily_check_in (account_id, check_in_date, signed_at) VALUES (?, ?, ?)',
      )
      .run(accountIds.reviewer, `2026-09-0${day}`, at(day, 8))
  }
  assert.deepEqual(await applyMakeupCard(fixture.db, accountIds.reviewer, at(8, 16)), {
    ok: false,
    reason: 'no_missed_date',
  })
  assert.equal(await makeupCardBalance(fixture.db, accountIds.reviewer), 1)
  assert.deepEqual(await purchaseMakeupCard(fixture.db, accountIds.reviewer, at(8, 17)), {
    ok: false,
    reason: 'insufficient_stardust',
    balance: 100,
  })
} finally {
  fixture.database.close()
}

console.log('QQ daily check-in tests passed')
