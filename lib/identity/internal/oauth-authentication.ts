import 'server-only'

import { createOpaqueToken } from '../../opaque-token.ts'
import { OAUTH_PROVIDER_NAMES, type OAuthIdentity } from '../oauth-providers.ts'
import type { IdentityDatabase } from './contracts.ts'
import { securityEventStatement } from './security-event.ts'
import { evaluateDisplayName } from './self-registration-policy.ts'
import { createSessionDraft, prepareSessionInsert } from './session-draft.ts'
import { replacementStatements, type SessionReplacement } from './session-replacement.ts'

interface OAuthAccount {
  id: string | null
  status: string
  provider_uid: string | null
}

function findAccount(database: IdentityDatabase, identity: OAuthIdentity) {
  return database
    .prepare(
      `SELECT account.id, COALESCE(account.status, 'unlinked') AS status, binding.provider_uid
       FROM (
         SELECT user_id AS id, 0 AS priority FROM identity_oauth_account
         WHERE provider = ? AND provider_uid = ?
         UNION ALL
         SELECT NULL, 1 FROM identity_oauth_unlinked WHERE provider = ? AND provider_uid = ?
         UNION ALL
         SELECT id, 2 FROM identity_account WHERE verified_email = ?
         ORDER BY priority LIMIT 1
       ) AS candidate
       LEFT JOIN identity_account AS account ON account.id = candidate.id
       LEFT JOIN identity_oauth_account AS binding ON binding.user_id = account.id AND binding.provider = ?`,
    )
    .bind(
      identity.provider,
      identity.uid,
      identity.provider,
      identity.uid,
      identity.provider === 'google' ? identity.email : identity.verifiedEmail,
      identity.provider,
    )
    .first<OAuthAccount>()
}

function prepareAccount(
  database: IdentityDatabase,
  identity: OAuthIdentity,
  id: string,
  now: number,
) {
  const name = evaluateDisplayName(identity.displayName)
  const username = evaluateDisplayName(identity.username)
  return database
    .prepare(
      `INSERT INTO identity_account
         (id, webauthn_user_handle, display_name, status, verification_state, created_at,
          updated_at, verified_email)
       VALUES (?, ?, ?, 'active', 'legacy_unverified', ?, ?, ?)`,
    )
    .bind(
      id,
      createOpaqueToken(),
      name.ok
        ? name.displayName
        : username.ok
          ? username.displayName
          : `${OAUTH_PROVIDER_NAMES[identity.provider]} 用户`,
      now,
      now,
      identity.verifiedEmail,
    )
}

export async function authenticateOAuth(
  database: IdentityDatabase,
  identity: OAuthIdentity,
  options: {
    replacement: SessionReplacement
    clientLabel?: string
    allowCreate?: boolean
    beforeCreate: () => Promise<void>
  },
) {
  let account = await findAccount(database, identity)
  if (!account && options.allowCreate === false) {
    return { ok: false, reason: 'unverified_email' } as const
  }
  if (!account) await options.beforeCreate()

  for (let attempt = 0; ; attempt++) {
    if (account?.status === 'unlinked') {
      return { ok: false, reason: 'unlinked' } as const
    }
    if (account && account.status !== 'active') {
      return { ok: false, reason: 'account_unavailable' } as const
    }
    if (account?.provider_uid && account.provider_uid !== identity.uid) {
      return { ok: false, reason: 'link_conflict' } as const
    }

    const now = Date.now()
    const accountId = account?.id ?? createOpaqueToken()
    const existingBinding = account?.provider_uid === identity.uid
    if (account && !existingBinding && !identity.verifiedEmail) {
      return { ok: false, reason: 'link_conflict' } as const
    }
    const email = identity.provider === 'google' ? identity.verifiedEmail : identity.email
    const bindingStatement = existingBinding
      ? database
          .prepare(
            `UPDATE identity_oauth_account
             SET email = ?, username = ?, avatar = ?, updated_at = MAX(updated_at, ?)
             WHERE user_id = ? AND provider = ? AND provider_uid = ?
               AND (email IS NOT ? OR username IS NOT ? OR avatar IS NOT ?)`,
          )
          .bind(
            email,
            identity.username ?? null,
            identity.avatar ?? null,
            now,
            accountId,
            identity.provider,
            identity.uid,
            email,
            identity.username ?? null,
            identity.avatar ?? null,
          )
      : database
          .prepare(
            `INSERT INTO identity_oauth_account
               (id, user_id, provider, provider_uid, email, username, avatar, created_at, updated_at)
             SELECT ?, id, ?, ?, ?, ?, ?, ?, ? FROM identity_account
             WHERE id = ? AND status = 'active' AND (? = 0 OR verified_email = ?)
               AND NOT EXISTS (
                 SELECT 1 FROM identity_oauth_unlinked WHERE provider = ? AND provider_uid = ?
               )`,
          )
          .bind(
            createOpaqueToken(),
            identity.provider,
            identity.uid,
            email,
            identity.username ?? null,
            identity.avatar ?? null,
            now,
            now,
            accountId,
            account ? 1 : 0,
            identity.verifiedEmail,
            identity.provider,
            identity.uid,
          )

    const session = await createSessionDraft({
      accountId,
      authentication: { method: 'oidc', oauth: { provider: identity.provider, uid: identity.uid } },
      displayMetadata: options.clientLabel ? { clientLabel: options.clientLabel } : undefined,
      now,
    })
    try {
      await database.batch([
        ...(account ? [] : [prepareAccount(database, identity, accountId, now)]),
        bindingStatement,
        prepareSessionInsert(database, session),
        await securityEventStatement(database, {
          eventType: !account
            ? 'account.created'
            : existingBinding
              ? 'account.signed_in'
              : `account.${identity.provider}_linked`,
          actor: { type: 'account', accountId, sessionId: session.record.id },
          targetAccountId: accountId,
          resource: { type: 'platform' },
          correlationId: session.record.id,
          deduplicationScope: `${identity.provider}-sign-in:${session.record.id}`,
          details: { method: 'oidc', provider: identity.provider },
          createdAt: now,
        }),
        ...replacementStatements(database, options.replacement, now),
      ])
      return {
        ok: true,
        created: !account,
        token: session.token,
        absoluteExpiresAt: session.record.absoluteExpiresAt,
      } as const
    } catch (error) {
      if (attempt !== 0) throw error
      const current = await findAccount(database, identity)
      if (
        !current ||
        (current.id === account?.id &&
          current.status === account.status &&
          current.provider_uid === account.provider_uid)
      ) {
        throw error
      }
      account = current
    }
  }
}
