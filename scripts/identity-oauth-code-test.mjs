import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'

import {
  fetchOAuthIdentity,
  oauthAuthorizationUrl,
  OAuthProviderError,
} from '../lib/identity/internal/oauth-code-client.ts'
import { oauthCodeConfig } from '../lib/identity/internal/oauth-code-config.ts'
import {
  createOAuthLinkState,
  createOAuthState,
  oauthLinkCookieName,
  oauthStateCookieName,
  readOAuthLinkState,
  readOAuthState,
} from '../lib/identity/internal/oauth-code-state.ts'
import { resolveAuthContext } from '../lib/identity/internal/session-resolution.ts'
import { createOpaqueToken, hashOpaqueToken } from '../lib/opaque-token.ts'
import { migrationFiles } from './sqlite-fixture.mjs'

const now = Date.now()
const origin = 'https://example.test'
function configFor(provider) {
  const prefix = provider.toUpperCase()
  return oauthCodeConfig(provider, {
    NEXT_PUBLIC_SITE_URL: origin,
    [`${prefix}_CLIENT_ID`]: 'test-client',
    [`${prefix}_CLIENT_SECRET`]: 'test-secret',
    [`${prefix}_REDIRECT_URI`]: `${origin}/api/auth/oauth/${provider}/callback`,
  })
}
assert.equal(oauthCodeConfig('github', {}), null)
assert.equal(
  oauthCodeConfig('github', {
    NEXT_PUBLIC_SITE_URL: origin,
    GITHUB_CLIENT_ID: 'test-client',
    GITHUB_CLIENT_SECRET: 'test-secret',
    GITHUB_REDIRECT_URI: 'https://other.test/api/auth/oauth/github/callback',
  }),
  null,
)

const pending = createOAuthState(
  new URLSearchParams({
    from: 'register',
    redirectKey: 'registration',
    tournamentSlug: 'example',
    returnTo: '//other.test',
  }),
  now,
)
const cookie = JSON.stringify(pending)
assert.equal(readOAuthState(cookie, [pending.state], now).tournamentSlug, 'example')
assert.equal(readOAuthState(cookie, [pending.state], now).returnTo, null)
assert.equal(readOAuthState(cookie, [createOpaqueToken()], now), null)
assert.equal(readOAuthState(cookie, [pending.state, pending.state], now), null)
assert.equal(readOAuthState(cookie, [pending.state], pending.expiresAt), null)
assert.equal(readOAuthLinkState(cookie, [pending.state], now), null)

const linkSessionId = createOpaqueToken()
const linkState = createOAuthLinkState(linkSessionId, now)
const linkCookie = JSON.stringify(linkState)
assert.notEqual(oauthLinkCookieName('discord'), oauthStateCookieName('discord'))
assert.notEqual(oauthLinkCookieName('github'), oauthLinkCookieName('discord'))
assert.deepEqual(readOAuthLinkState(linkCookie, [linkState.state], now), {
  sessionId: linkSessionId,
  verifier: linkState.verifier,
})
assert.equal(readOAuthLinkState(linkCookie, [pending.state], now), null)
assert.equal(readOAuthLinkState(linkCookie, [linkState.state, linkState.state], now), null)
assert.equal(readOAuthLinkState(linkCookie, [linkState.state], linkState.expiresAt), null)

const discord = configFor('discord')
const github = configFor('github')
for (const config of [discord, github]) {
  const auth = await oauthAuthorizationUrl(config, pending.state, pending.verifier)
  assert.equal(auth.searchParams.get('scope'), config.scope)
  assert.equal(auth.searchParams.get('state'), pending.state)
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(
    auth.searchParams.get('code_challenge'),
    createHash('sha256').update(pending.verifier).digest('base64url'),
  )
  assert.equal(auth.searchParams.has('client_secret'), false)
}

function fakeProvider(config, user, emails = [], status = 200) {
  const paths = []
  const fetcher = async (url, init) => {
    const path = new URL(url).pathname
    paths.push(path)
    assert.equal(init.redirect, 'manual')
    if (url === config.tokenUrl) {
      assert.equal(init.method, 'POST')
      assert.equal(init.body.get('code'), 'test-code')
      assert.equal(init.body.get('code_verifier'), pending.verifier)
      assert.equal(init.body.get('redirect_uri'), config.redirectUri)
      assert.equal(init.body.get('client_secret'), config.clientSecret)
      if (config.provider === 'discord')
        assert.equal(init.body.get('grant_type'), 'authorization_code')
      return Response.json({ access_token: 'test-access', token_type: 'Bearer' }, { status })
    }
    assert.equal(init.headers.Authorization, 'Bearer test-access')
    return Response.json(path === '/user/emails' ? emails : user)
  }
  return { fetcher, paths }
}

const discordProfile = {
  id: '123456789012345678',
  username: 'player',
  global_name: 'Global Name',
  avatar: 'a_0123456789abcdef0123456789abcdef',
  email: null,
  verified: true,
}
const discordFixture = fakeProvider(discord, discordProfile)
const discordIdentity = await fetchOAuthIdentity(
  discord,
  'test-code',
  pending.verifier,
  discordFixture.fetcher,
)
assert.equal(discordIdentity.uid, discordProfile.id)
assert.equal(discordIdentity.email, null)
assert.equal(discordIdentity.verifiedEmail, null)
assert.equal(discordIdentity.displayName, 'Global Name')
assert.equal(
  discordIdentity.avatar,
  `https://cdn.discordapp.com/avatars/${discordProfile.id}/${discordProfile.avatar}.gif`,
)
assert.deepEqual(discordFixture.paths, ['/api/v10/oauth2/token', '/api/v10/users/@me'])
const unverifiedDiscord = fakeProvider(discord, {
  ...discordProfile,
  email: 'unverified@example.test',
  verified: false,
})
assert.equal(
  (await fetchOAuthIdentity(discord, 'test-code', pending.verifier, unverifiedDiscord.fetcher))
    .verifiedEmail,
  null,
)
const verifiedDiscord = fakeProvider(discord, { ...discordProfile, email: 'Discord@example.test' })
assert.equal(
  (await fetchOAuthIdentity(discord, 'test-code', pending.verifier, verifiedDiscord.fetcher))
    .verifiedEmail,
  'discord@example.test',
)

const githubProfile = {
  id: 123,
  login: 'player',
  name: null,
  avatar_url: 'https://avatars.example.test/a',
  email: null,
}
const githubFixture = fakeProvider(github, githubProfile, [
  { primary: false, verified: true, email: 'other@example.test' },
  { primary: true, verified: false, email: 'not-verified@example.test' },
  { primary: true, verified: true, email: 'Primary@example.test' },
])
const githubIdentity = await fetchOAuthIdentity(
  github,
  'test-code',
  pending.verifier,
  githubFixture.fetcher,
)
assert.equal(githubIdentity.uid, '123')
assert.equal(githubIdentity.displayName, 'player')
assert.equal(githubIdentity.verifiedEmail, 'primary@example.test')
assert.deepEqual(githubFixture.paths, ['/login/oauth/access_token', '/user', '/user/emails'])
const publicUnverified = fakeProvider(github, { ...githubProfile, email: 'public@example.test' })
assert.equal(
  (await fetchOAuthIdentity(github, 'test-code', pending.verifier, publicUnverified.fetcher))
    .verifiedEmail,
  null,
)
for (const status of [400, 307]) {
  const denied = fakeProvider(github, githubProfile, [], status)
  await assert.rejects(
    () => fetchOAuthIdentity(github, 'test-code', pending.verifier, denied.fetcher),
    { name: OAuthProviderError.name, stage: 'token' },
  )
  assert.deepEqual(denied.paths, ['/login/oauth/access_token'])
}

const db = new DatabaseSync(':memory:')
const migrationName = '0071_oauth_accounts.sql'
const migrations = new URL('../cloudflare/d1/', import.meta.url)
try {
  db.exec('PRAGMA foreign_keys = ON')
  for (const file of await migrationFiles()) {
    if (file === migrationName) break
    db.exec(await readFile(new URL(file, migrations), 'utf8'))
  }
  const account = createOpaqueToken()
  const session = createOpaqueToken()
  const oldToken = createOpaqueToken()
  const insertLegacyAccount = db.prepare(`INSERT INTO identity_account
    (id, webauthn_user_handle, display_name, status, verification_state, google_sub, verified_email, created_at, updated_at)
    VALUES (?, ?, 'Existing Google user', 'active', 'legacy_unverified', ?, ?, 100, 100)`)
  insertLegacyAccount.run(account, createOpaqueToken(), 'existing-subject', 'existing@example.test')
  db.prepare(
    `INSERT INTO identity_session
    (id, token_hash, account_id, security_version, auth_method, created_at, last_seen_at, authenticated_at,
     idle_expires_at, absolute_expires_at)
    VALUES (?, ?, ?, 0, 'oidc', 100, 100, 100, 400, 800)`,
  ).run(session, await hashOpaqueToken(oldToken), account)
  db.exec(await readFile(new URL(migrationName, migrations), 'utf8'))
  const binding = db
    .prepare(
      'SELECT user_id, email FROM identity_oauth_account WHERE provider = ? AND provider_uid = ?',
    )
    .get('google', 'existing-subject')
  assert.equal(binding.user_id, account)
  assert.equal(binding.email, 'existing@example.test')
  const readDb = {
    prepare: query => ({
      bind: (...values) => ({ first: async () => db.prepare(query).get(...values) ?? null }),
    }),
  }
  const existing = await resolveAuthContext(readDb, oldToken, 200, { touch: false })
  assert.equal(existing.session.id, session)
  assert.equal(existing.account.id, account)

  const overlap = createOpaqueToken()
  insertLegacyAccount.run(overlap, createOpaqueToken(), 'rollout-subject', null)
  assert.equal(
    db
      .prepare("SELECT user_id FROM identity_oauth_account WHERE provider_uid = 'rollout-subject'")
      .get().user_id,
    overlap,
  )
  const newlyLinked = createOpaqueToken()
  insertLegacyAccount.run(newlyLinked, createOpaqueToken(), null, 'link@example.test')
  db.prepare(
    'UPDATE identity_account SET google_sub = ?, revision = 1, write_nonce = ? WHERE id = ?',
  ).run('rollout-link', createOpaqueToken(), newlyLinked)
  assert.equal(
    db
      .prepare("SELECT user_id FROM identity_oauth_account WHERE provider_uid = 'rollout-link'")
      .get().user_id,
    newlyLinked,
  )
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
} finally {
  db.close()
}

console.log('OAuth state, provider APIs, migration upgrade and existing Google sessions passed')
