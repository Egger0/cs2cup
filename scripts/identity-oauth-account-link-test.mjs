import assert from 'node:assert/strict'

import {
  linkOAuthAccount,
  listOAuthAccountLinks,
  oauthLinkSessionError,
} from '../lib/identity/internal/oauth-account-links.ts'
import { authenticateOAuth } from '../lib/identity/internal/oauth-authentication.ts'
import { RECENT_AUTHENTICATION_MS } from '../lib/identity/internal/recent-authentication.ts'
import { resolveAuthContext } from '../lib/identity/internal/session-resolution.ts'
import { revokeSession } from '../lib/identity/internal/session-revocation.ts'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'

const database = await createMigratedDatabase()
const db = d1Adapter(database)
const signIn = identity =>
  authenticateOAuth(db, identity, { replacement: {}, beforeCreate: async () => {} })
const contextFor = token => resolveAuthContext(db, token, Date.now(), { touch: false })
const accountCount = () =>
  database.prepare('SELECT count(*) AS count FROM identity_account').get().count

try {
  const google = {
    provider: 'google',
    uid: 'google-existing',
    email: 'existing@gmail.com',
    verifiedEmail: 'existing@gmail.com',
    username: 'Existing Google',
  }
  const takenDiscord = {
    provider: 'discord',
    uid: 'discord-taken',
    email: 'different@example.test',
    verifiedEmail: 'different@example.test',
  }
  const unlinkedDiscord = { ...takenDiscord, uid: 'discord-unlinked', username: 'Manual Discord' }
  const withoutEmail = {
    provider: 'github',
    uid: 'github-unlinked',
    email: null,
    verifiedEmail: null,
  }
  const alternateGoogle = {
    ...google,
    uid: 'google-other',
    email: 'other@gmail.com',
    verifiedEmail: 'other@gmail.com',
  }
  const owner = await signIn(google)
  const sameAccount = await signIn(google)
  const occupied = await contextFor((await signIn(takenDiscord)).token)
  const withoutGoogle = { ...takenDiscord, uid: 'discord-other', email: null, verifiedEmail: null }
  const other = await signIn(withoutGoogle)
  const original = await contextFor(owner.token)
  const secondSession = await contextFor(sameAccount.token)
  const before = accountCount()

  assert.equal(oauthLinkSessionError(original, secondSession.session.id), 'session')
  assert.equal(
    oauthLinkSessionError(
      original,
      original.session.id,
      original.session.authenticatedAt + RECENT_AUTHENTICATION_MS + 1,
    ),
    'reauth',
  )
  assert.equal(
    oauthLinkSessionError({
      ...original,
      session: { ...original.session, recoveryRestricted: true },
    }),
    'restricted',
  )
  assert.equal(await linkOAuthAccount(db, original, takenDiscord), 'conflict')
  assert.equal(await linkOAuthAccount(db, original, unlinkedDiscord), 'linked')
  assert.equal(await linkOAuthAccount(db, original, unlinkedDiscord), 'linked')
  assert.equal(
    await linkOAuthAccount(db, original, { ...unlinkedDiscord, uid: 'another-discord' }),
    'conflict',
  )
  assert.equal(await linkOAuthAccount(db, original, withoutEmail), 'linked')
  assert.deepEqual(
    (await listOAuthAccountLinks(db, original.account.id)).map(link => link.provider).sort(),
    ['discord', 'github', 'google'],
  )
  assert.equal((await contextFor(owner.token)).session.id, original.session.id)

  const revoked = await contextFor(other.token)
  assert.equal(await revokeSession(db, revoked, 'Test logout before binding'), true)
  assert.equal(await linkOAuthAccount(db, revoked, alternateGoogle), 'session')
  const fresh = await contextFor((await signIn(withoutGoogle)).token)
  assert.equal(await linkOAuthAccount(db, fresh, alternateGoogle), 'linked')

  const contestedGitHub = { ...withoutEmail, uid: 'github-contested' }
  const outcomes = await Promise.all([
    linkOAuthAccount(db, occupied, contestedGitHub),
    linkOAuthAccount(db, fresh, contestedGitHub),
  ])
  assert.deepEqual(outcomes.toSorted(), ['conflict', 'linked'])

  assert.equal(await revokeSession(db, original, 'Test logout after binding'), true)
  assert.equal((await contextFor(owner.token)).kind, 'anonymous')
  for (const [identity, expectedAccountId] of [
    [unlinkedDiscord, original.account.id],
    [withoutEmail, original.account.id],
    [alternateGoogle, fresh.account.id],
    [takenDiscord, occupied.account.id],
  ]) {
    const login = await signIn(identity)
    assert.equal(login.created, false)
    assert.equal((await contextFor(login.token)).account.id, expectedAccountId)
  }
  assert.equal(accountCount(), before)
  assert.equal(
    database
      .prepare('SELECT verified_email FROM identity_account WHERE id = ?')
      .get(original.account.id).verified_email,
    google.email,
  )
} finally {
  database.close()
}

console.log('Manual OAuth account binding, provider conflicts and original-account sign-in passed')
