import assert from 'node:assert/strict'

import { registerAccount } from '../lib/identity/account-registration.ts'
import {
  linkOAuthAccount,
  listOAuthAccountLinks,
} from '../lib/identity/internal/oauth-account-links.ts'
import { unlinkOAuthAccount } from '../lib/identity/internal/oauth-account-unlink.ts'
import { authenticateOAuth } from '../lib/identity/internal/oauth-authentication.ts'
import { RECENT_AUTHENTICATION_MS } from '../lib/identity/internal/recent-authentication.ts'
import { resolveAuthContext } from '../lib/identity/internal/session-resolution.ts'
import { createOpaqueToken } from '../lib/opaque-token.ts'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'

const database = await createMigratedDatabase()
const db = d1Adapter(database)
const signInOptions = { replacement: {}, beforeCreate: async () => {} }
const signIn = identity => authenticateOAuth(db, identity, signInOptions)
const contextFor = token => resolveAuthContext(db, token, Date.now(), { touch: false })
const methods = {
  oauthProviders: ['google', 'discord', 'github'],
  passwordVersions: [1],
  passkey: true,
}
const bindingFor = async (context, provider) =>
  (await listOAuthAccountLinks(db, context.account.id)).find(
    binding => binding.provider === provider,
  )
const accountCount = () =>
  database.prepare('SELECT count(*) AS count FROM identity_account').get().count

try {
  const google = {
    provider: 'google',
    uid: 'legacy-google',
    email: 'legacy@gmail.com',
    verifiedEmail: 'legacy@gmail.com',
  }
  const discord = {
    provider: 'discord',
    uid: 'discord-other-email',
    email: null,
    verifiedEmail: null,
  }
  const googleLogin = await signIn(google)
  const googleContext = await contextFor(googleLogin.token)
  const googleBinding = await bindingFor(googleContext, 'google')
  assert.equal(await unlinkOAuthAccount(db, googleContext, googleBinding, methods), 'last_method')

  const markLegacy = database.prepare(
    'UPDATE identity_account SET google_sub = ?, revision = revision + 1, write_nonce = ? WHERE id = ?',
  )
  markLegacy.run(google.uid, createOpaqueToken(), googleContext.account.id)
  assert.throws(
    () => markLegacy.run(null, createOpaqueToken(), googleContext.account.id),
    /subject is already bound/,
  )

  assert.equal(await linkOAuthAccount(db, googleContext, discord), 'linked')
  assert.equal(
    await unlinkOAuthAccount(db, googleContext, googleBinding, {
      ...methods,
      oauthProviders: ['google'],
    }),
    'last_method',
  )
  assert.equal(
    await unlinkOAuthAccount(
      db,
      googleContext,
      googleBinding,
      methods,
      googleContext.session.authenticatedAt + RECENT_AUTHENTICATION_MS + 1,
    ),
    'reauth',
  )
  const discordLogin = await signIn(discord)
  const discordContext = await contextFor(discordLogin.token)
  const discordBinding = await bindingFor(discordContext, 'discord')
  const before = accountCount()

  assert.equal(
    await unlinkOAuthAccount(
      db,
      googleContext,
      { id: discordBinding.id, provider: 'google' },
      methods,
    ),
    'not_found',
  )
  const concurrent = await Promise.all([
    unlinkOAuthAccount(db, googleContext, googleBinding, methods),
    unlinkOAuthAccount(db, discordContext, discordBinding, methods),
  ])
  assert.deepEqual(concurrent, ['unlinked', 'session'])
  assert.equal((await contextFor(googleLogin.token)).kind, 'anonymous')
  assert.equal((await contextFor(discordLogin.token)).kind, 'anonymous')
  assert.equal(
    database
      .prepare('SELECT google_sub, verified_email FROM identity_account WHERE id = ?')
      .get(googleContext.account.id).google_sub,
    null,
  )
  assert.equal(
    database
      .prepare('SELECT verified_email FROM identity_account WHERE id = ?')
      .get(googleContext.account.id).verified_email,
    google.email,
  )
  assert.equal((await signIn(google)).reason, 'unlinked')
  assert.equal((await signIn({ ...google, email: null, verifiedEmail: null })).reason, 'unlinked')
  assert.equal(accountCount(), before)

  const returning = await contextFor((await signIn(discord)).token)
  assert.equal(returning.account.id, googleContext.account.id)
  assert.equal(await linkOAuthAccount(db, returning, google), 'linked')
  assert.equal(await unlinkOAuthAccount(db, returning, googleBinding, methods), 'not_found')
  assert.equal(
    (await contextFor((await signIn(google)).token)).account.id,
    googleContext.account.id,
  )

  const pepper = { version: 1, key: new Uint8Array(32).fill(17) }
  const password = '测试使用的临时长密码 2026/09'
  const registered = await registerAccount(
    db,
    { username: 'unlink.test', displayName: '解绑测试', password, passwordConfirmation: password },
    { active: pepper, byVersion: new Map([[1, pepper]]) },
    { fetcher: async () => new Response('') },
  )
  assert.equal(registered.ok, true)
  const passwordContext = await contextFor(registered.token)
  const github = {
    provider: 'github',
    uid: 'github-password-support',
    email: null,
    verifiedEmail: null,
  }
  assert.equal(await linkOAuthAccount(db, passwordContext, github), 'linked')
  const githubBinding = await bindingFor(passwordContext, 'github')
  assert.equal(await unlinkOAuthAccount(db, returning, githubBinding, methods), 'not_found')
  assert.equal(
    await unlinkOAuthAccount(db, passwordContext, githubBinding, {
      ...methods,
      passwordVersions: [],
    }),
    'last_method',
  )
  const lockedAt = Date.now()
  const unlockAt = lockedAt + 60_000
  database
    .prepare(
      `UPDATE identity_password_credential
     SET failed_attempt_count = failed_attempt_count + 1, last_failed_at = ?, locked_until = ?,
         updated_at = ?, revision = revision + 1, write_nonce = ? WHERE account_id = ?`,
    )
    .run(lockedAt, unlockAt, lockedAt, createOpaqueToken(), passwordContext.account.id)
  assert.equal(await unlinkOAuthAccount(db, passwordContext, githubBinding, methods), 'last_method')
  assert.equal(
    await unlinkOAuthAccount(db, passwordContext, githubBinding, methods, unlockAt),
    'unlinked',
  )
  assert.equal((await contextFor(registered.token)).session.id, passwordContext.session.id)
  assert.equal((await signIn(github)).reason, 'unlinked')

  const githubWithPasskey = { ...github, uid: 'github-passkey-support' }
  const passkeyOwner = await contextFor((await signIn(githubWithPasskey)).token)
  database
    .prepare(
      `INSERT INTO identity_passkey_credential
      (credential_id, account_id, registration_kind, public_key, device_type, created_at)
     VALUES (?, ?, 'legacy_migration', ?, 'multiDevice', ?)`,
    )
    .run(createOpaqueToken(), passkeyOwner.account.id, Buffer.from('test-passkey'), Date.now())
  const passkeyBackupBinding = await bindingFor(passkeyOwner, 'github')
  assert.equal(
    await unlinkOAuthAccount(db, passkeyOwner, passkeyBackupBinding, {
      ...methods,
      passkey: false,
    }),
    'last_method',
  )
  assert.equal(
    await unlinkOAuthAccount(db, passkeyOwner, passkeyBackupBinding, methods),
    'unlinked',
  )
  assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
} finally {
  database.close()
}

console.log('OAuth unlink guard, legacy cleanup, session revocation and explicit relink passed')
