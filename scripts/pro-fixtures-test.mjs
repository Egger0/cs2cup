import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { createMigratedDatabase } from './sqlite-fixture.mjs'
import { syncProFixtures } from '../lib/pro-fixture-sync.ts'
import { proEventLabel, proStageLabel } from '../lib/pro-fixture-labels.ts'
import {
  listProFixtures,
  proTeamLogoHref,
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
      tier: 's',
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

assert.equal(proEventLabel('PGL Major', 'Singapore 2026'), 'PGL 新加坡 Major 2026')
assert.equal(proEventLabel('CCT Europe', 'Series #16 2026'), 'CCT 2026 欧洲系列赛 第16季')
assert.equal(proEventLabel('ROG Journey', 'Winter 2026'), 'ROG 2026 冬季征途赛')
assert.equal(proStageLabel('Stage 3'), '第三阶段')
assert.equal(proStageLabel('Group B'), 'B 组')
assert.equal(proStageLabel('Playoffs'), '淘汰赛')

const rawFixture = snapshot.fixtures[0]
const logo = 'https://cdn-api.pandascore.co/images/team/image/1/alpha.png'
const withLogos = readProFixtureSnapshot(
  {
    ...snapshot,
    fixtures: [
      {
        ...rawFixture,
        teams: [
          { ...rawFixture.teams[0], image_url: logo },
          { ...rawFixture.teams[1], image_url: 'https://bad.example/images/team/image/2/logo.png' },
        ],
      },
    ],
  },
  now,
)
assert.equal(withLogos.fixtures[0].teams[0].image_url, logo)
assert.match(
  proTeamLogoHref(withLogos.fixtures[0].teams[0]),
  /^\/api\/pro-fixtures\/logos\/1\/[a-f0-9]{16}$/,
)
assert.equal(proTeamLogoHref(withLogos.fixtures[0].teams[1]), null)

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
  const teamLogo = 'https://cdn-api.pandascore.co/images/team/image/1/alpha.png'
  const vendor = {
    id: 17,
    scheduled_at: rawFixture.scheduled_at,
    match_type: 'best_of',
    status: 'not_started',
    number_of_games: 3,
    league: { name: 'Example League' },
    serie: { full_name: '2026' },
    tournament: { name: 'Finals', tier: 's' },
    opponents: [
      { type: 'Team', opponent: { ...rawFixture.teams[0], image_url: teamLogo } },
      { type: 'Team', opponent: rawFixture.teams[1] },
    ],
  }
  const live = {
    ...vendor,
    id: 19,
    scheduled_at: new Date(now - 1000).toISOString(),
    status: 'running',
    results: [
      { team_id: 2, score: 0 },
      { team_id: 1, score: 1 },
    ],
  }
  const finished = {
    ...live,
    id: 20,
    status: 'finished',
    results: [
      { team_id: 2, score: 2 },
      { team_id: 1, score: 1 },
    ],
  }
  let liveRows = [live]
  let pastRows = [finished]
  const objects = new Map()
  const fixtureRequest = async (url, options) => {
    if (String(url) === teamLogo) {
      return new Response(Uint8Array.of(1, 2, 3), {
        headers: { 'content-type': 'image/png', 'content-length': '3' },
      })
    }
    const path = new URL(url).pathname
    assert.equal(options.headers.Authorization, 'Bearer fixture-test-token')
    assert.equal(options.redirect, 'manual')
    if (path.endsWith('/running')) return Response.json(liveRows)
    if (path === '/csgo/matches') {
      assert.equal(new URL(url).searchParams.get('filter[status]'), 'finished,canceled,postponed')
      return Response.json(pastRows)
    }
    assert.equal(path, '/csgo/matches/upcoming')
    return Response.json([vendor, { ...vendor, id: 18, tournament: { name: 'A-tier', tier: 'a' } }])
  }
  const bucket = {
    async head(key) {
      return objects.get(key)
    },
    async put(key, body, options) {
      objects.set(key, { body, options })
    },
  }
  const output = await syncProFixtures(
    database,
    bucket,
    'fixture-test-token',
    fixtureRequest,
    now + 2000,
  )
  assert.deepEqual(output, { matches: 3, cached: 0, written: 1, failed: 0 })
  assert.deepEqual(
    await syncProFixtures(database, bucket, 'fixture-test-token', fixtureRequest, now + 3000),
    { matches: 3, cached: 1, written: 0, failed: 0 },
  )
  assert.deepEqual(
    (await listProFixtures(database, now)).fixtures.map(row => [
      row.external_id,
      row.status,
      row.score,
    ]),
    [
      [19, 'running', [1, 0]],
      [20, 'finished', [1, 2]],
      [17, 'upcoming', null],
    ],
  )
  liveRows = []
  pastRows = [finished, { ...finished, id: live.id }]
  await syncProFixtures(database, bucket, 'fixture-test-token', fixtureRequest, now + 60_000, true)
  assert.equal((await listProFixtures(database, now)).fixtures[1].status, 'finished')
  assert.equal(
    await syncProFixtures(
      database,
      bucket,
      'fixture-test-token',
      fixtureRequest,
      now + 120_000,
      true,
    ),
    null,
  )
} finally {
  sqlite.close()
}
console.log('Professional fixtures tests passed')
