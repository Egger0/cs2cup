import { NextResponse, type NextRequest } from 'next/server'

import { assertCsrfRequest, CsrfError } from '@/lib/csrf'
import { withPrivateNoStore } from '@/lib/http-cache'
import { AuthAttemptRateLimitError } from '@/lib/identity/internal/auth-attempts'
import { googleClientId } from '@/lib/identity/internal/google-config'
import { googleOAuthIdentity, verifyGoogleCredential } from '@/lib/identity/internal/google-token'
import { IdentityRequestError, readIdentityJson } from '@/lib/identity/internal/http'
import { OAUTH_UNLINKED_SIGN_IN_MESSAGE } from '@/lib/identity/oauth-feedback'
import { oauthSuccessTarget, setOAuthSession, signInWithOAuth } from '@/lib/identity/oauth-sign-in'

function failure(status: number, code: string, error: string, retryAfter?: number) {
  const response = NextResponse.json({ ok: false, code, error }, { status })
  if (retryAfter) response.headers.set('Retry-After', String(retryAfter))
  return withPrivateNoStore(response)
}

export async function POST(request: NextRequest) {
  try {
    assertCsrfRequest(request)
    const clientId = googleClientId()
    if (!clientId) return failure(503, 'setup', 'Google 登录暂时不可用。')
    const { credential, redirectKey, tournamentSlug, returnTo } =
      await readIdentityJson<Record<string, unknown>>(request)
    if (typeof credential !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credential)) {
      return failure(400, 'invalid_credential', '缺少有效的 Google 登录凭证，请重试。')
    }

    const result = await signInWithOAuth(request, async () => {
      const google = await verifyGoogleCredential(credential, clientId)
      return google
        ? {
            identity: googleOAuthIdentity(google),
            allowCreate: Boolean(google.email && google.emailVerified),
          }
        : null
    })
    if (!result.ok) {
      if (result.reason === 'invalid_credential') {
        return failure(401, result.reason, 'Google 登录凭证无效或已过期，请重试。')
      }
      if (result.reason === 'unverified_email') {
        return failure(403, result.reason, '请使用已验证邮箱的 Google 账号注册。')
      }
      if (result.reason === 'unlinked') {
        return failure(403, result.reason, OAUTH_UNLINKED_SIGN_IN_MESSAGE)
      }
      return failure(
        result.reason === 'link_conflict' ? 409 : 403,
        result.reason,
        '无法使用此 Google 账号登录，请使用原登录方式或联系社团。',
      )
    }

    const target = oauthSuccessTarget(result.created, { redirectKey, tournamentSlug, returnTo })
    const response = withPrivateNoStore(NextResponse.json({ ok: true, redirectTo: target }))
    return setOAuthSession(response, result)
  } catch (error) {
    if (error instanceof CsrfError) {
      return failure(403, 'request', '请求来源无法确认，请刷新页面后重试。')
    }
    if (error instanceof IdentityRequestError) {
      return failure(400, 'request', 'Google 登录请求无效，请刷新页面后重试。')
    }
    if (error instanceof AuthAttemptRateLimitError) {
      return failure(429, 'rate', '尝试过于频繁，请稍后再试。', error.retryAfterSeconds)
    }
    console.error('[identity] Google sign-in unavailable', error instanceof Error ? error.name : '')
    return failure(503, 'setup', 'Google 登录暂时不可用，请稍后重试。')
  }
}
