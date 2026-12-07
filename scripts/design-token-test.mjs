import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const TOKENS = 'app/layout-tokens.css'
const { stdout } = await promisify(execFile)('git', [
  'ls-files',
  '--cached',
  '--others',
  '--exclude-standard',
  '-z',
  '*.css',
  ':!public/**',
  ':!vendor/**',
])

const rules = [
  {
    pattern: /(?<![\w-])font-size:\s*([0-9.]+)(rem|px);/g,
    allowed: ([, value, unit]) => (unit === 'px' ? value / 16 : Number(value)) > 2.25,
    message: 'use a --text-* token',
  },
  { pattern: /(?<![\w-])font-weight:\s*\d{3};/g, message: 'use a --weight-* token' },
  { pattern: /(?<![\w-])border-radius:\s*\d+px;/g, message: 'use a --radius-* token' },
  { pattern: /(?<![\w-])letter-spacing:\s*-?0?\.\d+em;/g, message: 'use a --tracking-* token' },
]

const violations = []
for (const file of stdout.split('\0').filter(path => path && path !== TOKENS)) {
  const source = (await readFile(file, 'utf8')).replace(/@font-face\s*\{[^}]*\}/g, '')
  for (const { pattern, allowed, message } of rules) {
    for (const match of source.matchAll(pattern)) {
      if (allowed?.(match)) continue
      const line = source.slice(0, match.index).split('\n').length
      violations.push(`${file}:${line}: ${match[0]} (${message})`)
    }
  }
}

if (violations.length) {
  for (const violation of violations) console.error(violation)
  throw new Error(`Define type, weight, radius, and tracking in ${TOKENS}`)
}
console.log('Stylesheets use the design tokens')
