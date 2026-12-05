import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const signing = JSON.parse(
  await readFile(new URL('../android/signing.json', import.meta.url), 'utf8'),
)
const gradle = await readFile(new URL('../android/app/build.gradle.kts', import.meta.url), 'utf8')
const backup = await readFile(new URL('../android/signing-key.age', import.meta.url), 'utf8')
const workflow = await readFile(
  new URL('../.github/workflows/android.yml', import.meta.url),
  'utf8',
)

assert.match(gradle, new RegExp(`applicationId = "${signing.packageName.replaceAll('.', '\\.')}"`))
assert.ok(signing.certificateSha256.length > 0, 'android/signing.json must list a certificate')
for (const fingerprint of signing.certificateSha256) {
  assert.match(fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
}
assert.match(backup, /^-----BEGIN AGE ENCRYPTED FILE-----\n/)
assert.match(
  workflow,
  /signing\.json/,
  'the release job must check the APK against android/signing.json',
)

const { GET } = await import('../app/.well-known/assetlinks.json/route.ts')
const statements = await GET().json()
assert.deepEqual(statements[0].target, {
  namespace: 'android_app',
  package_name: signing.packageName,
  sha256_cert_fingerprints: signing.certificateSha256,
})

console.log('Android signing manifest, backup, and asset links agree')
