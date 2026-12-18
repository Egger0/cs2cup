import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../vendor/liquid-glass/', import.meta.url))
const RECORDS = new Set(['UPSTREAM', 'SHA256SUMS'])

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map(entry =>
      entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
    ),
  )
  return nested.flat()
}

const upstream = (await readFile(join(ROOT, 'UPSTREAM'), 'utf8')).trim()
assert.match(upstream, /^[0-9a-f]{40}$/, 'vendor/liquid-glass/UPSTREAM names one upstream commit')

const expected = new Map(
  (await readFile(join(ROOT, 'SHA256SUMS'), 'utf8'))
    .trim()
    .split('\n')
    .map(line => {
      const [hash, path] = line.split(/ {2}/)
      return [path, hash]
    }),
)

const actual = new Map()
for (const file of await files(ROOT)) {
  const path = relative(ROOT, file).split(sep).join('/')
  if (RECORDS.has(path)) continue
  actual.set(
    path,
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex'),
  )
}

const changed = [...new Set([...expected.keys(), ...actual.keys()])]
  .filter(path => expected.get(path) !== actual.get(path))
  .sort()
assert.deepEqual(
  changed,
  [],
  `vendor/liquid-glass must stay a byte-for-byte copy of upstream ${upstream}; changed: ${changed.join(', ')}`,
)

console.log(`vendor/liquid-glass matches upstream ${upstream.slice(0, 12)} (${actual.size} files)`)
