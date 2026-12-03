import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { PANDA_STARDUST_START } from './pro-stardust-pandascore.ts'
import { deliverQqGroupMessage, type QqGroupDelivery } from './qq-bot-api.ts'

export const PRO_STARDUST_MIN = 10
export const PRO_STARDUST_MULTIPLIER = '2.00'

const MATCH_COLUMNS = `id, event, team_a AS teamA, team_b AS teamB, best_of AS bestOf,
  closes_at AS closesAt, settled_at AS settledAt, score_a AS scoreA, score_b AS scoreB`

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
}

export async function proStardustMatches(database: IdentityDatabase, now = Date.now()) {
  const { results } = await database
    .prepare(
      `SELECT ${MATCH_COLUMNS} FROM pro_stardust_match AS m
     WHERE (closes_at >= ? OR (settled_at IS NULL AND closes_at < ?))
       AND (pandascore_id IS NOT NULL OR settled_at IS NULL OR closes_at < ?
         OR EXISTS (SELECT 1 FROM pro_stardust_pick WHERE match_id = m.id))
     ORDER BY CASE WHEN settled_at IS NULL AND closes_at > ? THEN 0 ELSE 1 END,
              CASE WHEN closes_at > ? THEN closes_at ELSE -closes_at END
     LIMIT 80`,
    )
    .bind(now - 7 * 86400_000, now, PANDA_STARDUST_START, now, now)
    .all<ProStardustMatch>()
  return results
}

export async function proStardustBoard(
  database: IdentityDatabase,
  matchId: number,
  accountId: string | null,
) {
  const [match, mine] = await Promise.all([
    database
      .prepare(`SELECT ${MATCH_COLUMNS} FROM pro_stardust_match WHERE id = ?`)
      .bind(matchId)
      .first<ProStardustMatch>(),
    accountId
      ? database
          .prepare(
            `SELECT winner_side AS winnerSide, score_a AS scoreA, score_b AS scoreB, stake, payout
       FROM pro_stardust_pick WHERE match_id = ? AND account_id = ?`,
          )
          .bind(matchId, accountId)
          .first<{
            winnerSide: 'A' | 'B' | null
            scoreA: number
            scoreB: number
            stake: number
            payout: number | null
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
          `INSERT INTO pro_stardust_pick (match_id, account_id, score_a, score_b, winner_side, stake, placed_at)
       SELECT ?, viewer.account_id, 0, 0, ?, ?, ?
       ${qq ? QQ_VIEWER : 'FROM (SELECT ? AS account_id) AS viewer WHERE 1'}
       AND NOT EXISTS (
         SELECT 1 FROM pro_stardust_pick AS p WHERE p.match_id = ? AND p.account_id = viewer.account_id
       )
       RETURNING account_id`,
        )
        .bind(
          matchId,
          winnerSide,
          stake,
          now,
          ...(qq ? [input.group, input.member] : [input.accountId]),
          matchId,
        )
        .first()
      if (inserted) return 'ok'
    } catch (error) {
      if (/pro stardust pick rejected/.test(String(error))) return 'rejected'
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
  ok: '胜方竞猜已记录。',
  invalid: '请选择 A 或 B，并填写不少于 10 的整数星尘。',
  duplicate: '你已经参与过这场比赛的竞猜。',
  rejected: '竞猜已截止、成员资格未通过，或星尘不足。',
} as const

export async function openQqProStardustMatches(
  database: IdentityDatabase,
  now: number,
  limit: number,
) {
  const { results } = await database
    .prepare(
      `SELECT id, event, team_a AS teamA, team_b AS teamB, best_of AS bestOf,
              closes_at AS closesAt, pandascore_id AS pandaId, team_a_id AS teamAId, team_b_id AS teamBId
       FROM pro_stardust_match
       WHERE settled_at IS NULL AND closes_at > ?
       ORDER BY closes_at, id LIMIT ?`,
    )
    .bind(now, limit)
    .all<
      Pick<ProStardustMatch, 'id' | 'event' | 'teamA' | 'teamB' | 'bestOf' | 'closesAt'> & {
        pandaId: number | null
        teamAId: string
        teamBId: string
      }
    >()
  return results
}

export async function qqProStardustBoard(database: IdentityDatabase, matchId: number) {
  const board = await proStardustBoard(database, matchId, null)
  if (!board) return '没有找到这个职业赛场次。'
  const { match } = board
  const title = `职业赛星尘榜 #${matchId}\nA ${match.teamA} vs B ${match.teamB}`
  if (match.settledAt === null) {
    return `${title}\n待结算 · 猜中胜方返还 ${PRO_STARDUST_MULTIPLIER} 倍（含本金）。`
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
      await deliverQqGroupMessage(config, group, await qqProStardustBoard(database, id))
      await database.prepare('DELETE FROM pro_stardust_delivery WHERE match_id = ?').bind(id).run()
    } catch (error) {
      console.error('[pro-stardust] QQ result delivery failed', { id, error })
    }
  }
}
