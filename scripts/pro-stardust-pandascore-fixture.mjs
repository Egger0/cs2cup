import assert from 'node:assert/strict'
import { syncProFixtures } from '../lib/pro-fixture-sync.ts'
import {
  proStardustBoard,
  proStardustMatches,
  sendProStardustResults,
} from '../lib/pro-stardust.ts'
import { PANDA_STARDUST_START, syncPandaStardust } from '../lib/pro-stardust-pandascore.ts'
import { finishProStardustMatch } from '../lib/pro-stardust-sync.ts'

export async function assertPandaStardustCutover({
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
}) {
  const initialMessages = messages.length
  const midnight = PANDA_STARDUST_START
  assert.equal(midnight, Date.UTC(2026, 11, 2, 16))
  const scheduledAt = new Date(midnight + 45 * 60_000).toISOString()
  const panda = {
    id: 300,
    match_type: 'best_of',
    number_of_games: 3,
    scheduled_at: scheduledAt,
    status: 'not_started',
    league: { name: 'Example League' },
    tournament: { id: 1, tier: 's', name: 'Finals' },
    opponents: [
      { type: 'Team', opponent: { id: 17, name: 'Alpha' } },
      { type: 'Team', opponent: { id: 19, name: 'Bravo' } },
    ],
  }
  let upcoming = [
    panda,
    { ...panda, id: 301 },
    { ...panda, id: 302, scheduled_at: new Date(midnight - 15_000).toISOString() },
  ]
  let terminal = []
  let pandaCalls = 0
  const requestPanda = async url => {
    pandaCalls++
    const address = new URL(url)
    assert.equal(address.host, 'api.pandascore.co')
    if (address.pathname.endsWith('/upcoming')) return Response.json(upcoming)
    if (address.pathname.endsWith('/running')) return Response.json([])
    assert.equal(address.searchParams.get('filter[status]'), 'finished,canceled,postponed')
    return Response.json(terminal)
  }
  const syncPanda = (at, scheduled = false) =>
    syncProFixtures(db, {}, 'panda-test-key', requestPanda, at, scheduled, async updates => {
      const ids = await syncPandaStardust(db, updates, at)
      if (ids.length) await sendProStardustResults(db, bot, group, at, ids)
    })
  const unbetCito = database.prepare(
    'INSERT INTO pro_stardust_match (id, event_id, event, team_a_id, team_b_id, team_a, team_b, best_of, closes_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  unbetCito.run(
    300,
    'cs2-event-17',
    'Major test',
    'cs2-team-1',
    'cs2-team-2',
    'Alpha',
    'Bravo',
    3,
    Date.parse(scheduledAt),
  )
  unbetCito.run(
    299,
    'cs2-event-17',
    'Major test',
    'cs2-team-1',
    'cs2-team-2',
    'Alpha',
    'Bravo',
    3,
    Date.parse(scheduledAt),
  )
  assert.equal(await place(web(0), 'A', 10, 299, midnight - 90_000), 'ok')
  await syncPanda(midnight - 60_000)
  assert.equal(pandaCalls, 3)
  assert.equal((await proStardustBoard(db, 299, account[0])).mine.payout, null)
  assert.equal(
    database
      .prepare('SELECT count(*) AS n FROM pro_stardust_match WHERE pandascore_id IS NOT NULL')
      .get().n,
    0,
  )
  await finishProStardustMatch(db, 299, midnight - 30_000).run()
  await syncPanda(midnight)
  assert.equal(pandaCalls, 6)
  assert.ok((await proStardustBoard(db, 300, null)).match.settledAt !== null)
  assert.ok(!(await proStardustMatches(db, midnight)).some(row => row.id === 300))
  const pandaIds = database
    .prepare(
      'SELECT id, pandascore_id FROM pro_stardust_match WHERE pandascore_id IS NOT NULL ORDER BY pandascore_id',
    )
    .all()
  assert.deepEqual(
    pandaIds.map(row => row.pandascore_id),
    [300, 301],
  )
  const [pandaWinner, pandaCanceled] = pandaIds.map(row => row.id)
  assert.notEqual(pandaWinner, 300)
  database
    .prepare('INSERT INTO stardust_adjustment VALUES (?, ?, ?, ?, ?)')
    .run('larger-qq-balance', account[1], 1100, 'Test stakes above old limit', midnight)
  const webStake = 145
  const qqStake = 1201
  assert.equal(await place(web(0), 'A', 146, pandaWinner, midnight), 'rejected')
  assert.equal(await place(web(0), 'A', webStake, pandaWinner, midnight), 'ok')
  assert.equal(await place(web(0), 'A', 10, pandaCanceled, midnight), 'rejected')
  assert.equal(await place(qq, 'A', qqStake, pandaCanceled, midnight), 'ok')

  upcoming = []
  const resolvedAt = midnight + 63 * 60_000
  const finishPanda = {
    ...panda,
    status: 'finished',
    end_at: new Date(resolvedAt - 5000).toISOString(),
    opponents: [...panda.opponents].reverse(),
    results: [
      { team_id: 19, score: 1 },
      { team_id: 17, score: 2 },
    ],
    winner_id: 19,
  }
  terminal = [finishPanda, { ...panda, id: 301, status: 'canceled', forfeit: true }]
  await syncPanda(resolvedAt, true)
  assert.equal(pandaCalls, 9)
  assert.equal((await proStardustBoard(db, pandaWinner, account[0])).mine.payout, null)
  assert.equal((await proStardustBoard(db, pandaCanceled, account[1])).mine.payout, qqStake)
  assert.equal(messages.length, initialMessages + 1)
  assert.match(messages[initialMessages], /全额退回/)
  terminal[0] = { ...finishPanda, winner_id: 17 }
  await syncPanda(resolvedAt + 60_000, true)
  assert.equal(pandaCalls, 12)
  assert.equal((await proStardustBoard(db, pandaWinner, account[0])).mine.payout, webStake * 2)
  assert.equal(messages.length, initialMessages + 2)
  assert.match(messages[initialMessages + 1], /返还 290 星尘/)
  await syncPanda(resolvedAt + 120_000)
  assert.equal(messages.length, initialMessages + 2)
  assert.deepEqual(await sync(resolvedAt + 120_000), { seen: 0, updated: 0 })
}
