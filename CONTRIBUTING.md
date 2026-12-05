# Contributing

Open an issue before large changes so the approach can be agreed first. Small fixes can go
straight to a pull request.

## Workflow

1. Branch from `main`.
2. Make one logical change per commit, and write messages in
   [Conventional Commits](https://www.conventionalcommits.org/) form, such as
   `fix(auth): keep the session after linking`.
3. Run `npm run check` before pushing.
4. Open a pull request. It is squash-merged, so its title becomes the commit subject on `main`.

`main` deploys to production through Cloudflare Workers Builds. Don't deploy or run remote
migrations from a local machine. Migrations run before the new Worker is uploaded, so a change
that drops a table or column ships in two pull requests: first stop using it, then drop it.

## Conventions

Source files carry no comments; naming and structure carry the meaning, and rule exceptions live in
configuration rather than inline directives. Repository documentation, configuration, identifiers,
and file names use English. User-facing copy may use Chinese. Source files are limited to 300
non-empty lines. Design documents and implementation plans stay in the untracked `docs/`.

## Checks

```sh
npm run check
npm run cf:release
npm run cf:build
npm run cf:size
npm run cf:build:local
npm run browser:smoke
npm run browser:check
```

`npm run check` covers formatting, types, ESLint, deterministic offline tests, repository
safety, and source-size limits. `npm test` runs every `test:*` script that no other script calls,
in parallel, so a new suite only needs a `test:` name.

Pull requests run `Checks` and 16 `Browser` shards in parallel, and the whole run stays under
three minutes. Each shard restores the Next.js build cache and the Chromium headless shell, builds
the Worker, and runs its scripts, for example
`npm run browser:smoke -- --skip-build --only=a11y`. `SHARD=1/2` splits `a11y`, `share-browser`,
`perf`, and `frontend-browser` across shards, and one shard enforces the Worker size budget.
Pushes to `main` run `Checks` and refresh both caches. Markdown-only changes skip CI, and
Android-only changes run only the Android workflow.

Locally, `npm run browser:smoke` runs read-only checks three at a time, then the checks that write
data in sequence, then the performance budget. The full browser gate runs on demand. It resets the
disposable `.local/cloudflare` state and adds the remaining identity journeys against the same
loopback Worker and D1 state:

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

## Android releases

The Android workflow builds an unsigned release APK for every pull request that touches
`android/`. To publish a version, push an annotated tag whose message becomes the release notes:

```sh
git tag -a android-v0.0.2 -m "Short summary of what changed"
git push origin android-v0.0.2
```

The tag must match `android-vMAJOR.MINOR.PATCH` with MINOR and PATCH below 100. The workflow
signs the APK with the keystore in the repository secrets, checks that its certificate is listed in
`android/signing.json`, and attaches the APK and its `SHA256SUMS` to a GitHub release. Versions
below 1.0.0 are marked as prereleases.

### Signing key

Android accepts updates only when they are signed with the same key as the installed app, so the
key must never be lost. It lives in the repository as `android/signing-key.age`, encrypted with
[age](https://age-encryption.org) to every SSH key that the maintainers listed in
`scripts/android-signing-key.mjs` publish on GitHub. Any one of those private keys can decrypt it.
`android/signing.json` holds the public certificate fingerprint, which the site serves at
`/.well-known/assetlinks.json` so the app can open site links and use passkeys.

Restore the Actions secrets from the backup, for example after they are deleted:

```sh
node scripts/android-signing-key.mjs upload ~/.ssh/id_ed25519
```

After a maintainer joins or rotates an SSH key, re-encrypt the backup and commit it:

```sh
node scripts/android-signing-key.mjs reseal ~/.ssh/id_ed25519
```
