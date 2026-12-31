import assert from 'node:assert/strict'
import { NEWYEAR_2027_PRIZES } from '../lib/newyear-2027/config.ts'
import { stardustBalance } from '../lib/stardust.ts'
import { executeNewyear2027Draw, getNewyear2027State } from '../lib/newyear-2027/service.ts'
import {
  maskNewyear2027Nickname,
  newyear2027StatusAt,
  pickWeightedItem,
  resolveNewyear2027Config,
} from '../lib/newyear-2027/window.ts'
import { isIdentityRedirectKey, resolveIdentityRedirect } from '../lib/identity/redirects.ts'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'

function seedAccount(database, index, displayName) {
  const id = `NY2027Account${String(index).padStart(30, '0')}`
  const handle = `NY2027Handle${String(index).padStart(31, '0')}`
  database
    .prepare(
      `INSERT INTO identity_account (id, webauthn_user_handle, display_name, status, verification_state, created_at, updated_at)
       VALUES (?, ?, ?, 'active', 'verified', ?, ?)`,
    )
    .run(id, handle, displayName, 1798700000000, 1798700000000)
  return id
}

const database = await createMigratedDatabase()
const db = d1Adapter(database)

try {
  assert.equal(isIdentityRedirectKey('newyear_2027'), true)
  assert.equal(resolveIdentityRedirect('newyear_2027'), '/newyear-2027')

  assert.equal(maskNewyear2027Nickname(''), '匿名社员')
  assert.equal(maskNewyear2027Nickname('张'), '张***')
  assert.equal(maskNewyear2027Nickname('张三'), '张*')
  assert.equal(maskNewyear2027Nickname('张三丰'), '张*丰')
  assert.equal(maskNewyear2027Nickname('四字昵称'), '四**称')
  assert.equal(maskNewyear2027Nickname('Egger0'), 'Eg***0')

  const defaultConfig = resolveNewyear2027Config({})
  assert.equal(defaultConfig.maxDrawsPerUser, 3)
  assert.equal(defaultConfig.window.startsAt, Date.parse('2027-01-01T00:00:00+08:00'))
  assert.equal(defaultConfig.window.endsAt, Date.parse('2027-01-01T23:59:59.999+08:00'))

  const beforeStart = Date.parse('2026-12-31T23:59:59.999+08:00')
  const exactStart = Date.parse('2027-01-01T00:00:00.000+08:00')
  const lastSecond = Date.parse('2027-01-01T23:59:59.000+08:00')
  const lastMillisecond = Date.parse('2027-01-01T23:59:59.999+08:00')
  const afterEnd = Date.parse('2027-01-02T00:00:00.000+08:00')

  assert.equal(newyear2027StatusAt(defaultConfig.window, beforeStart), 'upcoming')
  assert.equal(newyear2027StatusAt(defaultConfig.window, exactStart), 'active')
  assert.equal(newyear2027StatusAt(defaultConfig.window, lastSecond), 'active')
  assert.equal(newyear2027StatusAt(defaultConfig.window, lastMillisecond), 'active')
  assert.equal(newyear2027StatusAt(defaultConfig.window, afterEnd), 'ended')

  const overrideConfig = resolveNewyear2027Config({
    NEWYEAR_2027_STARTS_AT: '2026-12-31T10:00:00+08:00',
    NEWYEAR_2027_ENDS_AT: '2026-12-31T12:00:00+08:00',
    NEWYEAR_2027_MAX_DRAWS_PER_USER: '5',
  })
  assert.equal(overrideConfig.maxDrawsPerUser, 5)
  assert.equal(
    newyear2027StatusAt(overrideConfig.window, Date.parse('2026-12-31T11:00:00+08:00')),
    'active',
  )

  const counts = { a: 0, b: 0, c: 0 }
  const sampleItems = [
    { id: 'a', weight: 10 },
    { id: 'b', weight: 30 },
    { id: 'c', weight: 60 },
  ]
  for (let i = 0; i < 6000; i += 1) {
    const picked = pickWeightedItem(sampleItems)
    counts[picked.id] += 1
  }
  assert.ok(counts.a > 450 && counts.a < 750, `unexpected weight a=${counts.a}`)
  assert.ok(counts.b > 1550 && counts.b < 2050, `unexpected weight b=${counts.b}`)
  assert.ok(counts.c > 3300 && counts.c < 3900, `unexpected weight c=${counts.c}`)

  const userA = seedAccount(database, 1, '张三丰')
  const userB = seedAccount(database, 2, 'Egger0')

  const upcomingState = await getNewyear2027State(db, null, beforeStart, defaultConfig)
  assert.equal(upcomingState.status, 'upcoming')
  assert.equal(upcomingState.viewer.signedIn, false)
  assert.deepEqual(
    upcomingState.prizes.map(p => [p.stockLeft, p.weight]),
    [
      [1, 400],
      [1, 400],
      [5, 250],
      [2, 100],
      [50, 1800],
      [null, 200],
      [null, 1000],
      [null, 5850],
    ],
  )
  const initial = await stardustBalance(db, userA)
  assert.equal(upcomingState.winnerList.length, 0)

  const rejectedEarly = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'req_early_0001',
    now: beforeStart,
    config: defaultConfig,
  })
  assert.equal(rejectedEarly.ok, false)
  assert.equal(rejectedEarly.code, 'ACTIVITY_NOT_STARTED')

  const rejectedLate = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'req_late_0001',
    now: afterEnd,
    config: defaultConfig,
  })
  assert.equal(rejectedLate.ok, false)
  assert.equal(rejectedLate.code, 'ACTIVITY_ENDED')

  const badReq = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'short',
    now: exactStart,
    config: defaultConfig,
  })
  assert.equal(badReq.ok, false)
  assert.equal(badReq.code, 'INVALID_REQUEST')

  const draw1 = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'req_userA_draw_01',
    now: exactStart,
    config: defaultConfig,
    randomInt: () => 0,
  })
  assert.equal(draw1.ok, true)
  assert.equal(draw1.idempotent, false)
  assert.equal(draw1.tier, 'gold')
  assert.equal(draw1.prize.stockLeft, 0)
  assert.equal(draw1.remainingDraws, 2)

  const replay1 = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'req_userA_draw_01',
    now: exactStart + 1000,
    config: defaultConfig,
  })
  assert.equal(replay1.ok, true)
  assert.equal(replay1.idempotent, true)
  assert.equal(replay1.record.id, draw1.record.id)
  assert.equal(replay1.prize.id, draw1.prize.id)
  assert.equal(replay1.remainingDraws, 2)

  const crossUserConflict = await executeNewyear2027Draw(db, {
    userId: userB,
    requestId: 'req_userA_draw_01',
    now: exactStart + 2000,
    config: defaultConfig,
  })
  assert.equal(crossUserConflict.ok, false)
  assert.equal(crossUserConflict.code, 'REQUEST_ID_CONFLICT')

  const draw2 = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'req_userA_draw_02',
    now: exactStart + 3000,
    config: defaultConfig,
    randomInt: () => 400,
  })
  assert.equal(draw2.ok, true)
  assert.equal(draw2.prize.id, 'ny2027-stars-66')
  assert.equal(draw2.record.redeemed, true)
  assert.equal(await stardustBalance(db, userA), initial + 66)
  assert.equal(draw2.remainingDraws, 1)

  const draw3 = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'req_userA_draw_03',
    now: lastMillisecond,
    config: defaultConfig,
    randomInt: () => 0,
  })
  assert.equal(draw3.ok, true)
  assert.equal(draw3.prize.id, 'ny2027-stars-66')
  assert.equal(draw3.prize.stockLeft, null)
  assert.equal(draw3.remainingDraws, 0)

  const draw4 = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'req_userA_draw_04',
    now: lastMillisecond,
    config: defaultConfig,
  })
  assert.equal(draw4.ok, false)
  assert.equal(draw4.code, 'DRAW_LIMIT_REACHED')
  assert.equal(draw4.remainingDraws, 0)

  const postEndReplay = await executeNewyear2027Draw(db, {
    userId: userA,
    requestId: 'req_userA_draw_03',
    now: afterEnd + 5000,
    config: defaultConfig,
  })
  assert.equal(postEndReplay.ok, true)
  assert.equal(postEndReplay.idempotent, true)
  assert.equal(postEndReplay.record.id, draw3.record.id)

  assert.equal(await stardustBalance(db, userA), initial + 132)
  assert.throws(
    () =>
      database
        .prepare(
          `INSERT INTO newyear_2027_draw
  (id,user_id,prize_id,tier,draw_number,created_at,request_id)
  VALUES (?,?,'ny2027-mat-large','gold',4,?,'direct_second_limited')`,
        )
        .run('Z'.repeat(43), userA, exactStart),
    /limited_already_won/,
  )
  for (let userIndex = 3; userIndex <= 61; userIndex += 1) {
    const hit = userIndex === 3 ? 400 : userIndex <= 8 ? 800 : userIndex <= 10 ? 1050 : 1150
    const uid = seedAccount(database, userIndex, `玩家${userIndex}号`)
    for (let k = 1; k <= 3; k += 1) {
      const res = await executeNewyear2027Draw(db, {
        userId: uid,
        requestId: `req_deplete_${userIndex}_${k}`,
        now: exactStart + userIndex * 100 + k,
        config: defaultConfig,
        randomInt: () => hit,
      })
      assert.equal(res.ok, true)
      assert.equal(res.prize.isFallback, k > 1 || userIndex === 61)
    }
  }

  const endedState = await getNewyear2027State(
    db,
    { accountId: userA, displayName: '张三丰' },
    afterEnd,
    defaultConfig,
  )
  assert.equal(endedState.status, 'ended')
  assert.equal(endedState.myDraws.length, 3)
  assert.equal(endedState.winnerList.length, 180)
  assert.equal(endedState.winnerList[0].tier, 'gold')
  assert.equal(endedState.winnerList[0].maskedNickname, '张*丰')

  const limitedRemaining = endedState.prizes
    .filter(prize => !prize.isFallback)
    .map(prize => prize.stockLeft)
  assert.deepEqual(limitedRemaining, [0, 0, 0, 0, 0])

  const fallbackDraws = database
    .prepare("SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE prize_id = 'ny2027-stars-66'")
    .get().count
  assert.equal(fallbackDraws, 121)

  assert.throws(
    () =>
      database
        .prepare("UPDATE newyear_2027_prize SET stock_left = -1 WHERE id = 'ny2027-cushion'")
        .run(),
    /CHECK constraint failed/i,
  )
  assert.throws(
    () =>
      database
        .prepare(
          `INSERT INTO newyear_2027_draw
            (id, user_id, prize_id, tier, draw_number, created_at, request_id, redeemed)
           VALUES ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', ?, 'ny2027-cushion', 'gold', 1, ?, 'req_direct_bypass_01', 0)`,
        )
        .run(userB, exactStart),
    /newyear_2027_prize_unavailable/i,
  )

  const beforeStars = await stardustBalance(db, userB)
  for (const [roll, amount] of [
    [2950, 2027],
    [4149, 288],
    [9999, 66],
  ]) {
    const result = await executeNewyear2027Draw(db, {
      userId: userB,
      requestId: 'star_roll_' + roll,
      now: exactStart,
      config: defaultConfig,
      randomInt: () => roll,
    })
    assert.equal(result.prize.id, 'ny2027-stars-' + amount)
    assert.equal(result.record.redeemed, true)
  }
  assert.equal(await stardustBalance(db, userB), beforeStars + 2027 + 288 + 66)
  const replacedPrizes = [
    {
      ...NEWYEAR_2027_PRIZES[0],
      id: 'ny2027-real-gold',
      name: '定制外设礼盒',
      stockTotal: 2,
      weight: 5,
    },
    { ...NEWYEAR_2027_PRIZES.at(-1), weight: 995 },
  ]
  const replacedState = await getNewyear2027State(
    db,
    null,
    exactStart,
    defaultConfig,
    replacedPrizes,
  )
  assert.deepEqual(
    replacedState.prizes.map(prize => ({ id: prize.id, stockLeft: prize.stockLeft })),
    [
      { id: 'ny2027-real-gold', stockLeft: 2 },
      { id: 'ny2027-stars-66', stockLeft: null },
    ],
  )

  console.log('newyear 2027 lottery integration tests passed')
} finally {
  database.close()
}
