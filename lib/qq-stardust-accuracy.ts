import type { IdentityDatabase } from './identity/internal/contracts.ts'
import {
  cardScreenshot,
  escapeCardText,
  type CardAssets,
  type ProMatchScreenshotBrowser,
} from './qq-today-fixtures.ts'
import { resolveSiteOrigin } from './site-config.ts'

function avatarAddress(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null
  const url = URL.parse(value)
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname.endsWith('.qlogo.cn') ||
    url.username ||
    url.password ||
    url.port
  )
    return null
  url.protocol = 'https:'
  url.hash = ''
  return url.href
}

export async function rememberQqAvatar(
  db: IdentityDatabase,
  group: string,
  member: string,
  value: unknown,
) {
  const url = avatarAddress(value)
  if (!url) return
  try {
    await db
      .prepare(
        `UPDATE qq_account_link SET avatar_url = ? WHERE group_openid = ? AND member_openid = ?
       AND avatar_url IS NOT ?`,
      )
      .bind(url, group, member, url)
      .run()
  } catch {
    console.warn('[qq-bot] could not save member avatar')
  }
}

async function avatarImage(value: string | null) {
  const url = avatarAddress(value)
  if (!url) return ''
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(1800) })
    const type = response.headers.get('content-type') ?? ''
    const limit = 256 * 1024
    if (
      !response.ok ||
      !/^image\/(png|jpeg|webp|gif)$/.test(type) ||
      Number(response.headers.get('content-length')) > limit
    ) {
      await response.body?.cancel()
      return ''
    }
    const bytes = await response.arrayBuffer()
    return bytes.byteLength > 0 && bytes.byteLength <= limit
      ? `<img src="data:${type};base64,${Buffer.from(bytes).toString('base64')}" alt="" onerror="this.remove()">`
      : ''
  } catch {
    return ''
  }
}

export async function qqStardustAccuracyCard(
  db: IdentityDatabase,
  group: string,
  browser: ProMatchScreenshotBrowser | undefined,
  assets: CardAssets | undefined,
  now = Date.now(),
) {
  const { results } = await db
    .prepare(
      `SELECT COALESCE(c.username, a.display_name) AS username, q.avatar_url AS avatar,
            count(*) AS total,
            sum(p.winner_side = CASE WHEN m.score_a > m.score_b THEN 'A' ELSE 'B' END) AS hits
     FROM pro_stardust_pick p
     JOIN pro_stardust_match m ON m.id = p.match_id
     JOIN identity_account a ON a.id = p.account_id AND a.status = 'active'
     LEFT JOIN identity_password_credential c ON c.account_id = a.id
     LEFT JOIN qq_account_link q ON q.account_id = a.id AND q.group_openid = ?
     WHERE p.winner_side IS NOT NULL AND p.payout IS NOT NULL
       AND m.settled_at IS NOT NULL AND m.score_a <> m.score_b
     GROUP BY a.id
     ORDER BY 1.0 * hits / total DESC, total DESC, username COLLATE NOCASE, a.id
     LIMIT 10`,
    )
    .bind(group)
    .all<{ username: string; avatar: string | null; total: number; hits: number }>()

  const base = resolveSiteOrigin()
  const image = await cardScreenshot(
    browser,
    assets,
    base,
    'accuracy',
    JSON.stringify([group, Math.floor(now / 600_000), results]),
    async font => {
      const rows = await Promise.all(
        results.map(async ({ username, avatar, hits, total }, index) => {
          const name = escapeCardText(username)
          const initial = escapeCardText(Array.from(username)[0] ?? '?')
          const accuracy = ((100 * hits) / total).toFixed(1).replace(/\.0$/, '')
          return `<li><span class="rank">${index + 1}</span>
          <span class="avatar">${initial}${await avatarImage(avatar)}</span>
          <strong class="name">${name}</strong><span class="hits">${hits} / ${total}</span>
          <strong class="rate">${accuracy}%</strong></li>`
        }),
      )
      return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1"><title>职业赛竞猜榜</title>
      <style>
      ${font ? `@font-face{font-family:Club;src:url("data:font/woff2;base64,${font}") format("woff2");font-weight:800}` : ''}
      *{box-sizing:border-box}body{margin:0;padding:20px;background:#f1efe8;color:#171918;font:15px/1.4 system-ui,"Noto Sans CJK SC","Microsoft YaHei",sans-serif}
      header{padding:16px 20px;background:#191c1b;color:#fff;border-radius:14px;border-top:4px solid #c33229}
      h1{margin:3px 0 2px;font:800 28px/1.2 Club,system-ui,sans-serif}header small{color:#ddd9cc;font-weight:700}
      section{margin-top:10px;background:#fffdf7;border:1px solid #dcd7cb;border-radius:12px;overflow:hidden}
      ol{padding:0;margin:0;list-style:none}.columns,li{display:grid;grid-template-columns:32px 38px minmax(0,1fr) 75px 69px;gap:9px;align-items:center;padding:8px 13px}
      .columns{background:#eee7dc;color:#633b31;font-size:12px;font-weight:700}.columns span:first-child{grid-column:span 2}
      li{min-height:52px;border-top:1px solid #e9e4da}.rank,.hits,.rate{text-align:center;font-variant-numeric:tabular-nums}
      .rank{font-weight:800}.hits{color:#585650}.rate{color:#9b2e23}.name{overflow-wrap:anywhere}
      .avatar{width:34px;height:34px;display:grid;place-items:center;position:relative;border-radius:50%;overflow:hidden;background:#ede4d5;color:#633b31;font-weight:750}
      .avatar img{width:100%;height:100%;object-fit:cover;position:absolute;inset:0}
      .empty{margin:0;padding:22px;text-align:center;color:#585650}footer{margin:10px 2px 0;color:#585650;font-size:12px}
      </style><main><header><small>宁波理工电竞社</small><h1>职业赛竞猜榜</h1></header>
      <section>${rows.length ? `<div class="columns"><span>排名</span><span>网站用户名</span><span class="hits">猜中 / 总场次</span><span class="rate">命中率</span></div><ol>${rows.join('')}</ol>` : '<p class="empty">暂无已结算的职业赛胜负竞猜。</p>'}</section>
      <footer>仅统计已结算的胜负竞猜 · 同命中率时参与场次多者优先</footer></main></html>`
    },
  )
  return image ?? '竞猜榜图片暂时无法生成，请稍后再试。'
}
