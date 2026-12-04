import 'server-only'

import { createOpaqueToken } from '../../opaque-token.ts'
import type { OAuthIdentity, OAuthProvider } from '../oauth-providers.ts'
import type { AuthContext, AuthenticatedAuthContext, IdentityDatabase } from './contracts.ts'
import { hasRecentAuthentication, RECENT_AUTHENTICATION_MS } from './recent-authentication.ts'
import { sessionHashForContext } from './session-context.ts'

export function oauthLinkSessionError(context: AuthContext, sessionId?: string, now = Date.now()) {
  if (context.kind !== 'authenticated' || (sessionId && context.session.id !== sessionId)) {
    return 'session'
  }
  if (context.session.recoveryRestricted) return 'restricted'
  if (!hasRecentAuthentication(context, now)) return 'reauth'
  return null
}

export async function listOAuthAccountLinks(database: IdentityDatabase, accountId: string) {
  const { results } = await database
    .prepare('SELECT id, provider, username FROM identity_oauth_account WHERE user_id = ?')
    .bind(accountId)
    .all<{ id: string; provider: OAuthProvider; username: string | null }>()
  return results
}

export async function linkOAuthAccount(
  database: IdentityDatabase,
  context: AuthenticatedAuthContext,
  identity: OAuthIdentity,
  now = Date.now(),
) {
  const tokenHash = sessionHashForContext(context)
  const sessionError = oauthLinkSessionError(context, undefined, now)
  if (sessionError || !tokenHash) return sessionError ?? 'session'

  const { id: accountId } = context.account
  const result = await database
    .prepare(
      `INSERT INTO identity_oauth_account
         (id, user_id, provider, provider_uid, email, username, avatar, created_at, updated_at)
       SELECT ?, account.id, ?, ?, ?, ?, ?, ?, ? FROM identity_session AS session
       JOIN identity_account AS account ON account.id = session.account_id
       WHERE account.id = ? AND account.status = 'active'
           AND session.id = ? AND session.token_hash = ? AND session.revoked_at IS NULL
           AND session.security_version = account.security_version
           AND session.recovery_restricted = 0 AND session.authenticated_at BETWEEN ? AND ?
           AND session.idle_expires_at > ? AND session.absolute_expires_at > ?
       ON CONFLICT DO NOTHING RETURNING id`,
    )
    .bind(
      createOpaqueToken(),
      identity.provider,
      identity.uid,
      identity.provider === 'google' ? identity.verifiedEmail : identity.email,
      identity.username ?? null,
      identity.avatar ?? null,
      now,
      now,
      accountId,
      context.session.id,
      tokenHash,
      now - RECENT_AUTHENTICATION_MS,
      now,
      now,
      now,
    )
    .first<{ id: string }>()
  if (result) return 'linked'

  const binding = await database
    .prepare(
      `SELECT user_id, provider_uid FROM identity_oauth_account
       WHERE provider = ? AND (provider_uid = ? OR user_id = ?) LIMIT 1`,
    )
    .bind(identity.provider, identity.uid, accountId)
    .first<{ user_id: string; provider_uid: string }>()
  if (!binding) return 'session'
  return binding.user_id === accountId && binding.provider_uid === identity.uid
    ? 'linked'
    : 'conflict'
}
