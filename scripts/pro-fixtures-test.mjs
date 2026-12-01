import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { createMigratedDatabase } from './sqlite-fixture.mjs'
import {
  listProFixtures,
  readProFixtureSnapshot,
  saveProFixtureSnapshot,
  validFixtureSignature,
} from '../lib/pro-fixtures.ts'

const now = Date.parse('2026-12-02T00:00:00Z')
const snapshot = {
  source: 'PandaScore',
  synced_at: new Date(now).toISOString(),
  fixtures: [
    {
      external_id: 17,
      league: 'Example League',
      series: '2026',
      tournament: 'Finals',
      scheduled_at: '2026-12-03T08:00:00Z',
      best_of: 3,
      teams: [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ],
    },
  ],
}
const bytes = Buffer.from(JSON.stringify(snapshot))
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
const signature = sign(null, bytes, privateKey).toString('hex')
assert.equal(validFixtureSignature(spki, bytes, signature), true)
assert.equal(validFixtureSignature(spki, Buffer.from('{}'), signature), false)
assert.equal(validFixtureSignature('invalid', bytes, signature), false)
assert.equal(readProFixtureSnapshot(snapshot, now + 3 * 3600000), null)
assert.equal(
  readProFixtureSnapshot(
    { ...snapshot, fixtures: [...snapshot.fixtures, ...snapshot.fixtures] },
    now,
  ),
  null,
)
const parsed = readProFixtureSnapshot(snapshot, now)
assert.equal(parsed.fixtures[0].league, 'Example League')

const sqlite = await createMigratedDatabase()
const database = {
  prepare(query) {
    const statement = sqlite.prepare(query)
    return {
      bind(...values) {
        return {
          async first() {
            return statement.get(...values) ?? null
          },
          async run() {
            return statement.run(...values)
          },
        }
      },
    }
  },
}

try {
  assert.deepEqual(await listProFixtures(database, now), { syncedAt: null, fixtures: [] })
  await saveProFixtureSnapshot(database, parsed)
  await saveProFixtureSnapshot(database, { syncedAt: now - 1000, fixtures: [] })
  assert.deepEqual(await listProFixtures(database, now), parsed)
  assert.deepEqual(await listProFixtures(database, now + 7 * 86400000), {
    syncedAt: now,
    fixtures: [],
  })
  await saveProFixtureSnapshot(database, { syncedAt: now + 1000, fixtures: [] })
  assert.deepEqual(await listProFixtures(database, now), { syncedAt: now + 1000, fixtures: [] })
} finally {
  sqlite.close()
}
console.log('Professional fixtures tests passed')
