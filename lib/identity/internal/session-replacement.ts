import 'server-only'

import { createOpaqueToken } from '../../opaque-token.ts'
import type { IdentityDatabase } from './contracts.ts'

export interface SessionReplacement {
  readonly unifiedTokenHash?: string | null
  readonly legacyAdminTokenHash?: string | null
  readonly legacyParticipantTokenHash?: string | null
}

function validOptionalHash(value: string | null | undefined) {
  return value === undefined || value === null || /^[0-9a-f]{64}$/.test(value)
}

export function replacementStatements(
  database: IdentityDatabase,
  replacement: SessionReplacement,
  now: number,
) {
  if (
    !validOptionalHash(replacement.unifiedTokenHash) ||
    !validOptionalHash(replacement.legacyAdminTokenHash) ||
    !validOptionalHash(replacement.legacyParticipantTokenHash)
  ) {
    throw new TypeError('Invalid session replacement input')
  }
  const statements = []
  if (replacement.unifiedTokenHash) {
    statements.push(
      database
        .prepare(
          `UPDATE identity_session
           SET revoked_at = ?, revoke_reason = 'replaced_by_sign_in',
               revision = revision + 1, write_nonce = ?
           WHERE token_hash = ? AND revoked_at IS NULL`,
        )
        .bind(now, createOpaqueToken(), replacement.unifiedTokenHash),
    )
  }
  if (replacement.legacyAdminTokenHash) {
    statements.push(
      database
        .prepare('DELETE FROM admin_session WHERE token_hash = ?')
        .bind(replacement.legacyAdminTokenHash),
    )
  }
  if (replacement.legacyParticipantTokenHash) {
    statements.push(
      database
        .prepare('DELETE FROM participant_session WHERE token_hash = ?')
        .bind(replacement.legacyParticipantTokenHash),
    )
  }
  return statements
}
