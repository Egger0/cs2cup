import type { IdentityDatabase } from './identity/internal/contracts.ts'
import type { ProFixture } from './pro-fixtures.ts'
import { PANDA_STARDUST_START } from './pro-stardust-pandascore.ts'
import { deliverQqGroupMessage, type QqGroupDelivery } from './qq-bot-api.ts'

export const PRO_STARDUST_MIN = 10
const MATCH_COLUMNS = `m.id, event, team_a AS teamA, team_b AS teamB, best_of AS bestOf,
  min(m.closes_at, COALESCE(o.closes_at, m.closes_at)) AS closesAt,
  settled_at AS settledAt, score_a AS scoreA, score_b AS scoreB,`
const MATCH_ODDS = `CASE WHEN o.valid_until > ? THEN o.odds_a END AS oddsA,
  CASE WHEN o.valid_until > ? THEN o.odds_b END AS oddsB`
const MATCH_FROM =
  'FROM pro_stardust_match AS m LEFT JOIN pro_stardust_odds AS o ON o.match_id = m.id'

export function formatProOdds(oddsMilli: number) {
  return (oddsMilli / 1000).toFixed(3).replace(/0$/, '')
}

const QQ_VIEWER = `FROM qq_account_link AS viewer
  JOIN identity_account AS account ON account.id = viewer.account_id AND account.status = 'active'
  WHERE viewer.group_openid = ? AND viewer.member_openid = ?`

export interface ProStardustMatch {
  id: number
  event: string
  teamA: string
  teamB: string
  bestOf: 1 | 3 | 5
  closesAt: number
  settledAt: number | null
  scoreA: number | null
  scoreB: number | null
  oddsA: number | null
  oddsB: number | null
}

export async function proStardustMatches(database: IdentityDatabase, now = Date.now()) {
  const { results } = await database
    .prepare(
      `SELECT ${MATCH_COLUMNS} ${MATCH_ODDS} ${MATCH_FROM}
     WHERE (m.closes_at >= ? OR (settled_at IS NULL AND m.closes_at < ?))
       AND (pandascore_id IS NOT NULL OR settled_at IS NULL OR m.closes_at < ?
         OR EXISTS (SELECT 1 FROM pro_stardust_pick WHERE match_id = m.id))
     ORDER BY CASE WHEN settled_at IS NULL AND closesAt > ? THEN 0 ELSE 1 END,
              CASE WHEN closesAt > ? THEN closesAt ELSE -closesAt END
     LIMIT 80`,
    )
    .bind(now, now, now - 7 * 86400_000, now, PANDA_STARDUST_START, now, now)
    .all<ProStardustMatch>()
  return results
}

export async function proStardustBoard(
  database: IdentityDatabase,
  matchId: number,
  accountId: string | null,
  now = Date.now(),
) {
  const [match, mine] = await Promise.all([
    database
      .prepare(`SELECT ${MATCH_COLUMNS} ${MATCH_ODDS} ${MATCH_FROM} WHERE m.id = ?`)
      .bind(now, now, matchId)
      .first<ProStardustMatch>(),
    accountId
      ? database
          .prepare(
            `SELECT winner_side AS winnerSide, score_a AS scoreA, score_b AS scoreB, stake, payout,
                    odds_milli AS oddsMilli
       FROM pro_stardust_pick WHERE match_id = ? AND account_id = ?`,
          )
          .bind(matchId, accountId)
          .first<{
            winnerSide: 'A' | 'B' | null
            scoreA: number
            scoreB: number
            stake: number
            payout: number | null
            oddsMilli: number
          }>()
      : null,
  ])
  if (!match) return null
  return { match, mine }
}

export async function placeProStardustPick(
  database: IdentityDatabase,
  input: {
    matchId: number
    stake: number
    winnerSide: 'A' | 'B'
  } & ({ accountId: string } | { group: string; member: string }),
  now = Date.now(),
) {
  const { matchId, stake, winnerSide } = input
  const valid =
    [matchId, stake].every(Number.isSafeInteger) &&
    matchId >= 1 &&
    stake >= PRO_STARDUST_MIN &&
    (winnerSide === 'A' || winnerSide === 'B')
  const qq = 'group' in input
  if (valid) {
    try {
      const inserted = await database
        .prepare(
          `INSERT INTO pro_stardust_pick
         (match_id, account_id, score_a, score_b, winner_side, stake, placed_at, odds_milli)
       SELECT ?, viewer.account_id, 0, 0, ?, ?, ?,
         COALESCE((SELECT CASE ? WHEN 'A' THEN odds_a ELSE odds_b END
                   FROM pro_stardust_odds WHERE match_id = ? AND valid_until > ? AND closes_at > ?), 0)
       ${qq ? QQ_VIEWER : 'FROM (SELECT ? AS account_id) AS viewer WHERE 1'}
       AND NOT EXISTS (
         SELECT 1 FROM pro_stardust_pick AS p WHERE p.match_id = ? AND p.account_id = viewer.account_id
       )
       RETURNING odds_milli AS oddsMilli`,
        )
        .bind(
          matchId,
          winnerSide,
          stake,
          now,
          winnerSide,
          matchId,
          now,
          now,
          ...(qq ? [input.group, input.member] : [input.accountId]),
          matchId,
        )
        .first<{ oddsMilli: number }>()
      if (inserted) return inserted.oddsMilli
    } catch (error) {
      if (/pro stardust pick rejected/.test(String(error))) return 'rejected'
      if (/pro_stardust_pick_odds/.test(String(error))) return 'odds'
      throw error
    }
  }
  if (
    qq &&
    !(await database.prepare(`SELECT 1 ${QQ_VIEWER}`).bind(input.group, input.member).first())
  )
    return 'unbound'
  return valid ? 'duplicate' : 'invalid'
}

export const PRO_PICK_MESSAGES = {
  invalid: '请选择 A 或 B，并填写不少于 10 的整数星尘。',
  duplicate: '你已经参与过这场比赛的竞猜。',
  rejected: '竞猜已截止、成员资格未通过，或星尘不足。',
  odds: '本场暂无有效的 Pinnacle 赛前赔率，请稍后再试。',
} as const

export function proPickConfirmation(oddsMilli: number, stake: number) {
  return `竞猜已记录，锁定 ${formatProOdds(oddsMilli)} 倍，猜中返还 ${Math.floor((stake * oddsMilli) / 1000)} 星尘（含本金）。`
}

export async function openQqProStardustMatches(
  database: IdentityDatabase,
  now: number,
  limit: number,
) {
  const { results } = await database
    .prepare(
      `SELECT ${MATCH_COLUMNS} o.odds_a AS oddsA, o.odds_b AS oddsB,
              pandascore_id AS pandaId, team_a_id AS teamAId, team_b_id AS teamBId
       ${MATCH_FROM}
       WHERE settled_at IS NULL AND m.closes_at > ? AND o.closes_at > ? AND o.valid_until > ?
       ORDER BY closesAt, m.id LIMIT ?`,
    )
    .bind(now, now, now, limit)
    .all<
      ProStardustMatch & {
        oddsA: number
        oddsB: number
        pandaId: number | null
        teamAId: string
        teamBId: string
      }
    >()
  return results
}

export async function closedProOdds(
  database: IdentityDatabase,
  fixtures: ProFixture[],
  now: number,
) {
  const { results } = await database
    .prepare(
      `SELECT m.pandascore_id AS fixtureId, m.team_a_id AS teamAId, m.team_b_id AS teamBId,
              o.odds_a AS oddsA, o.odds_b AS oddsB
       FROM pro_stardust_match m LEFT JOIN pro_stardust_odds o ON o.match_id = m.id
       WHERE m.pandascore_id IN (SELECT value FROM json_each(?))
         AND (min(m.closes_at, COALESCE(o.closes_at, m.closes_at)) <= ?
           OR m.pandascore_started_at IS NOT NULL OR m.score_a IS NOT NULL)
         AND (m.settled_at IS NULL OR m.score_a IS NOT NULL)
       ORDER BY m.pandascore_id`,
    )
    .bind(JSON.stringify(fixtures.map(match => match.external_id)), now)
    .all<{
      fixtureId: number
      teamAId: string
      teamBId: string
      oddsA: number | null
      oddsB: number | null
    }>()
    .catch(() => {
      console.warn('[qq-bot] today closed odds lookup unavailable')
      return { results: [] }
    })
  const closing = new Map<number, [number, number] | null>()
  for (const fixture of fixtures) {
    if (fixture.status !== 'upcoming' || Date.parse(fixture.scheduled_at) <= now)
      closing.set(fixture.external_id, null)
  }
  for (const { fixtureId, teamAId, teamBId, oddsA, oddsB } of results) {
    const match = fixtures.find(item => item.external_id === fixtureId)
    const [left, right] = match?.teams.map(team => String(team.id)) ?? []
    const pair = oddsA !== null && oddsB !== null
    if (left === teamAId && right === teamBId) closing.set(fixtureId, pair ? [oddsA, oddsB] : null)
    if (left === teamBId && right === teamAId) closing.set(fixtureId, pair ? [oddsB, oddsA] : null)
  }
  return closing
}

export async function qqProStardustBoard(database: IdentityDatabase, matchId: number) {
  const board = await proStardustBoard(database, matchId, null)
  if (!board) return '没有找到这个职业赛场次。'
  const { match } = board
  const title = `职业赛星尘榜 #${matchId}\nA ${match.teamA} vs B ${match.teamB}`
  if (match.settledAt === null) {
    return `${title}\n待结算 · 猜中按每笔锁定的赔率返还星尘（含本金）。`
  }
  if (match.scoreA === null || match.scoreB === null) return title + '\n比赛作废，星尘已全额退回。'
  const winnerSide = match.scoreA > match.scoreB ? 'A' : 'B'
  const result = `胜方 ${winnerSide === 'A' ? match.teamA : match.teamB} · 最终比分 ${match.scoreA}:${match.scoreB}`
  const { results } = await database
    .prepare(
      `SELECT a.display_name AS name, p.payout, p.stake
     FROM pro_stardust_pick AS p JOIN identity_account AS a ON a.id = p.account_id
     WHERE p.match_id = ? AND (p.winner_side = ? OR (
       p.winner_side IS NULL AND p.score_a = ? AND p.score_b = ?
     ))
     ORDER BY p.payout - p.stake DESC, p.placed_at, p.account_id LIMIT 8`,
    )
    .bind(matchId, winnerSide, match.scoreA, match.scoreB)
    .all<{ name: string; payout: number; stake: number }>()
  return [
    title,
    result,
    ...(results.length
      ? results.map(
          row =>
            `${row.name.replace(/[<>\u0000-\u001f]/g, ' ').slice(0, 30)} · 返还 ${row.payout} 星尘`,
        )
      : ['本场没有命中的竞猜。']),
  ].join('\n')
}

export async function sendProStardustResults(
  database: IdentityDatabase,
  config: QqGroupDelivery,
  group: string,
  now = Date.now(),
  matches?: number[],
) {
  const due =
    matches ??
    (
      await database
        .prepare(
          `SELECT match_id AS id FROM pro_stardust_delivery
         WHERE next_attempt_at <= ? ORDER BY next_attempt_at LIMIT 5`,
        )
        .bind(now)
        .all<{ id: number }>()
    ).results.map(row => row.id)
  for (const id of due) {
    const claimed = await database
      .prepare(
        `UPDATE pro_stardust_delivery SET attempts = attempts + 1,
         next_attempt_at = ? + min(attempts + 1, 8) * 15 * 60000
       WHERE match_id = ? AND next_attempt_at <= ? RETURNING match_id`,
      )
      .bind(now, id, now)
      .first()
    if (!claimed) continue
    try {
      const receipt = await deliverQqGroupMessage(
        config,
        group,
        await qqProStardustBoard(database, id),
      )
      console.info('[pro-stardust] QQ result api accepted', { id, ...receipt })
      await database.prepare('DELETE FROM pro_stardust_delivery WHERE match_id = ?').bind(id).run()
    } catch (error) {
      console.error('[pro-stardust] QQ result delivery failed', { id, error })
    }
  }
}
