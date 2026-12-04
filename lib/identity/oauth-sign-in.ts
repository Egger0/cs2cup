import 'server-only'

import type { NextRequest, NextResponse } from 'next/server'
import { clearAdminSessionCookie } from '../auth.ts'
import { cloudflareBindings } from '../cloudflare-bindings.ts'
import { legacySessionStateFromRequest } from '../legacy-session-state.ts'
import { hashOpaqueToken } from '../opaque-token.ts'
import { clearParticipantSessionCookie } from '../participant-auth.ts'
import { registrationAccountHref } from '../registration-navigation.ts'
import { chargeAuthAttempts } from './internal/auth-attempts.ts'
import { activeAuthFingerprintKey } from './internal/auth-fingerprint-config.ts'
import { networkAuthAttemptCharge } from './internal/auth-network.ts'
import { authenticateOAuth } from './internal/oauth-authentication.ts'
import { oauthDestinationFields } from './internal/oauth-code-state.ts'
import { clientSessionLabel } from './internal/session-display.ts'
import { IDENTITY_SESSION_COOKIE_NAME, setIdentitySessionCookie } from './kernel.ts'
import type { OAuthIdentity } from './oauth-providers.ts'
import { resolveIdentityRedirect } from './redirects.ts'

export async function signInWithOAuth(
  request: NextRequest,
  verify: () => Promise<{ identity: OAuthIdentity; allowCreate?: boolean } | null>,
) {
  const database = cloudflareBindings().db
  const fingerprintKey = await activeAuthFingerprintKey()
  await chargeAuthAttempts(database, 'sign_in', [
    await networkAuthAttemptCharge(request.headers, 'sign_in', fingerprintKey, 50),
  ])
  const profile = await verify()
  if (!profile) return { ok: false, reason: 'invalid_credential' } as const

  const currentToken = request.cookies.get(IDENTITY_SESSION_COOKIE_NAME)?.value
  const [unifiedTokenHash, legacy] = await Promise.all([
    currentToken ? hashOpaqueToken(currentToken) : null,
    legacySessionStateFromRequest(request),
  ])
  return authenticateOAuth(database, profile.identity, {
    replacement: {
      unifiedTokenHash,
      legacyAdminTokenHash: legacy.adminTokenHash,
      legacyParticipantTokenHash: legacy.participantTokenHash,
    },
    clientLabel: clientSessionLabel(request.headers),
    allowCreate: profile.allowCreate,
    beforeCreate: async () =>
      chargeAuthAttempts(database, 'enrollment', [
        await networkAuthAttemptCharge(request.headers, 'enrollment', fingerprintKey, 40),
      ]),
  })
}

export function oauthSuccessTarget(created: boolean, params: Record<string, unknown>) {
  const { tournamentSlug, redirectKey, returnTo } = oauthDestinationFields(params)
  return created
    ? `${registrationAccountHref(tournamentSlug)}#membership`
    : (returnTo ?? resolveIdentityRedirect(redirectKey, { tournamentSlug }))
}

export function setOAuthSession(
  response: NextResponse,
  result: { token: string; absoluteExpiresAt: number },
) {
  clearParticipantSessionCookie(clearAdminSessionCookie(response))
  return setIdentitySessionCookie(response, result.token, result.absoluteExpiresAt)
}
