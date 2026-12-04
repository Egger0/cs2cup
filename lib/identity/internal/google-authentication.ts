import 'server-only'

import { createOpaqueToken } from '../../opaque-token.ts'
import type { IdentityDatabase } from './contracts.ts'
import type { GoogleIdentity } from './google-token.ts'
import { securityEventStatement } from './security-event.ts'
import { evaluateDisplayName } from './self-registration-policy.ts'
import { createSessionDraft, prepareSessionInsert } from './session-draft.ts'
import { replacementStatements, type SessionReplacement } from './session-replacement.ts'

interface GoogleAccount {
  id: string
  status: string
  google_sub: string | null
}

function googleAccount(database: IdentityDatabase, identity: GoogleIdentity) {
  return database
    .prepare(
      `SELECT id, status, google_sub FROM identity_account
       WHERE google_sub = ? OR verified_email = ?
       ORDER BY (google_sub IS NOT NULL AND google_sub = ?) DESC
       LIMIT 1`,
    )
    .bind(identity.sub, identity.email, identity.sub)
    .first<GoogleAccount>()
}

export async function authenticateGoogle(
  database: IdentityDatabase,
  identity: GoogleIdentity,
  options: {
    replacement: SessionReplacement
    clientLabel?: string
    beforeCreate: () => Promise<void>
  },
) {
  let account = await googleAccount(database, identity)
  if (!account && (!identity.email || !identity.emailVerified)) {
    return { ok: false, reason: 'unverified_email' } as const
  }
  if (!account) await options.beforeCreate()

  for (let attempt = 0; ; attempt++) {
    if (account && account.status !== 'active') {
      return { ok: false, reason: 'account_unavailable' } as const
    }
    const binding = account?.google_sub === null
    if (
      (binding && !identity.googleControlsEmail) ||
      (account?.google_sub && account.google_sub !== identity.sub)
    ) {
      return { ok: false, reason: 'link_conflict' } as const
    }

    const now = Date.now()
    const accountId = account?.id ?? createOpaqueToken()
    const session = await createSessionDraft({
      accountId,
      authentication: { method: 'oidc', googleSub: identity.sub },
      displayMetadata: options.clientLabel ? { clientLabel: options.clientLabel } : undefined,
      now,
    })
    const accountChanges = []
    if (!account) {
      const name = evaluateDisplayName(identity.name)
      accountChanges.push(
        database
          .prepare(
            `INSERT INTO identity_account
               (id, webauthn_user_handle, display_name, status, verification_state,
                created_at, updated_at, google_sub, verified_email)
             VALUES (?, ?, ?, 'active', 'legacy_unverified', ?, ?, ?, ?)`,
          )
          .bind(
            accountId,
            createOpaqueToken(),
            name.ok ? name.displayName : 'Google 用户',
            now,
            now,
            identity.sub,
            identity.googleControlsEmail ? identity.email : null,
          ),
      )
    } else if (binding) {
      accountChanges.push(
        database
          .prepare(
            `UPDATE identity_account
             SET google_sub = ?, updated_at = MAX(updated_at, ?),
                 revision = revision + 1, write_nonce = ?
             WHERE id = ? AND verified_email = ? AND google_sub IS NULL AND status = 'active'`,
          )
          .bind(identity.sub, now, createOpaqueToken(), accountId, identity.email),
      )
    }

    try {
      await database.batch([
        ...accountChanges,
        prepareSessionInsert(database, session),
        await securityEventStatement(database, {
          eventType: !account
            ? 'account.created'
            : binding
              ? 'account.google_linked'
              : 'account.signed_in',
          actor: { type: 'account', accountId, sessionId: session.record.id },
          targetAccountId: accountId,
          resource: { type: 'platform' },
          correlationId: session.record.id,
          deduplicationScope: `google-sign-in:${session.record.id}`,
          details: { method: 'oidc', provider: 'google' },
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
      const current = await googleAccount(database, identity)
      if (
        !current ||
        (current.id === account?.id &&
          current.status === account.status &&
          current.google_sub === account.google_sub)
      ) {
        throw error
      }
      account = current
    }
  }
}
