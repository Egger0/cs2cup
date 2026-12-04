import { NextResponse, type NextRequest } from 'next/server'

import { clearAdminSessionCookie } from '@/lib/auth'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { assertCsrfRequest, CsrfError } from '@/lib/csrf'
import { withPrivateNoStore } from '@/lib/http-cache'
import { activeAuthFingerprintKey } from '@/lib/identity/internal/auth-fingerprint-config'
import {
  AuthAttemptRateLimitError,
  chargeAuthAttempts,
} from '@/lib/identity/internal/auth-attempts'
import { networkAuthAttemptCharge } from '@/lib/identity/internal/auth-network'
import { authenticateGoogle } from '@/lib/identity/internal/google-authentication'
import { googleClientId } from '@/lib/identity/internal/google-config'
import { verifyGoogleCredential } from '@/lib/identity/internal/google-token'
import { IdentityRequestError, readIdentityJson } from '@/lib/identity/internal/http'
import { clientSessionLabel } from '@/lib/identity/internal/session-display'
import { IDENTITY_SESSION_COOKIE_NAME, setIdentitySessionCookie } from '@/lib/identity/kernel'
import { isIdentityRedirectKey, resolveIdentityRedirect } from '@/lib/identity/redirects'
import { legacySessionStateFromRequest } from '@/lib/legacy-session-state'
import { hashOpaqueToken } from '@/lib/opaque-token'
import { clearParticipantSessionCookie } from '@/lib/participant-auth'
import { isParticipantReturnPath } from '@/lib/participant-return'
import { registrationAccountHref } from '@/lib/registration-navigation'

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

    const database = cloudflareBindings().db
    const fingerprintKey = await activeAuthFingerprintKey()
    await chargeAuthAttempts(database, 'sign_in', [
      await networkAuthAttemptCharge(request.headers, 'sign_in', fingerprintKey, 50),
    ])
    const identity = await verifyGoogleCredential(credential, clientId)
    if (!identity)
      return failure(401, 'invalid_credential', 'Google 登录凭证无效或已过期，请重试。')

    const currentToken = request.cookies.get(IDENTITY_SESSION_COOKIE_NAME)?.value
    const [unifiedTokenHash, legacy] = await Promise.all([
      currentToken ? hashOpaqueToken(currentToken) : null,
      legacySessionStateFromRequest(request),
    ])
    const result = await authenticateGoogle(database, identity, {
      replacement: {
        unifiedTokenHash,
        legacyAdminTokenHash: legacy.adminTokenHash,
        legacyParticipantTokenHash: legacy.participantTokenHash,
      },
      clientLabel: clientSessionLabel(request.headers),
      beforeCreate: async () =>
        chargeAuthAttempts(database, 'enrollment', [
          await networkAuthAttemptCharge(request.headers, 'enrollment', fingerprintKey, 40),
        ]),
    })
    if (!result.ok) {
      if (result.reason === 'unverified_email') {
        return failure(403, result.reason, '请使用已验证邮箱的 Google 账号注册。')
      }
      return failure(
        result.reason === 'link_conflict' ? 409 : 403,
        result.reason,
        '无法使用此 Google 账号登录，请使用原登录方式或联系社团。',
      )
    }

    const target = result.created
      ? `${registrationAccountHref(tournamentSlug)}#membership`
      : isParticipantReturnPath(returnTo)
        ? returnTo
        : resolveIdentityRedirect(isIdentityRedirectKey(redirectKey) ? redirectKey : 'account', {
            tournamentSlug,
          })
    const response = withPrivateNoStore(NextResponse.json({ ok: true, redirectTo: target }))
    clearParticipantSessionCookie(clearAdminSessionCookie(response))
    return setIdentitySessionCookie(response, result.token, result.absoluteExpiresAt)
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
