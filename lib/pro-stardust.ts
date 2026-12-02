import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { sendQqGroupMessage, type QqBotApiConfig } from './qq-bot-api.ts'
import { formatSiteCompactDateTime } from './datetime.ts'

export const PRO_STARDUST_MIN = 10
export const PRO_STARDUST_MAX = 100

const MATCH_COLUMNS = `id, event, team_a AS teamA, team_b AS teamB, best_of AS bestOf,
  closes_at AS closesAt, settled_at AS settledAt, score_a AS scoreA, score_b AS scoreB`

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
      `SELECT ${MATCH_COLUMNS} FROM pro_stardust_match
     WHERE closes_at >= ? OR (settled_at IS NULL AND closes_at < ?)
     ORDER BY CASE WHEN settled_at IS NULL AND closes_at > ? THEN 0 ELSE 1 END,
              CASE WHEN closes_at > ? THEN closes_at ELSE -closes_at END
     LIMIT 80`,
    )
    .bind(now - 7 * 86400_000, now, now, now)
    .all<ProStardustMatch>()
  return results
}

export async function proStardustBoard(
  database: IdentityDatabase,
  matchId: number,
  accountId: string | null,
) {
  const [match, outcomes, mine] = await Promise.all([
    database
      .prepare(`SELECT ${MATCH_COLUMNS} FROM pro_stardust_match WHERE id = ?`)
      .bind(matchId)
      .first<ProStardustMatch>(),
    database
      .prepare(
        `SELECT score_a AS scoreA, score_b AS scoreB, SUM(stake) AS stake
       FROM pro_stardust_pick WHERE match_id = ? GROUP BY score_a, score_b`,
      )
      .bind(matchId)
      .all<{ scoreA: number; scoreB: number; stake: number }>(),
    accountId
      ? database
          .prepare(
            `SELECT score_a AS scoreA, score_b AS scoreB, stake, payout
       FROM pro_stardust_pick WHERE match_id = ? AND account_id = ?`,
          )
          .bind(matchId, accountId)
          .first<{ scoreA: number; scoreB: number; stake: number; payout: number | null }>()
      : null,
  ])
  if (!match) return null
  const pot = outcomes.results.reduce((sum, item) => sum + item.stake, 0)
  return { match, outcomes: outcomes.results, mine, pot }
}

export async function placeProStardustPick(
  database: IdentityDatabase,
  input: {
    matchId: number
    stake: number
    scoreA: number
    scoreB: number
  } & ({ accountId: string } | { group: string; member: string }),
  now = Date.now(),
) {
  const { matchId, stake, scoreA, scoreB } = input
  if (
    ![matchId, stake, scoreA, scoreB].every(Number.isSafeInteger) ||
    matchId < 1 ||
    stake < PRO_STARDUST_MIN ||
    stake > PRO_STARDUST_MAX ||
    scoreA < 0 ||
    scoreB < 0 ||
    scoreA === scoreB
  )
    return 'invalid'
  const qq = 'group' in input
  try {
    const inserted = await database
      .prepare(
        `INSERT INTO pro_stardust_pick (match_id, account_id, score_a, score_b, stake, placed_at)
       SELECT ?, viewer.account_id, ?, ?, ?, ?
       ${
         qq
           ? 'FROM qq_account_link AS viewer WHERE group_openid = ? AND member_openid = ? AND stardust_verified_at IS NOT NULL'
           : 'FROM (SELECT ? AS account_id) AS viewer WHERE 1'
       }
       AND NOT EXISTS (
         SELECT 1 FROM pro_stardust_pick AS p WHERE p.match_id = ? AND p.account_id = viewer.account_id
       )
       RETURNING account_id`,
      )
      .bind(
        matchId,
        scoreA,
        scoreB,
        stake,
        now,
        ...(qq ? [input.group, input.member] : [input.accountId]),
        matchId,
      )
      .first()
    return inserted ? 'ok' : 'duplicate_or_unbound'
  } catch (error) {
    if (/pro stardust pick rejected/.test(String(error))) return 'rejected'
    throw error
  }
}

export const PRO_PICK_MESSAGES = {
  ok: '比分已记录，星尘已入池。',
  invalid: '请提交有效比分和 10–100 的整数星尘。',
  duplicate_or_unbound: '每场只能提交一次。通过 QQ 参与前，请先在官网确认绑定。',
  rejected: '竞猜已截止、比分不符合赛制、成员资格未通过，或星尘不足。',
} as const

export async function qqProStardustList(database: IdentityDatabase, now = Date.now()) {
  const rows = (await proStardustMatches(database, now))
    .filter(match => match.settledAt === null && match.closesAt > now)
    .slice(0, 5)
  if (!rows.length) return '暂时没有开放星尘竞猜的职业赛。'
  return [
    '职业赛星尘竞猜 · 北京时间',
    ...rows.map(
      match =>
        `#${match.id} ${match.teamA} vs ${match.teamB} · BO${match.bestOf} · ${formatSiteCompactDateTime(new Date(match.closesAt))}`,
    ),
    '按队伍顺序发送「/星尘竞猜 场次 2:1 10」。',
  ].join('\n')
}

export async function qqProStardustBoard(database: IdentityDatabase, matchId: number) {
  const board = await proStardustBoard(database, matchId, null)
  if (!board) return '没有找到这个职业赛场次。'
  const { match, pot, outcomes } = board
  const title = `职业赛星尘榜 #${matchId}\n${match.teamA} vs ${match.teamB} · 总池 ${pot} 星尘`
  if (match.settledAt === null) {
    return [
      title,
      ...outcomes.map(
        item =>
          `${item.scoreA}:${item.scoreB} · ${item.stake} 星尘 · 预估 ${(pot / item.stake).toFixed(2)} 倍`,
      ),
    ].join('\n')
  }
  if (match.scoreA === null) return title + '\n比赛作废，星尘已全额退回。'
  const result = `最终比分 ${match.scoreA}:${match.scoreB}`
  const { results } = await database
    .prepare(
      `SELECT a.display_name AS name, p.payout, p.stake
     FROM pro_stardust_pick AS p JOIN identity_account AS a ON a.id = p.account_id
     WHERE p.match_id = ? AND p.score_a = ? AND p.score_b = ?
     ORDER BY p.payout - p.stake DESC, p.placed_at, p.account_id LIMIT 8`,
    )
    .bind(matchId, match.scoreA, match.scoreB)
    .all<{ name: string; payout: number; stake: number }>()
  return [
    title,
    result,
    ...(results.length
      ? results.map(
          row =>
            `${row.name.replace(/[<>\u0000-\u001f]/g, ' ').slice(0, 30)} · 返还 ${row.payout} 星尘`,
        )
      : [pot > 0 ? '无人命中，星尘已全额退回。' : '本场无人参与。']),
  ].join('\n')
}

export async function sendProStardustResults(
  database: IdentityDatabase,
  config: QqBotApiConfig,
  group: string,
  now = Date.now(),
) {
  const { results } = await database
    .prepare(
      `SELECT match_id AS id FROM pro_stardust_delivery
     WHERE next_attempt_at <= ? ORDER BY next_attempt_at LIMIT 5`,
    )
    .bind(now)
    .all<{ id: number }>()
  for (const { id } of results) {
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
      await sendQqGroupMessage(config, group, await qqProStardustBoard(database, id))
      await database.prepare('DELETE FROM pro_stardust_delivery WHERE match_id = ?').bind(id).run()
    } catch (error) {
      console.error('[pro-stardust] QQ result delivery failed', { id, error })
    }
  }
}
