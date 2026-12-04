import 'server-only'

import { createOpaqueToken, isOpaqueToken } from '../../opaque-token.ts'
import { isParticipantReturnPath } from '../../participant-return.ts'
import { registrationSlug } from '../../registration-navigation.ts'
import type { OAuthProvider } from '../oauth-providers.ts'
import { isIdentityRedirectKey } from '../redirects.ts'

const LIFETIME_SECONDS = 10 * 60

export const oauthStateCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
  maxAge: LIFETIME_SECONDS,
} as const

export function oauthStateCookieName(provider: OAuthProvider) {
  return `__Host-cs2cup_oauth_${provider}`
}

export function oauthLinkCookieName(provider: OAuthProvider) {
  return `__Host-cs2cup_oauth_link_${provider}`
}

export function oauthDestinationFields(input: Record<string, unknown>) {
  return {
    from: input.from === 'register' ? 'register' : 'login',
    returnTo: isParticipantReturnPath(input.returnTo) ? input.returnTo : null,
    redirectKey: isIdentityRedirectKey(input.redirectKey) ? input.redirectKey : 'account',
    tournamentSlug: registrationSlug(input.tournamentSlug),
  } as const
}

export function createOAuthState(query: URLSearchParams, now = Date.now()) {
  return {
    state: createOpaqueToken(),
    verifier: createOpaqueToken(),
    nonce: createOpaqueToken(),
    expiresAt: now + LIFETIME_SECONDS * 1000,
    ...oauthDestinationFields(Object.fromEntries(query)),
  }
}

export function createOAuthLinkState(sessionId: string, now = Date.now()) {
  return {
    state: createOpaqueToken(),
    verifier: createOpaqueToken(),
    expiresAt: now + LIFETIME_SECONDS * 1000,
    sessionId,
  }
}

function readStateCookie(cookie: string | undefined, states: string[], now: number) {
  const candidate = states[0]
  if (
    !cookie ||
    cookie.length > 1024 ||
    states.length !== 1 ||
    !candidate ||
    !isOpaqueToken(candidate)
  ) {
    return null
  }
  try {
    const value: unknown = JSON.parse(cookie)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const entry = value as Record<string, unknown>
    if (
      entry.state !== candidate ||
      typeof entry.verifier !== 'string' ||
      !isOpaqueToken(entry.verifier) ||
      typeof entry.expiresAt !== 'number' ||
      !Number.isSafeInteger(entry.expiresAt) ||
      entry.expiresAt <= now ||
      entry.expiresAt > now + LIFETIME_SECONDS * 1000
    ) {
      return null
    }
    return { entry, verifier: entry.verifier }
  } catch {
    return null
  }
}

export function readOAuthState(cookie: string | undefined, states: string[], now = Date.now()) {
  const state = readStateCookie(cookie, states, now)
  if (!state) return null
  const nonce = state.entry.nonce
  return {
    ...oauthDestinationFields(state.entry),
    verifier: state.verifier,
    nonce: typeof nonce === 'string' && isOpaqueToken(nonce) ? nonce : null,
  }
}

export function readOAuthLinkState(cookie: string | undefined, states: string[], now = Date.now()) {
  const state = readStateCookie(cookie, states, now)
  const sessionId = state?.entry.sessionId
  return state && typeof sessionId === 'string' && isOpaqueToken(sessionId)
    ? { verifier: state.verifier, sessionId }
    : null
}
