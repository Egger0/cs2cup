import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { syncNewyear2027Prizes } from '../lib/newyear-2027/queries.ts'
import { csrfRequestAllowed } from '../lib/csrf.ts'
import { executeNewyear2027Draw } from '../lib/newyear-2027/service.ts'
import { resolveNewyear2027Config } from '../lib/newyear-2027/window.ts'
import { applyMigrations, d1Adapter } from './sqlite-fixture.mjs'

function seedAccount(database, index, displayName) {
  const id = `NY2027ConcUsr${String(index).padStart(30, '0')}`
  const handle = `NY2027ConcHdl${String(index).padStart(30, '0')}`
  database
    .prepare(
      `INSERT INTO identity_account (id, webauthn_user_handle, display_name, status, verification_state, created_at, updated_at)
       VALUES (?, ?, ?, 'active', 'verified', ?, ?)`,
    )
    .run(id, handle, displayName, 1798700000000, 1798700000000)
  return id
}

const tempDir = await mkdtemp(join(tmpdir(), 'cs2cup-ny2027-'))
const dbPath = join(tempDir, 'lottery.sqlite')
const primary = new DatabaseSync(dbPath)
primary.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')

const secondaryConnections = []

try {
  await applyMigrations(primary)
  await syncNewyear2027Prizes(d1Adapter(primary))

  const config = resolveNewyear2027Config({})
  const activeTime = Date.parse('2027-01-01T12:00:00+08:00')

  const connections = [primary]
  for (let i = 0; i < 4; i += 1) {
    const conn = new DatabaseSync(dbPath)
    conn.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
    secondaryConnections.push(conn)
    connections.push(conn)
  }
  const adapters = connections.map(d1Adapter)

  const crowdUsers = Array.from({ length: 80 }, (_, idx) =>
    seedAccount(primary, idx + 1, `并发选手${idx + 1}`),
  )

  const crowdResults = await Promise.all(
    crowdUsers.map((userId, idx) =>
      executeNewyear2027Draw(adapters[idx % adapters.length], {
        userId,
        requestId: `req_crowd_storm_${String(idx).padStart(3, '0')}`,
        now: activeTime + idx,
        config,
        randomInt: () => (idx < 4 ? 0 : idx < 8 ? 400 : idx < 19 ? 800 : idx < 32 ? 1050 : 1150),
      }),
    ),
  )

  assert.equal(
    crowdResults.every(result => result.ok),
    true,
    'all 80 concurrent distinct-user draws must succeed via stock rollover and fallback',
  )

  const prizeRows = primary
    .prepare(
      'SELECT id, stock_total AS stockTotal, stock_left AS stockLeft, is_fallback AS isFallback FROM newyear_2027_prize WHERE active = 1',
    )
    .all()
  for (const row of prizeRows) {
    const drawn = primary
      .prepare('SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE prize_id = ?')
      .get(row.id).count
    if (row.isFallback === 1) {
      assert.equal(row.stockLeft, null)
    } else {
      assert.ok(row.stockLeft >= 0, `negative stock detected for ${row.id}`)
      assert.equal(row.stockTotal - row.stockLeft, drawn, `stock mismatch for ${row.id}`)
    }
  }
  assert.deepEqual(
    prizeRows
      .filter(row => !row.isFallback)
      .map(row => row.stockLeft)
      .sort(),
    [0, 0, 0, 0, 2],
  )
  assert.equal(crowdResults.filter(r => r.prize.id === 'ny2027-stars-66').length, 23)
  assert.equal(
    primary
      .prepare(
        "SELECT SUM(amount) AS total FROM stardust_adjustment WHERE id LIKE 'newyear-2027:%'",
      )
      .get().total,
    23 * 66,
  )

  const spamUser = seedAccount(primary, 99, '连点测试用户')
  const sameUserResults = await Promise.all(
    Array.from({ length: 15 }, (_, idx) =>
      executeNewyear2027Draw(adapters[idx % adapters.length], {
        userId: spamUser,
        requestId: `req_same_user_${String(idx).padStart(3, '0')}`,
        now: activeTime + 500 + idx,
        randomInt: () => 1150,
        config,
      }),
    ),
  )
  const succeeded = sameUserResults.filter(result => result.ok)
  const limitRejected = sameUserResults.filter(
    result => !result.ok && result.code === 'DRAW_LIMIT_REACHED',
  )
  assert.equal(succeeded.length, 3, 'same user must never exceed 3 draws under concurrency')
  assert.equal(limitRejected.length, 12)
  assert.equal(succeeded.filter(r => r.prize.id === 'ny2027-badge').length, 1)
  assert.equal(succeeded.filter(r => r.prize.id === 'ny2027-stars-66').length, 2)
  assert.equal(
    primary
      .prepare('SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE user_id = ?')
      .get(spamUser).count,
    3,
  )

  const idempotentUser = seedAccount(primary, 100, '幂等重试用户')
  const sameRequestResults = await Promise.all(
    Array.from({ length: 12 }, (_, idx) =>
      executeNewyear2027Draw(adapters[idx % adapters.length], {
        userId: idempotentUser,
        requestId: 'req_double_click_same_id',
        now: activeTime + 900 + idx,
        randomInt: () => 2950,
        config,
      }),
    ),
  )
  assert.equal(
    sameRequestResults.every(result => result.ok),
    true,
  )
  const uniqueRecordIds = new Set(sameRequestResults.map(result => result.record.id))
  assert.equal(uniqueRecordIds.size, 1, 'concurrent identical requestId must map to one record')
  assert.equal(
    primary
      .prepare(
        "SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE request_id = 'req_double_click_same_id'",
      )
      .get().count,
    1,
  )

  const credits = primary
    .prepare(
      "SELECT amount FROM stardust_adjustment WHERE account_id=? AND id LIKE 'newyear-2027:%'",
    )
    .all(idempotentUser)
  assert.deepEqual(
    credits.map(c => c.amount),
    [2027],
  )
  const raceUser = seedAccount(primary, 101, '限量奖并发测试')
  const race = await Promise.all(
    [1150, 1151, 1152].map((roll, i) =>
      executeNewyear2027Draw(adapters[i], {
        userId: raceUser,
        requestId: 'concurrent_limited_' + i,
        now: activeTime + 1200,
        config,
        randomInt: () => roll,
      }),
    ),
  )
  assert.equal(race.filter(r => r.ok && !r.prize.isFallback).length, 1)
  assert.equal(race.filter(r => r.ok && r.prize.id === 'ny2027-stars-66').length, 2)
  assert.equal(
    primary
      .prepare(
        "SELECT SUM(amount) AS amount FROM stardust_adjustment WHERE account_id=? AND id LIKE 'newyear-2027:%'",
      )
      .get(raceUser).amount,
    132,
  )

  const csrfEnv = { NEXT_PUBLIC_SITE_URL: 'https://cn.nbtesportsclub.online' }
  assert.equal(
    csrfRequestAllowed(
      new Request('https://cn.nbtesportsclub.online/api/newyear-2027/draw', {
        method: 'POST',
        headers: {
          origin: 'https://cn.nbtesportsclub.online',
          'sec-fetch-site': 'same-origin',
        },
      }),
      csrfEnv,
    ),
    true,
  )
  assert.equal(
    csrfRequestAllowed(
      new Request('https://cn.nbtesportsclub.online/api/newyear-2027/draw', {
        method: 'POST',
        headers: {
          origin: 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
      }),
      csrfEnv,
    ),
    false,
  )

  console.log('newyear 2027 lottery concurrency tests passed')
} finally {
  for (const conn of secondaryConnections) conn.close()
  primary.close()
  await rm(tempDir, { recursive: true, force: true })
}
