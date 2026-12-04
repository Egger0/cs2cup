# CS2 Cup

Tournament and club website for the NingboTech Esports Club.

Production: <https://cn.nbtesportsclub.online>

## Member registration

Public signup collects account credentials, identity evidence, contact information, and an
optional application note. Account creation and membership submission share one atomic D1
batch. Successful signup signs the user in with a pending application; staff approval is
still required for membership. Existing accounts can submit or update applications in `/account`.

## Stack

- Next.js 16 and React 19
- Cloudflare Workers through OpenNext
- Cloudflare D1 and R2

## Local development

Requires Node.js 24 and npm 11. A Cloudflare account or credentials are not required.

```sh
npm ci
npm run db:local:seed
npm run dev
```

`npm run dev` applies pending migrations and starts the site at `http://localhost:3000`.
Local D1 and R2 state is stored under `.local/cloudflare`.

Useful database commands:

```sh
npm run db:local:migrate
npm run db:local:seed
npm run db:local:reset
```

The seed login is `local-admin` / `local-admin`. It exists only in local fixture data.

## Environment boundary

Contributor commands use [`wrangler.local.jsonc`](./wrangler.local.jsonc). Its D1 and R2
bindings are local-only, remote bindings are disabled in code, and telemetry is disabled.
Browser checks also reject non-loopback origins and outbound requests.

[`wrangler.jsonc`](./wrangler.jsonc) is deployment configuration. `npm run cf:release` produces the
same bundle as Workers Builds and enforces its size budget without deploying or accessing remote
data. Use `npm run cf:build:local` to validate the local-only bindings.

Workers Builds reads its commands from the dashboard (Workers **Settings > Build**), not from this
repository. It builds only `main`, with `npm run cf:release`, and deploys with
`npx @opennextjs/cloudflare deploy`; builds for other branches are off so pull requests carry no
Cloudflare check or bot comment. Pending D1 migrations are applied by `build.command` in
`wrangler.jsonc`, which Wrangler runs before every deploy and which only acts inside a Workers
Builds `deploy` of `main`, so production cannot publish a Worker whose migrations failed. The
Workers Builds API token needs D1 Edit plus Worker publication permissions. Contributors must not
run remote migrations or deploy from local machines.

## Configuration

| Variable                                   | Production | Purpose                                           |
| ------------------------------------------ | ---------- | ------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`                     | Required   | Canonical HTTP(S) origin                          |
| `GOOGLE_CLIENT_ID`                         | Optional   | Web client ID for Google sign-in                  |
| `HOME_PREVIEW_COUNTDOWN`                   | Optional   | Allows fallback data in local previews            |
| `REGISTRATION_FINGERPRINT_SECRET`          | Required   | Root secret for abuse and identity key derivation |
| `REGISTRATION_CLIENT_IP_SOURCE`            | Required   | Trusted client IP header                          |
| `IDENTITY_PASSWORD_PEPPERS`                | Optional   | Versioned dedicated password pepper JSON          |
| `IDENTITY_PASSWORD_ACTIVE_PEPPER_VERSION`  | Optional   | Active password pepper version                    |
| `IDENTITY_AUTH_FINGERPRINT_KEYS`           | Optional   | Versioned dedicated auth fingerprint key JSON     |
| `IDENTITY_AUTH_FINGERPRINT_ACTIVE_VERSION` | Optional   | Active auth fingerprint key version               |
| `QQ_BOT_APP_ID`                            | Optional   | QQ official bot App ID                            |
| `QQ_BOT_APP_SECRET`                        | Optional   | QQ official bot App Secret                        |
| `QQ_BOT_ALLOWED_GROUP_OPEN_ID`             | Optional   | The single allowed QQ group OpenID                |

Never commit credentials or production secrets. If the dedicated identity key pairs are omitted,
the required registration fingerprint secret is domain-separated into stable password-pepper and
authentication-fingerprint keys. Configure both values of a dedicated pair together and retain old
password pepper versions while credentials still reference them.

## Google sign-in

Create a **Web application** OAuth client in Google Auth Platform. Add
`https://cn.nbtesportsclub.online` to **Authorized JavaScript origins** for production.
For local development, add `http://localhost` and `http://localhost:3000` to the development client.
Enter origins without a path or trailing slash. Account settings uses that origin for Google
account linking. Under **Authorized redirect URIs**, add
`https://cn.nbtesportsclub.online/api/auth/oauth/google/callback` for production or
`http://localhost:3000/api/auth/oauth/google/callback` for the development client.

Complete **Branding** with the app name, support email, authorized domain, homepage and privacy
policy. In **Audience**, use **External** for public accounts, add test users during testing,
and switch to **In production** for public rollout. The standard `openid`, `email` and `profile`
scopes are sufficient. See the [Google Identity Services setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).

Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` in the `nbt` Worker's
**Settings → Variables and Secrets** before deploying the sign-in pages. Choose **Secret** so
dashboard settings survive code deployments driven by `wrangler.jsonc`. For `npm run dev`,
set the development values in `.env.local`. The login and registration pages use an authorization
code redirect. The server validates the Google ID token and issues the existing site session.

An initial Google sign-in creates a passwordless account or links an active account with a matching
`identity_account.verified_email` when Google can vouch for the mailbox. Existing password accounts
start with an empty verified email. Populate it only through a flow that verifies ownership
independently. Member application contact fields are self-reported. A newly created Google account
can submit its membership application from the account page.

## Discord and GitHub sign-in

Set each provider's `*_CLIENT_ID`, `*_CLIENT_SECRET` and `*_REDIRECT_URI` at Worker runtime.
Use Worker Secrets for dashboard-managed values so the settings persist during deployment.
For local development, set the values in `.env.local` and use the localhost callbacks in
`.env.example`. The redirect URI must exactly match the site's canonical origin and callback path.

| Provider                                                                         | Production callback                                                |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Discord Developer Portal → OAuth2 → Redirects                                    | `https://cn.nbtesportsclub.online/api/auth/oauth/discord/callback` |
| GitHub → Settings → Developer settings → OAuth Apps → Authorization callback URL | `https://cn.nbtesportsclub.online/api/auth/oauth/github/callback`  |

Configure GitHub as an OAuth App. Use separate OAuth credentials for local development and
production. Discord requests `identify email`. GitHub requests
`read:user user:email`. The site uses the provider tokens to read identity information during
the callback and issues its own session.

Migration `0071_oauth_accounts.sql` copies existing Google bindings into `identity_oauth_account`.
The old Google column supports the deployment transition. Existing account and session IDs stay
the same. Discord and GitHub accounts can sign up without email. Auto-linking uses an existing
account's verified email and a verified address from the provider.

## QQ group bot

The optional QQ official bot webhook is `POST /api/qq/webhook`. Set all three `QQ_BOT_*` values as
Worker Secrets, configure that URL in QQ Open Platform, and subscribe to the group @-message and
`GROUP_MEMBER_ADD` events. The application validates QQ's signed callback, accepts only the
configured group OpenID, welcomes new members, and binds a QQ member to a site username through the
bind command. The unbind command removes the sender's own binding. Platform owners can use
**Sync QQ Command Panel** in Admin Settings to publish the group command panel. A Cloudflare Cron
trigger sends the configured morning greeting daily at 09:00 Asia/Shanghai. Do not put QQ secrets or
group OpenIDs in `wrangler.jsonc`.

For club matches, the group can list upcoming picks, submit a score by match number, and look up
the leaderboard after @-mentioning the bot. See `lib/qq-bot.ts` for the command names.
Eligible matches close at their scheduled start. Final results entered in CS2Cup enqueue a group
leaderboard for a five-minute Cron Trigger. The group must allow active messages. The lookup
command is available if the active message is not delivered.

The command panel includes daily check-in, ranking, current tournament, personal next match,
personal registrations, stardust balance, and current schedule commands. Personal commands expose
only the bound account's summary and never team contact details.

## Professional CS2 schedule

`/pro-matches` shows the next seven days of S-tier PandaScore fixtures by date and event.
Store `PANDASCORE_TOKEN` as an encrypted Worker Secret. The Worker fetches fixtures twice an
hour, saves the latest snapshot in D1, and copies missing team logos into R2. The optional
VPS publisher in `scripts/vps` uses the same S-tier filter and can seed the site during cutover.
Its uploads and manual Worker refresh requests are verified using `PRO_FIXTURES_PUBLIC_KEY`.
Keep the signing private key on the VPS and access tokens out of source control.

## Quality

```sh
npm run check
npm run cf:release
npm run cf:build
npm run cf:size
npm run cf:build:local
npm run browser:smoke
npm run browser:check
```

`npm run check` covers formatting, types, ESLint, deterministic offline tests, repository safety,
and source-size limits. `npm test` runs every `test:*` script that no other script calls, in
parallel, so a new suite only needs a `test:` name. Pull requests run `Checks` and 16 `Browser`
shards at once, each within three minutes. Every shard restores the shared Next.js build cache and
the cached Chromium headless shell, builds the Worker, and runs its own scripts with `npm run
browser:smoke -- --skip-build --only=a11y`. `SHARD=1/2` splits `a11y`, `share-browser`, `perf` and
`frontend-browser` across shards, and one shard enforces the Worker size budget. Pushes to `main`
run `Checks` and refresh both caches. Markdown-only changes skip CI. Locally, `npm run
browser:smoke` runs read-only checks three at a time, checks that write data in sequence, and the
performance budget alone. The full browser gate is available on demand; it resets disposable
`.local/cloudflare` state and adds the performance budget and remaining identity journeys against
the same loopback Worker and D1 state:

```sh
npm run a11y
npm run keyboard
node scripts/identity-signup-browser.mjs
npm run perf
node scripts/identity-migration-browser.mjs
node scripts/identity-browser.mjs
```

The identity browser flow covers membership review, team registration from a pending
application, account-owned registrations, Passkey enrollment/sign-in, recovery codes, and session
revocation against the same local Worker and D1 state.

Source files carry no comments; naming and structure carry the meaning, and rule exceptions live in
configuration rather than inline directives. Repository documentation, configuration, identifiers,
and file names use English. User-facing copy may use Chinese. Source files are limited to 300
non-empty lines. Design documents and implementation plans stay in the untracked `docs/`.

## Structure

| Path                  | Responsibility                         |
| --------------------- | -------------------------------------- |
| `app`                 | Public and admin routes                |
| `components`          | UI, layout, and domain components      |
| `lib/queries`         | Public and authenticated data access   |
| `lib`                 | Domain and infrastructure code         |
| `cloudflare/d1`       | Schema and production migrations       |
| `cloudflare/fixtures` | Local deterministic fixture data       |
| `scripts`             | Local tooling and deterministic checks |
| `.github/workflows`   | Quality and repository automation      |
