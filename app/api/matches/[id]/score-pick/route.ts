import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'

import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { assertCsrfRequest, CsrfError } from '@/lib/csrf'
import { withPrivateNoStore } from '@/lib/http-cache'
import { IdentityRequestError, readIdentityForm } from '@/lib/identity/internal/http'
import { IDENTITY_SESSION_COOKIE_NAME, getAuthContext } from '@/lib/identity/kernel'
import { readScorePick, recordQqScorePick } from '@/lib/qq-score-picks'

type Params = { params: Promise<{ id: string }> }

function json(body: object, status = 200) {
  return withPrivateNoStore(NextResponse.json(body, { status }))
}

async function context(request: NextRequest, params: Params['params']) {
  const matchId = Number((await params).id)
  const env = cloudflareEnvironment()
  const group = env.QQ_BOT_ALLOWED_GROUP_OPEN_ID?.trim()
  if (!group || !env.CS2CUP_DB || !Number.isSafeInteger(matchId) || matchId < 1) return null
  const auth = await getAuthContext({
    token: request.cookies.get(IDENTITY_SESSION_COOKIE_NAME)?.value ?? null,
  })
  const accountId =
    auth.kind === 'authenticated' && !auth.session.recoveryRestricted ? auth.account.id : null
  return { db: env.CS2CUP_DB, group, matchId, accountId }
}

export async function GET(request: NextRequest, { params }: Params) {
  const viewer = await context(request, params)
  if (!viewer) return json({ pick: null })
  const pick = await readScorePick(viewer.db, viewer.group, viewer.matchId, viewer.accountId)
  return json({ pick, signedIn: Boolean(viewer.accountId) })
}

export async function POST(request: NextRequest, { params }: Params) {
  try {
    assertCsrfRequest(request)
    const viewer = await context(request, params)
    if (!viewer?.accountId) return json({ error: '登录后才能参与比分竞猜。' }, 401)
    const fields = await readIdentityForm(request, ['score', 'teamA', 'teamB'] as const)
    const score = /^(\d):(\d)$/.exec(fields.score)
    if (!score || !/^[1-9]\d*$/.test(fields.teamA) || !/^[1-9]\d*$/.test(fields.teamB)) {
      return json({ error: '请选择有效比分。' }, 400)
    }
    const result = await recordQqScorePick(viewer.db, {
      groupOpenId: viewer.group,
      accountId: viewer.accountId,
      messageId: `web:${randomUUID()}`,
      matchId: viewer.matchId,
      teamA: Number(fields.teamA),
      teamB: Number(fields.teamB),
      scoreA: Number(score[1]),
      scoreB: Number(score[2]),
    })
    if (!result.ok) return json({ error: '对阵或赛制有变动，或竞猜已截止。请刷新页面确认。' }, 409)
    return json({ ok: true })
  } catch (error) {
    if (error instanceof CsrfError || error instanceof IdentityRequestError) {
      return json({ error: '请求无法确认，请刷新页面后重试。' }, 403)
    }
    console.error('[score-pick] save unavailable', error)
    return json({ error: '比分竞猜暂时不可用，请稍后重试。' }, 503)
  }
}
