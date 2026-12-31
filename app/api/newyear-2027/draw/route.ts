import { NextResponse, type NextRequest } from 'next/server'

import { cloudflareBindings, cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { assertCsrfRequest, CsrfError } from '@/lib/csrf'
import { currentTimeMillis } from '@/lib/current-time'
import { withPrivateNoStore } from '@/lib/http-cache'
import { IdentityRequestError, readIdentityJson } from '@/lib/identity/internal/http'
import { IDENTITY_SESSION_COOKIE_NAME, getAuthContext } from '@/lib/identity/kernel'
import { executeNewyear2027Draw } from '@/lib/newyear-2027/service'
import { NEWYEAR_2027_LOGIN_URL, type Newyear2027ErrorCode } from '@/lib/newyear-2027/types'
import { resolveNewyear2027Config } from '@/lib/newyear-2027/window'

export const dynamic = 'force-dynamic'

const ERROR_STATUS: Record<Newyear2027ErrorCode, number> = {
  UNAUTHORIZED: 401,
  ACTIVITY_NOT_STARTED: 403,
  ACTIVITY_ENDED: 403,
  DRAW_LIMIT_REACHED: 409,
  INVALID_REQUEST: 400,
  REQUEST_ID_CONFLICT: 409,
  CSRF_REJECTED: 403,
  SERVICE_UNAVAILABLE: 503,
}

function json(body: object, status = 200) {
  return withPrivateNoStore(NextResponse.json(body, { status }))
}

export async function POST(request: NextRequest) {
  try {
    assertCsrfRequest(request)
  } catch (error) {
    if (error instanceof CsrfError) {
      return json(
        {
          ok: false,
          code: 'CSRF_REJECTED',
          error: '请求来源无法验证，请刷新页面后重试。',
        },
        403,
      )
    }
    throw error
  }

  let body: Record<string, unknown>
  try {
    body = await readIdentityJson<Record<string, unknown>>(request)
  } catch (error) {
    if (error instanceof IdentityRequestError) {
      return json(
        {
          ok: false,
          code: 'INVALID_REQUEST',
          error: '请求体必须为合法的 JSON 对象。',
        },
        400,
      )
    }
    throw error
  }

  try {
    const database = cloudflareBindings().db
    const env = cloudflareEnvironment()
    const context = await getAuthContext({
      database,
      token: request.cookies.get(IDENTITY_SESSION_COOKIE_NAME)?.value ?? null,
    })
    if (context.kind !== 'authenticated' || context.session.recoveryRestricted) {
      return json(
        {
          ok: false,
          code: 'UNAUTHORIZED',
          loginUrl: NEWYEAR_2027_LOGIN_URL,
          error: '请先登录后再开启跨年武器箱。',
        },
        401,
      )
    }

    const result = await executeNewyear2027Draw(database, {
      userId: context.account.id,
      requestId: body.requestId,
      now: currentTimeMillis(),
      config: resolveNewyear2027Config(env),
    })

    if (!result.ok) {
      return json(result, ERROR_STATUS[result.code])
    }
    return json(result, 200)
  } catch (error) {
    console.error('[newyear-2027] draw unavailable', error)
    return json(
      {
        ok: false,
        code: 'SERVICE_UNAVAILABLE',
        error: '开箱服务暂时不可用，请稍后重试。',
      },
      503,
    )
  }
}
