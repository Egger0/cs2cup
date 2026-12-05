import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPOSITORY = 'Egger0/cs2cup'
const MAINTAINERS = ['m1ngsama', 'Egger0']
const BACKUP = fileURLToPath(new URL('../android/signing-key.age', import.meta.url))
const USAGE = `Usage:
  node scripts/android-signing-key.mjs upload <ssh-private-key>
  node scripts/android-signing-key.mjs reseal <ssh-private-key>
  node scripts/android-signing-key.mjs import <keystore> <alias> <password-file>`

function run(file, args, input) {
  return execFileSync(file, args, { input, stdio: ['pipe', 'pipe', 'inherit'] })
}

async function maintainerKeys() {
  const keys = []
  for (const login of MAINTAINERS) {
    const response = await fetch(`https://github.com/${login}.keys`)
    if (!response.ok)
      throw new Error(`Could not read SSH keys for ${login}: HTTP ${response.status}`)
    const text = await response.text()
    keys.push(...text.split('\n').filter(line => /^ssh-(ed25519|rsa) /.test(line)))
  }
  if (!keys.length) throw new Error('No maintainer has an Ed25519 or RSA SSH key on GitHub')
  return keys
}

function open(identity) {
  if (!identity) throw new Error(USAGE)
  const bundle = JSON.parse(run('age', ['--decrypt', '--identity', identity, BACKUP]).toString())
  return { ...bundle, keystore: Buffer.from(bundle.keystore, 'base64') }
}

async function seal(bundle) {
  const directory = mkdtempSync(join(tmpdir(), 'android-signing-'))
  try {
    const recipients = join(directory, 'recipients')
    writeFileSync(recipients, `${(await maintainerKeys()).join('\n')}\n`, { mode: 0o600 })
    const plain = JSON.stringify({ ...bundle, keystore: bundle.keystore.toString('base64') })
    writeFileSync(
      BACKUP,
      run('age', ['--encrypt', '--armor', '--recipients-file', recipients], plain),
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function upload({ keystore, alias, password }) {
  const secrets = {
    ANDROID_KEYSTORE_BASE64: keystore.toString('base64'),
    ANDROID_KEYSTORE_PASSWORD: password,
    ANDROID_KEY_PASSWORD: password,
    ANDROID_KEY_ALIAS: alias,
  }
  for (const [name, value] of Object.entries(secrets)) {
    run('gh', ['secret', 'set', name, '--repo', REPOSITORY], value)
  }
}

const [command, ...args] = process.argv.slice(2)
if (command === 'upload') {
  upload(open(args[0]))
  console.log(`Uploaded the signing key to the ${REPOSITORY} Actions secrets`)
} else if (command === 'reseal') {
  await seal(open(args[0]))
  console.log('Re-encrypted android/signing-key.age to the current maintainer keys')
} else if (command === 'import' && args.length === 3) {
  const [keystore, alias, passwordFile] = args
  await seal({
    keystore: readFileSync(keystore),
    alias,
    password: readFileSync(passwordFile, 'utf8').trim(),
  })
  console.log('Encrypted the signing key into android/signing-key.age')
} else {
  console.error(USAGE)
  process.exit(1)
}
