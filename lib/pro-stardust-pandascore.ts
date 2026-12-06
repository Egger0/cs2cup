import type { IdentityDatabase, IdentityStatement } from './identity/internal/contracts.ts'
import type { ProFixture } from './pro-fixtures.ts'
import { finishProStardustMatch } from './pro-stardust-sync.ts'

const DAY = 86_400_000
export const PANDA_STARDUST_START = Date.parse('2026-12-03T00:00:00+08:00')
const UNBET_FIXTURE = `pro_stardust_match.score_a IS NULL
  AND pro_stardust_match.pandascore_started_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM pro_stardust_pick WHERE match_id = pro_stardust_match.id)
  AND NOT EXISTS (SELECT 1 FROM pro_stardust_delivery WHERE match_id = pro_stardust_match.id)`

export type PandaStardustUpdate =
  | { id: number; status: 'canceled' | 'postponed' }
  | {
      id: number
      status: ProFixture['status']
      fixture: ProFixture
      eventId?: number
      winnerId?: number | null
      forfeit?: boolean
      endsAt: number
    }

interface OpenMatch {
  id: number
  pandaId: number
  eventId: string
  teamA: string
  teamB: string
  bestOf: number
  closesAt: number
  startedAt: number | null
}

export function hasStartingPandaStardustMatch(database: IdentityDatabase, now: number) {
  return database
    .prepare(
      'SELECT 1 FROM pro_stardust_match WHERE pandascore_id IS NOT NULL AND settled_at IS NULL AND closes_at <= ? LIMIT 1',
    )
    .bind(now + 60_000)
    .first()
}

export async function syncPandaStardust(
  database: IdentityDatabase,
  updates: PandaStardustUpdate[],
  now: number,
) {
  const { results: pending } = await database
    .prepare(
      `SELECT id, pandascore_id AS pandaId, event_id AS eventId, team_a_id AS teamA,
              team_b_id AS teamB, best_of AS bestOf, closes_at AS closesAt,
              pandascore_started_at AS startedAt
       FROM pro_stardust_match WHERE pandascore_id IS NOT NULL AND settled_at IS NULL`,
    )
    .bind()
    .all<OpenMatch>()
  const open = new Map(pending.map(match => [match.pandaId, match]))
  const writes: IdentityStatement[] = [
    database
      .prepare(
        `UPDATE pro_stardust_match AS m SET settled_at = ?
         WHERE pandascore_id IS NULL AND settled_at IS NULL AND closes_at >= ?
           AND NOT EXISTS (SELECT 1 FROM pro_stardust_pick WHERE match_id = m.id)`,
      )
      .bind(now, PANDA_STARDUST_START),
  ]
  const settled: number[] = []
  let rescheduled = false
  const schedules: IdentityStatement[] = []
  for (const update of updates) {
    const old = open.get(update.id)
    if (!('fixture' in update)) {
      if (old && update.status === 'canceled') {
        writes.push(finishProStardustMatch(database, old.id, now))
        settled.push(old.id)
      } else if (old && old.closesAt > now) {
        writes.push(closeMatch(database, old.id, now))
      }
      continue
    }

    const { fixture, eventId, winnerId, forfeit, endsAt } = update
    const [a, b] = fixture.teams
    const startsAt = Date.parse(fixture.scheduled_at)
    if (!eventId || !Number.isSafeInteger(eventId) || eventId < 1) continue
    const tournament = String(eventId)
    const forward = old?.teamA === String(a.id) && old.teamB === String(b.id)
    const reverse = old?.teamA === String(b.id) && old.teamB === String(a.id)
    const changed = old
      ? old.eventId !== tournament || old.bestOf !== fixture.best_of || (!forward && !reverse)
      : true
    if (
      old &&
      !changed &&
      !forfeit &&
      old.startedAt === null &&
      update.status === 'upcoming' &&
      startsAt > now &&
      startsAt !== old.closesAt
    ) {
      const sameSchedule = `id = ? AND closes_at = ? AND settled_at IS NULL
        AND pandascore_started_at IS NULL
        AND (SELECT synced_at FROM pro_fixture_snapshot WHERE id = 1) = ?`
      writes.push(
        database
          .prepare(
            `UPDATE pro_stardust_odds SET closes_at = ?, valid_until = min(valid_until, ?)
             WHERE match_id IN (
               SELECT id FROM pro_stardust_match WHERE ${sameSchedule}
             )`,
          )
          .bind(startsAt, now, old.id, old.closesAt, now),
        database
          .prepare(`UPDATE pro_stardust_match SET closes_at = ? WHERE ${sameSchedule}`)
          .bind(startsAt, old.id, old.closesAt, now),
      )
      rescheduled = true
      continue
    }
    if (
      update.status === 'upcoming' &&
      !forfeit &&
      startsAt >= PANDA_STARDUST_START &&
      startsAt > now &&
      startsAt <= now + DAY &&
      [1, 3, 5].includes(fixture.best_of) &&
      changed
    ) {
      writes.push(
        database
          .prepare(
            `DELETE FROM pro_stardust_odds WHERE match_id IN (
               SELECT id FROM pro_stardust_match WHERE pandascore_id = ? AND ${UNBET_FIXTURE}
             )`,
          )
          .bind(update.id),
      )
      schedules.push(
        database
          .prepare(
            `INSERT INTO pro_stardust_match
                 (pandascore_id, event_id, event, team_a_id, team_b_id, team_a, team_b, best_of, closes_at)
               SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
               WHERE NOT EXISTS (
                 SELECT 1 FROM pro_stardust_match AS legacy
                 WHERE legacy.pandascore_id IS NULL AND legacy.settled_at IS NULL
                   AND legacy.closes_at >= ?
                   AND EXISTS (SELECT 1 FROM pro_stardust_pick WHERE match_id = legacy.id)
               )
               ON CONFLICT(pandascore_id) WHERE pandascore_id IS NOT NULL DO UPDATE SET
                 event_id = excluded.event_id, event = excluded.event,
                 team_a_id = excluded.team_a_id, team_b_id = excluded.team_b_id,
                 team_a = excluded.team_a, team_b = excluded.team_b, best_of = excluded.best_of,
                 closes_at = excluded.closes_at, settled_at = NULL
               WHERE ${UNBET_FIXTURE}`,
          )
          .bind(
            update.id,
            tournament,
            fixture.tournament,
            String(a.id),
            String(b.id),
            a.name,
            b.name,
            fixture.best_of,
            startsAt,
            PANDA_STARDUST_START,
          ),
      )
    }
    if (!old) continue
    if (forfeit || changed) {
      writes.push(finishProStardustMatch(database, old.id, now))
      settled.push(old.id)
    } else if (
      update.status === 'finished' &&
      fixture.score &&
      endsAt >= old.closesAt &&
      endsAt <= now
    ) {
      const [left, right] = fixture.score
      if (winnerId !== (left > right ? a.id : b.id)) continue
      writes.push(
        finishProStardustMatch(
          database,
          old.id,
          now,
          forward ? left : right,
          forward ? right : left,
        ),
      )
      settled.push(old.id)
    } else if (
      update.status === 'running' ||
      (update.status === 'upcoming' && startsAt < old.closesAt)
    ) {
      const running = update.status === 'running'
      writes.push(closeMatch(database, old.id, running ? now : startsAt, running ? now : null))
    }
  }
  await database.batch([...writes, ...schedules])
  return { settled, rescheduled }
}

function closeMatch(
  database: IdentityDatabase,
  id: number,
  cutoff: number,
  startedAt: number | null = null,
) {
  return database
    .prepare(
      `UPDATE pro_stardust_match SET closes_at = min(closes_at, ?),
         pandascore_started_at = COALESCE(pandascore_started_at, ?)
       WHERE id = ? AND settled_at IS NULL`,
    )
    .bind(cutoff, startedAt, id)
}
