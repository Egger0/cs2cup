import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { formatSiteCompactDateTime } from './datetime.ts'
import { sendQqGroupMessage, type QqBotApiConfig } from './qq-bot-api.ts'

const SERIES = `
  FROM match AS m
  JOIN tournament AS tournament ON tournament.id = m.tournament_id
  JOIN game ON game.id = tournament.game_id AND game.slug = 'cs2'
  LEFT JOIN match AS source_a ON source_a.id = m.source_match_a_id
  LEFT JOIN match AS source_b ON source_b.id = m.source_match_b_id
  JOIN team AS a ON a.id = COALESCE(m.team_a_id, source_a.winner_team_id)
  JOIN team AS b ON b.id = COALESCE(m.team_b_id, source_b.winner_team_id)`

const OPEN = `tournament.status IN ('registration', 'running')
  AND m.winner_team_id IS NULL AND m.score_a IS NULL AND m.score_b IS NULL
  AND unixepoch(m.scheduled_at) > ?`

function label(value: string) {
  return value
    .replace(/[\u0000-\u001f<>]/g, ' ')
    .trim()
    .slice(0, 48)
}

export async function qqScorePickList(database: IdentityDatabase, now = Date.now()) {
  const { results } = await database
    .prepare(
      `SELECT m.id, tournament.title, a.tag AS teamA, b.tag AS teamB,
              m.best_of AS bestOf, m.scheduled_at AS scheduledAt
       ${SERIES} WHERE ${OPEN}
       ORDER BY unixepoch(m.scheduled_at), m.id LIMIT 5`,
    )
    .bind(Math.floor(now / 1000))
    .all<{
      id: number
      title: string
      teamA: string
      teamB: string
      bestOf: number
      scheduledAt: string
    }>()
  if (!results.length) return '暂时没有开放比分竞猜的比赛。'
  return [
    '赛前比分竞猜（北京时间）',
    ...results.map(
      row =>
        `#${row.id} ${formatSiteCompactDateTime(row.scheduledAt)} · ${label(row.title)} · ${label(row.teamA)} vs ${label(row.teamB)}（BO${row.bestOf}）`,
    ),
    '按上面的队伍顺序发送「/猜比分 场次 2:1」。开赛前可以修改。',
  ].join('\n')
}

export async function recordQqScorePick(
  database: IdentityDatabase,
  input: {
    groupOpenId: string
    accountId: string
    messageId: string
    matchId: number
    scoreA: number
    scoreB: number
    teamA?: number
    teamB?: number
  },
  now = Date.now(),
) {
  const { groupOpenId, accountId, messageId, matchId, scoreA, scoreB, teamA, teamB } = input
  const rejected = {
    ok: false,
    message: '这场比赛未开放、已截止，或者比分不符合赛制。发「/竞猜」查看可猜场次。',
  }
  if (![scoreA, scoreB].every(score => Number.isSafeInteger(score) && score >= 0)) return rejected
  const existing = await database
    .prepare(
      'SELECT id FROM qq_score_pick WHERE group_openid = ? AND message_id = ? AND account_id = ?',
    )
    .bind(groupOpenId, messageId, accountId)
    .first<{ id: number }>()
  if (existing) return { ok: true, message: '这条竞猜已记录。' }
  const saved = await database
    .prepare(
      `INSERT INTO qq_score_pick
         (match_id, group_openid, account_id, message_id, team_a_id, team_b_id, score_a, score_b)
       SELECT m.id, ?, ?, ?, a.id, b.id, ?, ?
       ${SERIES} WHERE m.id = ? AND ${OPEN}
         AND a.id = COALESCE(?, a.id) AND b.id = COALESCE(?, b.id)
         AND max(?, ?) = (m.best_of / 2) + 1 AND ? <> ?
       ON CONFLICT(group_openid, message_id) DO NOTHING RETURNING id`,
    )
    .bind(
      groupOpenId,
      accountId,
      messageId,
      scoreA,
      scoreB,
      matchId,
      Math.floor(now / 1000),
      teamA ?? null,
      teamB ?? null,
      scoreA,
      scoreB,
      scoreA,
      scoreB,
    )
    .first<{ id: number }>()
  if (!saved) return rejected
  return {
    ok: true,
    message: `已记录 #${matchId} 的比分 ${scoreA}:${scoreB}，以「/竞猜」显示的队伍顺序为准。`,
  }
}

export async function readScorePick(
  database: IdentityDatabase,
  groupOpenId: string,
  matchId: number,
  accountId: string | null,
  now = Date.now(),
) {
  return database
    .prepare(
      `SELECT (${OPEN}) AS open, m.best_of AS bestOf, a.id AS teamA, b.id AS teamB,
            a.tag AS tagA, b.tag AS tagB, pick.score_a AS scoreA, pick.score_b AS scoreB
     ${SERIES}
     LEFT JOIN qq_score_pick AS pick ON pick.id = (
       SELECT id FROM qq_score_pick WHERE match_id = m.id AND group_openid = ? AND account_id = ?
         AND team_a_id = a.id AND team_b_id = b.id ORDER BY id DESC LIMIT 1
     )
     WHERE m.id = ? AND tournament.status <> 'draft' AND a.id <> b.id`,
    )
    .bind(Math.floor(now / 1000), groupOpenId, accountId, matchId)
    .first<{
      open: number | null
      bestOf: number
      teamA: number
      teamB: number
      tagA: string
      tagB: string
      scoreA: number | null
      scoreB: number | null
    }>()
}

export async function qqScoreBoard(
  database: IdentityDatabase,
  groupOpenId: string,
  matchId: number | null,
  revision: number | null = null,
) {
  const match = await database
    .prepare(
      `SELECT m.id, m.score_a AS scoreA, m.score_b AS scoreB, a.tag AS teamA, b.tag AS teamB,
              a.id AS teamAId, b.id AS teamBId
       ${SERIES}
       JOIN qq_score_result_delivery AS delivery ON delivery.match_id = m.id
       WHERE tournament.status <> 'draft' AND m.winner_team_id IS NOT NULL
         AND (? IS NULL OR m.id = ?)
         AND (? IS NULL OR delivery.revision = ?)
         AND EXISTS (SELECT 1 FROM qq_score_pick AS p
                     WHERE p.match_id = m.id AND p.group_openid = ?
                       AND p.team_a_id = a.id AND p.team_b_id = b.id)
       ORDER BY m.scheduled_at DESC, m.id DESC LIMIT 1`,
    )
    .bind(matchId, matchId, revision, revision, groupOpenId)
    .first<{
      id: number
      scoreA: number
      scoreB: number
      teamA: string
      teamB: string
      teamAId: number
      teamBId: number
    }>()
  if (!match) return null
  const { results } = await database
    .prepare(
      `WITH latest AS (
         SELECT max(id) AS id FROM qq_score_pick
         WHERE match_id = ? AND group_openid = ? AND team_a_id = ? AND team_b_id = ?
         GROUP BY account_id
       ), ranked AS (
         SELECT account.display_name AS name, pick.id,
           CASE WHEN pick.score_a = ? AND pick.score_b = ? THEN 3
                WHEN (pick.score_a > pick.score_b) = ? THEN 1 ELSE 0 END AS points
         FROM latest JOIN qq_score_pick AS pick ON pick.id = latest.id
         JOIN identity_account AS account ON account.id = pick.account_id AND account.status = 'active'
       )
       SELECT name, points, count(*) OVER () AS total
       FROM ranked ORDER BY points DESC, id LIMIT 8`,
    )
    .bind(
      match.id,
      groupOpenId,
      match.teamAId,
      match.teamBId,
      match.scoreA,
      match.scoreB,
      Number(match.scoreA > match.scoreB),
    )
    .all<{ name: string; points: number; total: number }>()
  return [
    `比分竞猜榜 #${match.id}`,
    `赛果 ${label(match.teamA)} ${match.scoreA}:${match.scoreB} ${label(match.teamB)}`,
    ...results.map(row => `${label(row.name)} · ${row.points} 分`),
    `${results[0]?.total ?? 0} 人参与 · 猜中比分 3 分，猜中胜负 1 分`,
  ].join('\n')
}

export async function sendQqScoreResults(
  config: QqBotApiConfig,
  database: IdentityDatabase,
  groupOpenId: string,
  now = Date.now(),
) {
  const { results } = await database
    .prepare(
      `SELECT delivery.match_id AS matchId, delivery.revision, delivery.delivered_revision AS sent
       FROM qq_score_result_delivery AS delivery JOIN match AS m ON m.id = delivery.match_id
       WHERE delivered_revision < revision AND attempts < 8 AND next_attempt_at <= ?
         AND m.winner_team_id IS NOT NULL
       ORDER BY next_attempt_at, delivery.match_id LIMIT 5`,
    )
    .bind(now)
    .all<{ matchId: number; revision: number; sent: number }>()
  for (const row of results) {
    const claimed = await database
      .prepare(
        `UPDATE qq_score_result_delivery SET attempts = attempts + 1, next_attempt_at = ?
         WHERE match_id = ? AND revision = ? AND delivered_revision < revision
           AND attempts < 8 AND next_attempt_at <= ? RETURNING revision`,
      )
      .bind(now + 15 * 60_000, row.matchId, row.revision, now)
      .first<{ revision: number }>()
    if (!claimed) continue
    const board = await qqScoreBoard(database, groupOpenId, row.matchId, row.revision)
    try {
      if (board)
        await sendQqGroupMessage(config, groupOpenId, row.sent ? `赛果更正\n${board}` : board)
      await database
        .prepare(
          'UPDATE qq_score_result_delivery SET delivered_revision = revision WHERE match_id = ? AND revision = ?',
        )
        .bind(row.matchId, row.revision)
        .run()
    } catch (error) {
      console.error('[qq-bot] score results delivery failed', { matchId: row.matchId, error })
    }
  }
}
