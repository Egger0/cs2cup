import 'server-only'

import type { OAuthProvider } from '../oauth-providers.ts'
import type { AuthenticatedAuthContext, IdentityDatabase } from './contracts.ts'
import { oauthLinkSessionError } from './oauth-account-links.ts'
import { RECENT_AUTHENTICATION_MS } from './recent-authentication.ts'
import { sessionHashForContext } from './session-context.ts'
import { resolveAuthContextFromHash } from './session-resolution.ts'

export async function unlinkOAuthAccount(
  database: IdentityDatabase,
  context: AuthenticatedAuthContext,
  binding: { id: string; provider: OAuthProvider },
  available: {
    oauthProviders: readonly OAuthProvider[]
    passwordVersions: readonly number[]
    passkey: boolean
  },
  now = Date.now(),
) {
  const tokenHash = sessionHashForContext(context)
  const denied = oauthLinkSessionError(context, undefined, now)
  if (denied || !tokenHash) return denied ?? 'session'

  const accountId = context.account.id
  const removed = await database
    .prepare(
      `DELETE FROM identity_oauth_account
       WHERE id = ? AND provider = ? AND user_id = ?
         AND EXISTS (
           SELECT 1 FROM identity_session AS session
           JOIN identity_account AS account ON account.id = session.account_id
           WHERE account.id = identity_oauth_account.user_id AND account.status = 'active'
             AND session.id = ? AND session.token_hash = ? AND session.revoked_at IS NULL
             AND session.security_version = account.security_version
             AND session.recovery_restricted = 0 AND session.authenticated_at BETWEEN ? AND ?
             AND session.idle_expires_at > ? AND session.absolute_expires_at > ?
         )
         AND (
           EXISTS (
             SELECT 1 FROM identity_oauth_account AS alternative
             WHERE alternative.user_id = identity_oauth_account.user_id
               AND alternative.id != identity_oauth_account.id
               AND alternative.provider IN (SELECT value FROM json_each(?))
           ) OR EXISTS (
             SELECT 1 FROM identity_password_credential AS password
             WHERE password.account_id = identity_oauth_account.user_id AND password.status = 'active'
               AND (password.locked_until IS NULL OR password.locked_until <= ?)
               AND password.pepper_version IN (SELECT value FROM json_each(?))
           ) OR (? = 1 AND EXISTS (
             SELECT 1 FROM identity_passkey_credential AS passkey
             WHERE passkey.account_id = identity_oauth_account.user_id AND passkey.status = 'active'
           ))
         )
       RETURNING id`,
    )
    .bind(
      binding.id,
      binding.provider,
      accountId,
      context.session.id,
      tokenHash,
      now - RECENT_AUTHENTICATION_MS,
      now,
      now,
      now,
      JSON.stringify(available.oauthProviders),
      now,
      JSON.stringify(available.passwordVersions),
      Number(available.passkey),
    )
    .first<{ id: string }>()

  if (removed) return 'unlinked'
  const current = await resolveAuthContextFromHash(database, tokenHash, now)
  if (current.kind === 'anonymous') return 'session'
  const existing = await database
    .prepare('SELECT id FROM identity_oauth_account WHERE id = ? AND provider = ? AND user_id = ?')
    .bind(binding.id, binding.provider, accountId)
    .first<{ id: string }>()
  return existing ? 'last_method' : 'not_found'
}
