import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { qqAvatarImage } from './qq-avatar.ts'

const TODAY_AVATAR_LIMIT = 3

export function todaySupportKey(match: number, team: number, opponent: number) {
  return `${match}:${team}:${opponent}`
}

export async function listTodaySupporters(
  db: IdentityDatabase,
  group: string,
  fixtureIds: number[],
) {
  const { results } = await db
    .prepare(
      `WITH ranked AS (
       SELECT m.pandascore_id AS fixtureId,
              CAST(CASE p.winner_side WHEN 'A' THEN m.team_a_id ELSE m.team_b_id END AS INTEGER) AS teamId,
              CAST(CASE p.winner_side WHEN 'A' THEN m.team_b_id ELSE m.team_a_id END AS INTEGER) AS opponentId,
              COALESCE(c.username, a.display_name) AS name, q.avatar_url AS avatar,
              count(*) OVER side AS total,
              row_number() OVER (side ORDER BY p.placed_at, p.account_id) AS position
       FROM pro_stardust_match m
       JOIN pro_stardust_pick p ON p.match_id = m.id
       JOIN identity_account a ON a.id = p.account_id AND a.status = 'active'
       LEFT JOIN identity_password_credential c ON c.account_id = a.id
       LEFT JOIN qq_account_link q ON q.account_id = a.id AND q.group_openid = ?
       WHERE m.pandascore_id IN (SELECT value FROM json_each(?))
         AND p.winner_side IN ('A', 'B')
         AND (m.settled_at IS NULL OR m.score_a IS NOT NULL)
       WINDOW side AS (PARTITION BY m.id, p.winner_side)
     )
     SELECT fixtureId, teamId, opponentId, name, avatar, total
     FROM ranked WHERE position <= ? ORDER BY fixtureId, teamId, position`,
    )
    .bind(group, JSON.stringify(fixtureIds), TODAY_AVATAR_LIMIT)
    .all<{
      fixtureId: number
      teamId: number
      opponentId: number
      name: string
      avatar: string | null
      total: number
    }>()
  return results
}

export async function todaySupporterMarkup(picks: Awaited<ReturnType<typeof listTodaySupporters>>) {
  const sides = new Map<string, { total: number; avatars: Promise<string>[] }>()
  const images = new Map<string, Promise<string>>()
  for (const pick of picks) {
    const key = todaySupportKey(pick.fixtureId, pick.teamId, pick.opponentId)
    const side = sides.get(key) ?? { total: pick.total, avatars: [] }
    const initial = pick.name.codePointAt(0) ?? 63
    let photo = pick.avatar ? images.get(pick.avatar) : undefined
    // Bound and deduplicate CDN requests when one image has many matches.
    if (pick.avatar && !photo && images.size < 24) {
      photo = qqAvatarImage(pick.avatar)
      images.set(pick.avatar, photo)
    }
    side.avatars.push(
      (photo ?? Promise.resolve('')).then(
        image => `<span class="supporter">&#${initial};${image}</span>`,
      ),
    )
    sides.set(key, side)
  }
  return new Map(
    await Promise.all(
      Array.from(sides, async ([key, side]) => {
        const avatars = await Promise.all(side.avatars)
        const more = side.total - avatars.length
        return [
          key,
          avatars.join('') + (more ? `<span class="supporter-more">+${more}</span>` : ''),
        ] as const
      }),
    ),
  )
}

export const todaySupporterStyles = `
.match.has-supporters{grid-template-rows:minmax(44px,auto) auto;row-gap:0}
.supporters{display:flex;gap:3px;min-width:0;grid-row:2;align-items:center}
.supporters.left{grid-column:2;justify-content:flex-end}
.supporters.right{grid-column:4}
.supporters.left.with-logo{padding-right:36px}
.supporters.right.with-logo{padding-left:36px}
.supporter{width:17px;height:17px;flex:none;display:grid;place-items:center;position:relative;border-radius:50%;overflow:hidden;background:#eee7dc;color:#633b31;font-size:10px;font-weight:750}
.supporter img{width:100%;height:100%;object-fit:cover;position:absolute;inset:0}
.supporter-more{margin:0 1px;color:#62635f;font-size:10px;font-weight:750;white-space:nowrap}
`
