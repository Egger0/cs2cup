import { NextResponse, type NextRequest } from 'next/server'
import { assertCsrfRequest, CsrfError } from '@/lib/csrf'
import { withPrivateNoStore } from '@/lib/http-cache'
import { googleClientId } from '@/lib/identity/internal/google-config'
import { oauthLinkSessionError } from '@/lib/identity/internal/oauth-account-links'
import { oauthAuthorizationUrl } from '@/lib/identity/internal/oauth-code-client'
import { oauthCodeConfig } from '@/lib/identity/internal/oauth-code-config'
import {
  createOAuthLinkState,
  oauthLinkCookieName,
  oauthStateCookieOptions,
} from '@/lib/identity/internal/oauth-code-state'
import { getAuthContext, IDENTITY_SESSION_COOKIE_NAME } from '@/lib/identity/kernel'
import { oauthLinkFeedback } from '@/lib/identity/oauth-link-feedback'
import { isOAuthProvider } from '@/lib/identity/oauth-providers'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
) {
  const { provider: name } = await params
  if (!isOAuthProvider(name)) return withPrivateNoStore(new NextResponse(null, { status: 404 }))
  const provider = name

  function failure(status: number, code: string) {
    return withPrivateNoStore(
      NextResponse.json({ error: oauthLinkFeedback(provider, code) }, { status }),
    )
  }

  try {
    assertCsrfRequest(request)
    const context = await getAuthContext({
      token: request.cookies.get(IDENTITY_SESSION_COOKIE_NAME)?.value ?? null,
    })
    if (context.kind === 'anonymous') return failure(401, 'session')
    const denied = oauthLinkSessionError(context)
    if (denied) return failure(denied === 'reauth' ? 428 : 403, denied)

    const pending = createOAuthLinkState(context.session.id)
    let response: NextResponse
    if (provider === 'google') {
      if (!googleClientId()) return failure(503, 'unavailable')
      response = NextResponse.json({ nonce: pending.state })
    } else {
      const config = oauthCodeConfig(provider)
      if (!config) return failure(503, 'unavailable')
      const authorize = await oauthAuthorizationUrl(config, pending.state, pending.verifier)
      response = NextResponse.json({ authorize: authorize.href })
    }
    response.cookies.set(
      oauthLinkCookieName(provider),
      JSON.stringify(pending),
      oauthStateCookieOptions,
    )
    return withPrivateNoStore(response)
  } catch (error) {
    if (error instanceof CsrfError) return failure(403, 'request')
    console.error('[identity] OAuth link start unavailable', provider)
    return failure(503, 'unavailable')
  }
}
