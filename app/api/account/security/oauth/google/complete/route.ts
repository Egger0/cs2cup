import { NextResponse, type NextRequest } from 'next/server'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { assertCsrfRequest, CsrfError } from '@/lib/csrf'
import { withPrivateNoStore } from '@/lib/http-cache'
import { googleClientId } from '@/lib/identity/internal/google-config'
import { googleOAuthIdentity, verifyGoogleCredential } from '@/lib/identity/internal/google-token'
import { IdentityRequestError, readIdentityJson } from '@/lib/identity/internal/http'
import {
  linkOAuthAccount,
  oauthLinkSessionError,
} from '@/lib/identity/internal/oauth-account-links'
import {
  oauthLinkCookieName,
  oauthStateCookieOptions,
  readOAuthLinkState,
} from '@/lib/identity/internal/oauth-code-state'
import { getAuthContext, IDENTITY_SESSION_COOKIE_NAME } from '@/lib/identity/kernel'
import { oauthLinkFeedback, oauthLinkTarget } from '@/lib/identity/oauth-link-feedback'

export async function POST(request: NextRequest) {
  function failure(status: number, code: string) {
    return withPrivateNoStore(
      NextResponse.json({ error: oauthLinkFeedback('google', code) }, { status }),
    )
  }

  try {
    assertCsrfRequest(request)
    const { credential, nonce } = await readIdentityJson<Record<string, unknown>>(request)
    if (typeof credential !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credential)) {
      return failure(400, 'invalid_credential')
    }

    const cookieName = oauthLinkCookieName('google')
    if (typeof nonce !== 'string') return failure(403, 'state')
    const intent = readOAuthLinkState(request.cookies.get(cookieName)?.value, [nonce])
    if (!intent) return failure(403, 'state')

    const context = await getAuthContext({
      token: request.cookies.get(IDENTITY_SESSION_COOKIE_NAME)?.value ?? null,
    })
    if (context.kind === 'anonymous') return failure(401, 'session')
    const denied = oauthLinkSessionError(context, intent.sessionId)
    if (denied) return failure(denied === 'reauth' ? 428 : 403, denied)

    const clientId = googleClientId()
    if (!clientId) return failure(503, 'unavailable')
    const google = await verifyGoogleCredential(credential, clientId, nonce)
    if (!google) return failure(401, 'invalid_credential')

    const result = await linkOAuthAccount(
      cloudflareBindings().db,
      context,
      googleOAuthIdentity(google),
    )
    const response =
      result === 'linked'
        ? withPrivateNoStore(NextResponse.json({ redirectTo: oauthLinkTarget('google', result) }))
        : failure(result === 'conflict' ? 409 : result === 'reauth' ? 428 : 403, result)
    response.cookies.set(cookieName, '', { ...oauthStateCookieOptions, maxAge: 0 })
    return response
  } catch (error) {
    if (error instanceof CsrfError) return failure(403, 'request')
    if (error instanceof IdentityRequestError) return failure(400, 'request')
    console.error('[identity] Google account link unavailable')
    return failure(503, 'unavailable')
  }
}
