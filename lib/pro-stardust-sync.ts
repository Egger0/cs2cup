import type { IdentityDatabase } from './identity/internal/contracts.ts'

const API = 'https://api.citoapi.com/api/v1/cs2'
const HOUR = 3_600_000
const DAY = 24 * HOUR
const MATCH_ID = /^cs2-match-([1-9]\d{0,8})$/
const EVENT_ID = /^cs2-event-[1-9]\d{0,8}$/
const TEAM_ID = /^cs2-team-[1-9]\d{0,8}$/
const CANCELED = new Set(['cancelled', 'canceled', 'forfeited'])

interface EventRow {
  id?: string
  tier?: string
}

interface MatchRow {
  id: string
  eventId: string
  eventName: string
  startsAt: string
  endsAt?: string | null
  bestOf: number
  status: string
  team1Id: string
  team2Id: string
  team1Name: string
  team2Name: string
  team1Score?: number | null
  team2Score?: number | null
  winnerTeamId?: string | null
  resultType?: string | null
  isForfeit?: boolean
}

interface Existing {
  id: number
  eventId: string
  teamA: string
  teamB: string
  bestOf: number
  closesAt: number
}

function label(value: unknown) {
  return typeof value === 'string'
    ? value
        .replace(/[<>\u0000-\u001f]/g, ' ')
        .trim()
        .slice(0, 105)
    : ''
}

async function list<Row>(
  path: string,
  params: Record<string, string>,
  key: string,
  request: typeof fetch,
) {
  const reply = await request(`${API}/${path}?${new URLSearchParams(params)}`, {
    headers: { 'x-api-key': key, Accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(12_000),
  })
  if (!reply.ok) throw new Error(`Cito HTTP ${reply.status}`)
  const body = (await reply.json()) as {
    success?: boolean
    data?: Row[]
    meta?: { total?: number }
  }
  if (!body.success || !Array.isArray(body.data)) throw new Error('Invalid Cito list')
  if (body.data.length >= Number(params.limit) || Number(body.meta?.total ?? 0) > body.data.length)
    throw new Error('Cito list exceeded the configured response window')
  return body.data
}

function finish(
  database: IdentityDatabase,
  id: number,
  now: number,
  scoreA: number | null = null,
  scoreB: number | null = null,
) {
  return database
    .prepare(
      `UPDATE pro_stardust_match SET settled_at = ?, score_a = ?, score_b = ?
     WHERE id = ? AND settled_at IS NULL`,
    )
    .bind(now, scoreA, scoreB, id)
}

export function expireProStardustMatches(database: IdentityDatabase, now = Date.now()) {
  return database
    .prepare(
      `UPDATE pro_stardust_match SET settled_at = ?
     WHERE settled_at IS NULL AND closes_at <= ?`,
    )
    .bind(now, now - 2 * DAY)
    .run()
}

export async function syncProStardust(
  database: IdentityDatabase,
  key: string,
  now = Date.now(),
  request = fetch,
) {
  const iso = (value: number) => new Date(value).toISOString()
  const feed = await database
    .prepare(
      'SELECT event_ids AS eventIds, refreshed_at AS refreshedAt FROM pro_stardust_event_feed WHERE id = 1',
    )
    .bind()
    .first<{ eventIds: string; refreshedAt: number }>()
  let eligible = new Set<string>(feed ? (JSON.parse(feed.eventIds) as string[]) : [])
  if (
    !feed ||
    new Date(feed.refreshedAt).getUTCDate() !== new Date(now).getUTCDate() ||
    now - feed.refreshedAt >= DAY
  ) {
    const events = await list<EventRow>(
      'events/calendar',
      {
        from: iso(now - DAY),
        to: iso(now + 2 * DAY),
        limit: '250',
      },
      key,
      request,
    )
    eligible = new Set(
      events
        .filter(
          event => event && event.tier?.toUpperCase() === 'S' && EVENT_ID.test(event.id ?? ''),
        )
        .map(event => event.id as string),
    )
    await database
      .prepare(
        `INSERT INTO pro_stardust_event_feed (id, event_ids, refreshed_at) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET event_ids = excluded.event_ids, refreshed_at = excluded.refreshed_at`,
      )
      .bind(JSON.stringify([...eligible]), now)
      .run()
  }
  const { results: pending } = await database
    .prepare(
      `SELECT id, event_id AS eventId, team_a_id AS teamA, team_b_id AS teamB,
            best_of AS bestOf, closes_at AS closesAt
     FROM pro_stardust_match WHERE settled_at IS NULL`,
    )
    .bind()
    .all<Existing>()
  if (!pending.length && !eligible.size) return { events: 0, seen: 0, updated: 0 }
  const rows = await list<MatchRow>(
    'matches',
    {
      from: iso(now - 2 * DAY),
      to: iso(now + DAY),
      limit: '200',
      fields:
        'id,eventId,eventName,startsAt,endsAt,bestOf,status,team1Id,team2Id,team1Name,team2Name,team1Score,team2Score,winnerTeamId,resultType,isForfeit',
    },
    key,
    request,
  )
  const open = new Map(pending.map(match => [match.id, match]))
  const writes = []
  for (const row of rows) {
    const id = Number(row && MATCH_ID.exec(row.id)?.[1])
    if (!id) continue
    const old = open.get(id)
    const closesAt = Date.parse(row.startsAt)
    const event = label(row.eventName)
    const a = label(row.team1Name)
    const b = label(row.team2Name)
    const validTeams =
      TEAM_ID.test(row.team1Id) && TEAM_ID.test(row.team2Id) && row.team1Id !== row.team2Id
    const forward = old?.teamA === row.team1Id && old.teamB === row.team2Id
    const reverse = old?.teamA === row.team2Id && old.teamB === row.team1Id
    if (
      old &&
      (old.eventId !== row.eventId ||
        CANCELED.has(row.status) ||
        (validTeams && !forward && !reverse) ||
        ([1, 3, 5].includes(row.bestOf) && old.bestOf !== row.bestOf))
    ) {
      writes.push(finish(database, id, now))
      open.delete(id)
    } else if (old && row.status === 'completed') {
      const endsAt = Date.parse(row.endsAt ?? '')
      const left = row.team1Score
      const right = row.team2Score
      if (row.isForfeit || row.resultType === 'forfeit' || row.resultType === 'partial_forfeit') {
        writes.push(finish(database, id, now))
        open.delete(id)
      } else if (
        (forward || reverse) &&
        old.bestOf === row.bestOf &&
        endsAt >= old.closesAt &&
        endsAt <= now &&
        typeof left === 'number' &&
        typeof right === 'number' &&
        Number.isInteger(left) &&
        Number.isInteger(right) &&
        Math.min(left, right) >= 0 &&
        left !== right &&
        Math.max(left, right) === Math.floor(old.bestOf / 2) + 1 &&
        row.winnerTeamId === (left > right ? row.team1Id : row.team2Id)
      ) {
        writes.push(finish(database, id, now, reverse ? right : left, reverse ? left : right))
        open.delete(id)
      }
    } else if (
      old &&
      (row.status === 'live' ||
        row.status === 'running' ||
        (row.status === 'upcoming' && closesAt < old.closesAt))
    ) {
      writes.push(
        database
          .prepare(
            'UPDATE pro_stardust_match SET closes_at = min(closes_at, ?) WHERE id = ? AND settled_at IS NULL',
          )
          .bind(row.status === 'upcoming' ? closesAt : now, id),
      )
    } else if (
      !old &&
      row.status === 'upcoming' &&
      eligible.has(row.eventId) &&
      [1, 3, 5].includes(row.bestOf) &&
      closesAt > now &&
      closesAt <= now + DAY &&
      validTeams &&
      event &&
      a &&
      b
    ) {
      writes.push(
        database
          .prepare(
            `INSERT INTO pro_stardust_match (id, event_id, event, team_a_id, team_b_id, team_a, team_b, best_of, closes_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
          )
          .bind(id, row.eventId, event, row.team1Id, row.team2Id, a, b, row.bestOf, closesAt),
      )
    }
  }
  if (writes.length) await database.batch(writes)
  return { events: eligible.size, seen: rows.length, updated: writes.length }
}
