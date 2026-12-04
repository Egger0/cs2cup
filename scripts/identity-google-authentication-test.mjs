import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'

import {
  googleOAuthIdentity,
  verifyGoogleCredential,
} from '../lib/identity/internal/google-token.ts'
import { authenticateOAuth } from '../lib/identity/internal/oauth-authentication.ts'
import { fetchGoogleOAuthSignIn } from '../lib/identity/internal/oauth-code-client.ts'
import { oauthCodeConfig } from '../lib/identity/internal/oauth-code-config.ts'
import { resolveAuthContext } from '../lib/identity/internal/session-resolution.ts'
import { hashOpaqueToken } from '../lib/opaque-token.ts'
import {
  createModeratedIdentityFixture,
  moderated,
  opaque,
} from './moderated-identity-schema-fixture.mjs'

const clientId = 'test.apps.googleusercontent.com'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const googleCerts = OAuth2Client.prototype.getFederatedSignonCertsAsync
OAuth2Client.prototype.getFederatedSignonCertsAsync = async () => ({
  certs: { test: publicKey.export({ type: 'spki', format: 'pem' }) },
  format: 'PEM',
})

function token(overrides = {}, signer = privateKey) {
  const now = Math.floor(Date.now() / 1000)
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const jwt = [
    encode({ alg: 'RS256', kid: 'test' }),
    encode({
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: '10000',
      iat: now - 60,
      exp: now + 600,
      email: 'Player@Gmail.com',
      email_verified: true,
      name: 'Google Player',
      picture: 'https://example.test/avatar',
      ...overrides,
    }),
  ].join('.')
  return `${jwt}.${sign('RSA-SHA256', Buffer.from(jwt), signer).toString('base64url')}`
}

const fixture = await createModeratedIdentityFixture()
const { database, execute } = fixture
const db = {
  prepare(query) {
    const statement = database.prepare(query)
    return {
      bind(...values) {
        return {
          first: async () => statement.get(...values) ?? null,
          all: async () => ({ results: statement.all(...values) }),
          run: () => statement.run(...values),
        }
      },
    }
  },
  async batch(statements) {
    database.exec('BEGIN IMMEDIATE')
    try {
      const results = statements.map(statement => statement.run())
      database.exec('COMMIT')
      return results
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  },
}
let creationsCharged = 0
const options = {
  replacement: {},
  beforeCreate: async () => {
    creationsCharged++
  },
}

function authenticateGoogle(database, identity, signInOptions) {
  return authenticateOAuth(database, googleOAuthIdentity(identity), {
    ...signInOptions,
    allowCreate: Boolean(identity.email && identity.emailVerified),
  })
}

try {
  const player = await verifyGoogleCredential(token(), clientId)
  assert.deepEqual(player, {
    sub: '10000',
    email: 'player@gmail.com',
    emailVerified: true,
    googleControlsEmail: true,
    name: 'Google Player',
    picture: 'https://example.test/avatar',
  })
  assert.equal(await verifyGoogleCredential(token(), 'other.apps.googleusercontent.com'), null)
  const nonce = opaque('n')
  assert.equal((await verifyGoogleCredential(token({ nonce }), clientId, nonce)).sub, player.sub)
  assert.equal(await verifyGoogleCredential(token(), clientId, nonce), null)
  assert.equal(await verifyGoogleCredential(token({ nonce: opaque('m') }), clientId, nonce), null)
  const config = oauthCodeConfig('google', {
    NEXT_PUBLIC_SITE_URL: 'https://example.test',
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: 'fixture-secret',
    GOOGLE_REDIRECT_URI: 'https://example.test/api/auth/oauth/google/callback',
  })
  const verifier = opaque('v')
  const originalFetch = globalThis.fetch
  let claims = { nonce }
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, 'https://oauth2.googleapis.com/token')
      assert.equal(init.method, 'POST')
      assert.equal(init.redirect, 'manual')
      assert.equal(init.body.get('client_id'), clientId)
      assert.equal(init.body.get('client_secret'), 'fixture-secret')
      assert.equal(init.body.get('redirect_uri'), config.redirectUri)
      assert.equal(init.body.get('code'), 'fixture-code')
      assert.equal(init.body.get('code_verifier'), verifier)
      assert.equal(init.body.get('grant_type'), 'authorization_code')
      return Response.json({ id_token: token(claims) })
    }
    const redirectSignIn = await fetchGoogleOAuthSignIn(config, 'fixture-code', verifier, nonce)
    assert.deepEqual(redirectSignIn, { identity: googleOAuthIdentity(player), allowCreate: true })
    claims = { nonce, email_verified: false }
    assert.equal(
      (await fetchGoogleOAuthSignIn(config, 'fixture-code', verifier, nonce)).allowCreate,
      false,
    )
    claims = { nonce: opaque('m') }
    assert.equal(await fetchGoogleOAuthSignIn(config, 'fixture-code', verifier, nonce), null)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(await verifyGoogleCredential(token({ iss: 'https://example.test' }), clientId), null)
  assert.equal(
    await verifyGoogleCredential(token({ exp: Math.floor(Date.now() / 1000) - 1 }), clientId),
    null,
  )
  const otherSigner = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  assert.equal(await verifyGoogleCredential(token({}, otherSigner), clientId), null)
  assert.equal(
    (
      await verifyGoogleCredential(
        token({ email: 'player@school.test', hd: 'school.test' }),
        clientId,
      )
    ).googleControlsEmail,
    true,
  )

  fixture.registerPasswordAccount()
  execute(
    `UPDATE identity_account SET verified_email = ?, revision = revision + 1, write_nonce = ?
     WHERE id = ?`,
    [player.email, opaque('v'), moderated.accountId],
  )

  const mismatched = await verifyGoogleCredential(
    token({ sub: 'other', email_verified: false }),
    clientId,
  )
  assert.equal((await authenticateGoogle(db, mismatched, options)).reason, 'link_conflict')
  const external = await verifyGoogleCredential(
    token({ sub: 'external', email: 'external@school.test' }),
    clientId,
  )
  assert.equal(external.googleControlsEmail, false)

  const linked = await authenticateGoogle(db, player, options)
  assert.equal(linked.ok, true)
  assert.equal(linked.created, false)
  const linkedContext = await resolveAuthContext(db, linked.token, Date.now())
  assert.equal(linkedContext.account.id, moderated.accountId)
  assert.equal(linkedContext.session.authMethod, 'oidc')
  assert.equal(linkedContext.session.recoveryRestricted, false)
  assert.equal(linkedContext.session.phishingResistantAt, null)
  assert.equal(
    database
      .prepare('SELECT id FROM identity_password_credential WHERE account_id = ?')
      .get(moderated.accountId).id,
    moderated.credentialId,
  )
  assert.equal(creationsCharged, 0)

  const discord = {
    provider: 'discord',
    uid: player.sub,
    email: player.email,
    verifiedEmail: player.email,
    username: 'player',
  }
  const github = { ...discord, provider: 'github' }
  const [discordLink, githubLink] = await Promise.all([
    authenticateOAuth(db, discord, options),
    authenticateOAuth(db, github, options),
  ])
  for (const result of [discordLink, githubLink]) {
    assert.equal(result.created, false)
    assert.equal(
      (await resolveAuthContext(db, result.token, Date.now())).account.id,
      moderated.accountId,
    )
  }
  const unverified = { ...discord, uid: '2', verifiedEmail: null }
  const separate = await authenticateOAuth(db, unverified, options)
  assert.equal(separate.created, true)
  assert.notEqual(
    (await resolveAuthContext(db, separate.token, Date.now())).account.id,
    moderated.accountId,
  )
  assert.equal(
    (await authenticateOAuth(db, { ...discord, uid: '3' }, options)).reason,
    'link_conflict',
  )

  const noEmail = { ...discord, uid: '4', email: null, verifiedEmail: null }
  const createdWithoutEmail = await authenticateOAuth(db, noEmail, options)
  const noEmailAccount = (await resolveAuthContext(db, createdWithoutEmail.token, Date.now()))
    .account
  assert.equal(createdWithoutEmail.created, true)
  assert.equal(
    database
      .prepare('SELECT email FROM identity_oauth_account WHERE user_id = ?')
      .get(noEmailAccount.id).email,
    null,
  )
  assert.equal(
    database
      .prepare('SELECT id FROM identity_password_credential WHERE account_id = ?')
      .get(noEmailAccount.id),
    undefined,
  )

  const changedEmail = await verifyGoogleCredential(
    token({ email: 'changed@school.test', email_verified: false }),
    clientId,
  )
  const returned = await authenticateGoogle(db, changedEmail, {
    ...options,
    replacement: { unifiedTokenHash: await hashOpaqueToken(linked.token) },
  })
  assert.equal(
    (await resolveAuthContext(db, returned.token, Date.now())).account.id,
    moderated.accountId,
  )
  assert.equal((await resolveAuthContext(db, linked.token, Date.now())).kind, 'anonymous')
  const conflicting = await verifyGoogleCredential(token({ sub: 'different' }), clientId)
  assert.equal((await authenticateGoogle(db, conflicting, options)).reason, 'link_conflict')
  assert.throws(
    () =>
      execute(
        `UPDATE identity_oauth_account SET provider_uid = ? WHERE user_id = ? AND provider = 'google'`,
        ['different', moderated.accountId],
      ),
    /binding is immutable/,
  )

  const newcomers = await Promise.all([
    authenticateGoogle(db, external, options),
    authenticateGoogle(db, external, options),
  ])
  assert.deepEqual(
    newcomers.map(result => result.ok),
    [true, true],
  )
  assert.equal(newcomers.filter(result => result.created).length, 1)
  const [first, second] = await Promise.all(
    newcomers.map(result => resolveAuthContext(db, result.token, Date.now())),
  )
  assert.equal(first.account.id, second.account.id)
  assert.equal(first.account.verificationState, 'legacy_unverified')
  assert.equal(
    database
      .prepare('SELECT verified_email FROM identity_account WHERE id = ?')
      .get(first.account.id).verified_email,
    null,
  )
  for (const table of [
    'identity_password_credential',
    'identity_membership_application',
    'identity_role_assignment',
  ]) {
    assert.equal(
      database
        .prepare(`SELECT count(*) AS count FROM ${table} WHERE account_id = ?`)
        .get(first.account.id).count,
      0,
    )
  }
  execute(
    `UPDATE identity_account
     SET status = 'locked', locked_at = ?, updated_at = ?, security_version = 1,
         revision = revision + 1, write_nonce = ?
     WHERE id = ?`,
    [Date.now(), Date.now(), opaque('l'), first.account.id],
  )
  assert.equal((await authenticateGoogle(db, external, options)).reason, 'account_unavailable')
  assert.equal((await resolveAuthContext(db, newcomers[0].token, Date.now())).kind, 'anonymous')
} finally {
  OAuth2Client.prototype.getFederatedSignonCertsAsync = googleCerts
  database.close()
}

console.log(
  'Google credential verification, account linking, concurrent registration and session tests passed',
)
