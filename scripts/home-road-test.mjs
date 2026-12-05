import assert from 'node:assert/strict'

import { homeRoad } from '../lib/home-road.ts'

const team = (id, name) => ({ id, name })
const match = (id, round, slot, label, a, b, winner, sources = [null, null]) => ({
  id,
  round,
  slot,
  roundLabel: label,
  teamAId: a,
  teamBId: b,
  sourceMatchAId: sources[0],
  sourceMatchBId: sources[1],
  winnerTeamId: winner,
  scoreA: winner === null ? null : 2,
  scoreB: winner === null ? null : 1,
})
const current = { slug: '2026-nlc', title: '2026 NLC 校园杯', status: 'running' }
const teams = [team(1, 'Falcons'), team(2, 'Mirage'), team(3, 'Night Owls'), team(4, 'Vertex')]
const finished = {
  slug: '2025-nlc',
  title: '2025 NLC 校园杯',
  status: 'finished',
  season: '2025',
  edition: 0,
  championName: '牛牛大大队',
}

const live = homeRoad(
  current,
  [
    match(1, 0, 0, '半决赛', 1, 4, 1),
    match(2, 0, 1, '半决赛', 2, 3, null),
    match(3, 1, 0, '决赛', null, null, null, [1, 2]),
  ],
  teams,
  [finished],
)
assert.equal(live.kind, 'live')
assert.deepEqual(
  live.rounds.map(round => round.label),
  ['半决赛', '决赛'],
)
assert.deepEqual(live.rounds[0].matches, [
  [
    { name: 'Falcons', out: false },
    { name: 'Vertex', out: true },
  ],
  [
    { name: 'Mirage', out: false },
    { name: 'Night Owls', out: false },
  ],
])
assert.deepEqual(live.rounds[1].matches, [
  [
    { name: 'Falcons', out: false },
    { name: '待定', out: false },
  ],
])
assert.equal(live.champion, null)

const decided = homeRoad(
  current,
  [match(1, 0, 0, '半决赛', 1, 4, 1), match(3, 1, 0, '决赛', 1, 2, 2)],
  teams,
  [],
)
assert.equal(decided.champion, 'Mirage')

const bye = { ...match(9, 0, 2, '首轮', 3, null, 3), scoreA: null, scoreB: null }
assert.equal(homeRoad(current, [bye], teams, [finished]).kind, 'past')

assert.deepEqual(homeRoad(null, [], [], [finished]), {
  kind: 'past',
  title: '2025 NLC 校园杯',
  slug: '2025-nlc',
  champion: '牛牛大大队',
})
assert.equal(homeRoad(null, [], [], [{ ...finished, championName: null }]), null)

console.log('home road tests passed')
