import { NextResponse, type NextRequest } from 'next/server'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { assertCsrfRequest, CsrfError } from '@/lib/csrf'
import { withPrivateNoStore } from '@/lib/http-cache'
import { googleClientId } from '@/lib/identity/internal/google-config'
import { IdentityRequestError, readIdentityJson } from '@/lib/identity/internal/http'
import { oauthLinkSessionError } from '@/lib/identity/internal/oauth-account-links'
import { unlinkOAuthAccount } from '@/lib/identity/internal/oauth-account-unlink'
import { oauthAuthorizationUrl } from '@/lib/identity/internal/oauth-code-client'
import {
  enabledOAuthCodeProviders,
  oauthCodeConfig,
} from '@/lib/identity/internal/oauth-code-config'
import {
  createOAuthLinkState,
  oauthLinkCookieName,
  oauthStateCookieOptions,
} from '@/lib/identity/internal/oauth-code-state'
import { passwordPepperSet } from '@/lib/identity/internal/password-config'
import {
  clearIdentitySessionCookie,
  getAuthContext,
  IDENTITY_SESSION_COOKIE_NAME,
} from '@/lib/identity/kernel'
import { oauthLinkFeedback, oauthLinkTarget } from '@/lib/identity/oauth-link-feedback'
import { isOAuthProvider, type OAuthProvider } from '@/lib/identity/oauth-providers'
import { isOpaqueToken } from '@/lib/opaque-token'
import { resolveWebAuthnConfig } from '@/lib/webauthn-config'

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

function passkeyLoginAvailable() {
  try {
    return Boolean(resolveWebAuthnConfig())
  } catch {
    return false
  }
}

export async function DELETE(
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

    const { bindingId } = await readIdentityJson<Record<string, unknown>>(request)
    if (typeof bindingId !== 'string' || !isOpaqueToken(bindingId)) return failure(400, 'request')
    const oauthProviders: OAuthProvider[] = enabledOAuthCodeProviders()
    if (googleClientId()) oauthProviders.push('google')
    const passwordVersions = await passwordPepperSet().then(
      peppers => [...peppers.byVersion.keys()],
      () => [],
    )
    const result = await unlinkOAuthAccount(
      cloudflareBindings().db,
      context,
      { id: bindingId, provider },
      { oauthProviders, passwordVersions, passkey: passkeyLoginAvailable() },
    )
    if (result === 'last_method') return failure(409, result)
    if (result === 'not_found') return failure(404, result)
    if (result !== 'unlinked') return failure(result === 'reauth' ? 428 : 403, result)

    const signInAgain = context.session.authMethod === 'oidc'
    const response = withPrivateNoStore(
      NextResponse.json({
        redirectTo: signInAgain
          ? '/login?redirectKey=account_security'
          : oauthLinkTarget(provider, result),
      }),
    )
    response.cookies.set(oauthLinkCookieName(provider), '', {
      ...oauthStateCookieOptions,
      maxAge: 0,
    })
    return signInAgain ? clearIdentitySessionCookie(response) : response
  } catch (error) {
    if (error instanceof CsrfError) return failure(403, 'request')
    if (error instanceof IdentityRequestError) return failure(400, 'request')
    console.error('[identity] OAuth unlink unavailable', provider)
    return failure(503, 'unlink_unavailable')
  }
}
