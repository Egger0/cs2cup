import assert from 'node:assert/strict'
import { syncProFixtures } from '../lib/pro-fixture-sync.ts'
import { listProFixtures } from '../lib/pro-fixtures.ts'
import { listProFixtures } from '../lib/pro-fixtures.ts'
import {
  closedProOdds,
  proStardustBoard,
  proStardustMatches,
  sendProStardustResults,
} from '../lib/pro-stardust.ts'
import { PANDA_STARDUST_START, syncPandaStardust } from '../lib/pro-stardust-pandascore.ts'
import { syncPinnacleStardust } from '../lib/pro-stardust-pinnacle.ts'
import { finishProStardustMatch } from '../lib/pro-stardust-sync.ts'
import { proStardustMatchCard } from '../lib/qq-today-fixtures.ts'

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
  database.exec('DELETE FROM pro_fixture_snapshot')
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
    {
      ...panda,
      id: 301,
      scheduled_at: new Date(Date.parse(scheduledAt) + 8 * 60 * 60_000).toISOString(),
    },
    { ...panda, id: 302, scheduled_at: new Date(midnight - 15_000).toISOString() },
  ]
  let terminal = []
  let running = []
  let pandaCalls = 0
  const requestPanda = async url => {
    pandaCalls++
    const address = new URL(url)
    assert.equal(address.host, 'api.pandascore.co')
    if (address.pathname.endsWith('/upcoming')) return Response.json(upcoming)
    if (address.pathname.endsWith('/running')) return Response.json(running)
    assert.equal(address.searchParams.get('filter[status]'), 'finished,canceled,postponed')
    return Response.json(terminal)
  }
  const syncPanda = (at, scheduled = false) =>
    syncProFixtures(db, {}, 'panda-test-key', requestPanda, at, scheduled, async updates => {
      const { settled } = await syncPandaStardust(db, updates, at)
      if (settled.length) await sendProStardustResults(db, bot, group, at, settled)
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
  database
    .prepare('INSERT INTO pro_stardust_odds VALUES (299, 2000, 2000, ?, ?)')
    .run(Date.parse(scheduledAt), Date.parse(scheduledAt))
  assert.equal(await place(web(0), 'A', 10, 299, midnight - 90_000), 2000)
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
  assert.equal(await place(web(0), 'A', webStake, pandaWinner, midnight), 'odds')
  const market = (start, price) => ({
    kind: 'game',
    start_time: start,
    status: 'scheduled',
    live: false,
    participants: [
      { id: 'b', name: 'Bravo Esports' },
      { id: 'a', name: 'Team Alpha' },
    ],
    books: [
      {
        key: 'pinnacle',
        markets: [
          {
            key: 'moneyline',
            period: 'game',
            main: true,
            updated_at: new Date(midnight - 1000).toISOString(),
            outcomes: [
              { name: 'Team Alpha', participant_id: 'a', price },
              { name: 'Bravo', participant_id: 'a', price: '2.250' },
            ],
          },
        ],
      },
    ],
  })
  const refreshOdds = (price, at = midnight) =>
    syncPinnacleStardust(db, 'local-key', at, async (url, { headers, redirect }) => {
      assert.equal(url.searchParams.get('books'), 'pinnacle')
      assert.equal(headers.Authorization, 'Bearer local-key')
      assert.equal(redirect, 'manual')
      return Response.json({
        events: [market(scheduledAt, price), market(upcoming[1].scheduled_at, '1.755')],
      })
    })
  assert.deepEqual(await refreshOdds('1.685'), { checked: 2, quoted: 2 })
  assert.equal((await proStardustBoard(db, pandaWinner, null, midnight)).match.oddsB, 2250)
  assert.equal(await place(web(0), 'A', 434, pandaWinner, midnight), 'rejected')
  assert.equal(await place(web(0), 'A', webStake, pandaWinner, midnight), 1685)
  assert.equal(await place(web(0), 'A', 289, pandaCanceled, midnight), 'rejected')
  assert.equal(await place(qq, 'A', qqStake, pandaCanceled, midnight), 1755)
  assert.equal(await place(web(2), 'B', 10, pandaWinner, midnight + 20 * 60_000), 'odds')
  await refreshOdds('1.875', midnight + 15 * 60_000)
  assert.equal(
    (await proStardustBoard(db, pandaWinner, account[0], midnight + 15 * 60_000)).mine.oddsMilli,
    1685,
  )
  await syncPinnacleStardust(db, 'local-key', midnight + 16 * 60_000, async () =>
    Response.json({ events: [] }),
  )
  assert.equal(
    (await proStardustBoard(db, pandaWinner, null, midnight + 16 * 60_000)).match.oddsA,
    null,
  )
  const { fixtures } = await listProFixtures(db, midnight)
  assert.equal((await closedProOdds(db, fixtures, midnight + 16 * 60_000)).size, 0)
  const closingQuotes = await closedProOdds(db, fixtures, Date.parse(scheduledAt))
  assert.deepEqual(closingQuotes.get(300), [1875, 2250])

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
  assert.equal((await proStardustBoard(db, pandaWinner, account[0])).mine.payout, 244)
  assert.equal(messages.length, initialMessages + 2)
  assert.match(messages[initialMessages + 1], /返还 244 星尘/)
  await syncPanda(resolvedAt + 120_000)
  assert.equal(messages.length, initialMessages + 2)
  assert.deepEqual(await sync(resolvedAt + 120_000), { seen: 0, updated: 0 })

  terminal = []
  const rescheduledAt = Date.parse(scheduledAt) + 12 * 60 * 60_000
  const newStart = new Date(rescheduledAt).toISOString()
  upcoming = [{ ...panda, id: 305, scheduled_at: newStart }]
  await syncPanda(resolvedAt + 180_000)
  const reloaded = database.prepare('SELECT * FROM pro_stardust_match WHERE pandascore_id = 305')
  const fresh = reloaded.get()
  database
    .prepare('INSERT INTO pro_stardust_odds VALUES (?, 2000, 2000, ?, ?)')
    .run(fresh.id, rescheduledAt, rescheduledAt)
  const delayed = { ...upcoming[0], scheduled_at: new Date(rescheduledAt + 3600_000).toISOString() }
  upcoming = [delayed]
  await syncPanda(resolvedAt + 240_000)
  assert.equal(reloaded.get().closes_at, rescheduledAt + 3600_000)
  assert.equal((await proStardustBoard(db, fresh.id, null, resolvedAt)).match.oddsA, null)
  upcoming = []
  terminal = [{ ...delayed, status: 'canceled' }]
  await syncPanda(resolvedAt + 300_000)
  assert.ok(reloaded.get().settled_at)
  terminal = []
  upcoming = [
    {
      ...delayed,
      opponents: [panda.opponents[0], { type: 'Team', opponent: { id: 21, name: 'Delta' } }],
    },
    { ...panda, id: 301, scheduled_at: newStart },
  ]
  await syncPanda(resolvedAt + 360_000)
  assert.equal(reloaded.get().id, fresh.id)
  assert.equal(reloaded.get().settled_at, null)
  assert.equal(reloaded.get().team_b, 'Delta')
  assert.equal((await proStardustBoard(db, pandaCanceled, account[1])).mine.payout, qqStake)
  assert.equal(messages.length, initialMessages + 2)

  const oldStart = midnight + (19 * 60 + 30) * 60_000
  const lateStart = oldStart + 3600_000
  const oldSchedule = { ...panda, id: 306, scheduled_at: new Date(oldStart).toISOString() }
  const lateSchedule = { ...oldSchedule, scheduled_at: new Date(lateStart).toISOString() }
  upcoming = [oldSchedule]
  await syncPanda(oldStart - 15 * 60_000)
  const matchId = database
    .prepare('SELECT id FROM pro_stardust_match WHERE pandascore_id = 306')
    .get().id
  const quoteAt = (start, price) => async () =>
    Response.json({ events: [market(new Date(start).toISOString(), price)] })
  await syncPinnacleStardust(db, 'local-key', oldStart - 10 * 60_000, quoteAt(oldStart, '1.685'))
  assert.equal(await place(web(2), 'A', 10, matchId, oldStart - 9 * 60_000), 1685)

  const delayedAt = oldStart + 60_000
  upcoming = [lateSchedule]
  await syncPinnacleStardust(db, 'local-key', oldStart - 1000, async () => {
    await syncPanda(delayedAt, true)
    return quoteAt(oldStart, '1.755')()
  })
  const { fixtures } = await listProFixtures(db, delayedAt)
  assert.equal(fixtures[0]?.scheduled_at, lateSchedule.scheduled_at)
  assert.equal(
    database.prepare('SELECT 1 FROM pro_stardust_odds WHERE match_id = ?').get(matchId),
    undefined,
  )
  const delayedBoard = await proStardustBoard(db, matchId, account[2], delayedAt)
  assert.equal(delayedBoard.match.closesAt, lateStart)
  assert.equal(delayedBoard.match.oddsA, null)
  assert.equal(delayedBoard.mine.oddsMilli, 1685)
  assert.equal(await place(qq, 'A', 10, matchId, delayedAt), 'odds')

  await syncPinnacleStardust(db, 'local-key', delayedAt, quoteAt(lateStart, '1.875'))
  assert.match(await proStardustMatchCard(db, undefined, undefined, delayedAt), /12月3日 20:30/)
  assert.equal(await place(qq, 'A', 10, matchId, delayedAt + 1000), 1875)

  upcoming = []
  const actualStart = delayedAt + 60_000
  running = [
    {
      ...lateSchedule,
      scheduled_at: new Date(actualStart).toISOString(),
      status: 'running',
      results: [
        { team_id: 17, score: 0 },
        { team_id: 19, score: 0 },
      ],
    },
  ]
  await syncPanda(actualStart)
  assert.equal((await proStardustBoard(db, matchId, null, actualStart)).match.closesAt, actualStart)
  assert.equal(await place(web(0), 'A', 10, matchId, actualStart), 'rejected')
  running = []
  upcoming = [lateSchedule]
  await syncPanda(actualStart + 60_000)
  assert.equal((await proStardustBoard(db, matchId, null, actualStart)).match.closesAt, actualStart)
}
