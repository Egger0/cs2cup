import { NextResponse, type NextRequest } from 'next/server'

import { cloudflareBindings, cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { currentTimeMillis } from '@/lib/current-time'
import { withPrivateNoStore } from '@/lib/http-cache'
import { IDENTITY_SESSION_COOKIE_NAME, getAuthContext } from '@/lib/identity/kernel'
import { getNewyear2027State } from '@/lib/newyear-2027/service'
import { resolveNewyear2027Config } from '@/lib/newyear-2027/window'

export const dynamic = 'force-dynamic'

function json(body: object, status = 200) {
  return withPrivateNoStore(NextResponse.json(body, { status }))
}

export async function GET(request: NextRequest) {
  try {
    const database = cloudflareBindings().db
    const env = cloudflareEnvironment()
    const context = await getAuthContext({
      database,
      token: request.cookies.get(IDENTITY_SESSION_COOKIE_NAME)?.value ?? null,
    })
    const viewer =
      context.kind === 'authenticated' && !context.session.recoveryRestricted
        ? {
            accountId: context.account.id,
            displayName: context.account.displayName,
          }
        : null
    const state = await getNewyear2027State(
      database,
      viewer,
      currentTimeMillis(),
      resolveNewyear2027Config(env),
    )
    return json(state, 200)
  } catch (error) {
    console.error('[newyear-2027] state unavailable', error)
    return json(
      {
        ok: false,
        code: 'SERVICE_UNAVAILABLE',
        error: '活动数据暂时无法读取，请稍后重试。',
      },
      503,
    )
  }
}
