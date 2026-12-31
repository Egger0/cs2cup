import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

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

const { csrfRequestAllowed } = await import('../lib/csrf.ts')
const { executeNewyear2027Draw } = await import('../lib/newyear-2027/service.ts')
const { resolveNewyear2027Config } = await import('../lib/newyear-2027/window.ts')
const { applyMigrations, d1Adapter } = await import('./sqlite-fixture.mjs')

function yieldingD1Adapter(database) {
  const base = d1Adapter(database)
  const pause = () => new Promise(resolve => setImmediate(resolve))
  return {
    prepare(query) {
      const prepared = base.prepare(query)
      return {
        bind(...values) {
          const bound = prepared.bind(...values)
          return {
            async first() {
              await pause()
              return bound.first()
            },
            async all() {
              await pause()
              return bound.all()
            },
            async run() {
              await pause()
              return bound.run()
            },
          }
        },
      }
    },
    async batch(statements) {
      await pause()
      return base.batch(statements)
    },
  }
}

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

  const config = resolveNewyear2027Config({})
  const activeTime = Date.parse('2027-01-01T12:00:00+08:00')

  const connections = [primary]
  for (let i = 0; i < 4; i += 1) {
    const conn = new DatabaseSync(dbPath)
    conn.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
    secondaryConnections.push(conn)
    connections.push(conn)
  }
  const adapters = connections.map(yieldingD1Adapter)

  const crowdUsers = Array.from({ length: 40 }, (_, idx) =>
    seedAccount(primary, idx + 1, `并发选手${idx + 1}`),
  )

  const crowdResults = await Promise.all(
    crowdUsers.map((userId, idx) =>
      executeNewyear2027Draw(adapters[idx % adapters.length], {
        userId,
        requestId: `req_crowd_storm_${String(idx).padStart(3, '0')}`,
        now: activeTime + idx,
        config,
        randomInt: () => 0,
      }),
    ),
  )

  assert.equal(
    crowdResults.every(result => result.ok),
    true,
    'all 40 concurrent distinct-user draws must succeed via stock rollover and fallback',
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
  assert.equal(
    primary
      .prepare("SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE prize_id = 'ny2027-gold-01'")
      .get().count,
    1,
  )
  assert.equal(
    primary
      .prepare("SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE prize_id = 'ny2027-red-01'")
      .get().count,
    3,
  )
  assert.equal(
    primary
      .prepare("SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE prize_id = 'ny2027-pink-01'")
      .get().count,
    8,
  )
  assert.equal(
    primary
      .prepare(
        "SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE prize_id = 'ny2027-purple-01'",
      )
      .get().count,
    20,
  )
  assert.equal(
    primary
      .prepare(
        "SELECT COUNT(*) AS count FROM newyear_2027_draw WHERE prize_id = 'ny2027-blue-fallback'",
      )
      .get().count,
    8,
  )

  const spamUser = seedAccount(primary, 99, '连点测试用户')
  const sameUserResults = await Promise.all(
    Array.from({ length: 15 }, (_, idx) =>
      executeNewyear2027Draw(adapters[idx % adapters.length], {
        userId: spamUser,
        requestId: `req_same_user_${String(idx).padStart(3, '0')}`,
        now: activeTime + 500 + idx,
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
