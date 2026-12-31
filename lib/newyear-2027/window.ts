import 'server-only'

import {
  NEWYEAR_2027_DEFAULT_ENDS_AT_ISO,
  NEWYEAR_2027_DEFAULT_MAX_DRAWS_PER_USER,
  NEWYEAR_2027_DEFAULT_STARTS_AT_ISO,
  NEWYEAR_2027_TIME_ZONE,
  type Newyear2027RuntimeEnvironment,
} from './config.ts'
import type { Newyear2027Status, Newyear2027WindowView } from './types.ts'

const ISO_WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(?:Z|([+-])(\d{2}):(\d{2}))$/
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/
const MAX_UINT32 = 0x1_0000_0000

export interface Newyear2027ResolvedConfig {
  readonly window: Newyear2027WindowView
  readonly maxDrawsPerUser: number
}

function parseInstantMillis(value: string | undefined, endOfSecondWhenWhole: boolean) {
  if (!value) return null
  const trimmed = value.trim()
  const match = ISO_WITH_OFFSET.exec(trimmed)
  if (!match) return null
  const parsed = Date.parse(trimmed)
  if (!Number.isSafeInteger(parsed)) return null
  const hasFraction = match[7] !== undefined
  return {
    iso: trimmed,
    millis: endOfSecondWhenWhole && !hasFraction ? parsed + 999 : parsed,
  }
}

function parsePositiveInteger(value: string | undefined) {
  if (!value) return null
  const trimmed = value.trim()
  if (!/^[1-9]\d{0,3}$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 1000 ? parsed : null
}

function readEnvValue(
  key: keyof Newyear2027RuntimeEnvironment,
  runtimeEnv?: Newyear2027RuntimeEnvironment,
) {
  const fromRuntime = runtimeEnv?.[key]
  if (typeof fromRuntime === 'string' && fromRuntime.trim()) return fromRuntime
  const fromProcess = process.env[key]
  return typeof fromProcess === 'string' && fromProcess.trim() ? fromProcess : undefined
}

export function resolveNewyear2027Config(
  runtimeEnv?: Newyear2027RuntimeEnvironment,
): Newyear2027ResolvedConfig {
  const defaultStart = parseInstantMillis(NEWYEAR_2027_DEFAULT_STARTS_AT_ISO, false)
  const defaultEnd = parseInstantMillis(NEWYEAR_2027_DEFAULT_ENDS_AT_ISO, true)
  if (!defaultStart || !defaultEnd) {
    throw new Error('Default Newyear 2027 window configuration is invalid')
  }

  const overrideStart = parseInstantMillis(
    readEnvValue('NEWYEAR_2027_STARTS_AT', runtimeEnv),
    false,
  )
  const overrideEnd = parseInstantMillis(readEnvValue('NEWYEAR_2027_ENDS_AT', runtimeEnv), true)

  const start = overrideStart ?? defaultStart
  const end = overrideEnd ?? defaultEnd
  const validRange = end.millis >= start.millis
  const effectiveStart = validRange ? start : defaultStart
  const effectiveEnd = validRange ? end : defaultEnd

  const maxDrawsPerUser =
    parsePositiveInteger(readEnvValue('NEWYEAR_2027_MAX_DRAWS_PER_USER', runtimeEnv)) ??
    NEWYEAR_2027_DEFAULT_MAX_DRAWS_PER_USER

  return {
    window: {
      startsAt: effectiveStart.millis,
      endsAt: effectiveEnd.millis,
      startsAtIso: effectiveStart.iso,
      endsAtIso: effectiveEnd.iso,
      timeZone: NEWYEAR_2027_TIME_ZONE,
    },
    maxDrawsPerUser,
  }
}

export function newyear2027StatusAt(
  window: Pick<Newyear2027WindowView, 'startsAt' | 'endsAt'>,
  now: number,
): Newyear2027Status {
  if (now < window.startsAt) return 'upcoming'
  if (now > window.endsAt) return 'ended'
  return 'active'
}

export function parseNewyear2027RequestId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return REQUEST_ID_PATTERN.test(trimmed) ? trimmed : null
}

export function maskNewyear2027Nickname(raw: string | null | undefined): string {
  const chars = Array.from((raw ?? '').trim())
  if (chars.length === 0) return '匿名社员'
  if (chars.length === 1) return `${chars[0]}***`
  if (chars.length === 2) return `${chars[0]}*`
  if (chars.length <= 4) {
    return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars[chars.length - 1]}`
  }
  return `${chars[0]}${chars[1]}***${chars[chars.length - 1]}`
}

export function secureRandomInt(exclusiveUpperBound: number): number {
  if (!Number.isSafeInteger(exclusiveUpperBound) || exclusiveUpperBound < 1) {
    throw new Error('exclusiveUpperBound must be a positive safe integer')
  }
  if (exclusiveUpperBound === 1) return 0
  const limit = MAX_UINT32 - (MAX_UINT32 % exclusiveUpperBound)
  const buffer = new Uint32Array(1)
  while (true) {
    crypto.getRandomValues(buffer)
    const sample = buffer[0] ?? 0
    if (sample < limit) return sample % exclusiveUpperBound
  }
}

export function pickWeightedItem<Item extends { weight: number }>(
  items: readonly Item[],
  randomInt: (exclusiveUpperBound: number) => number = secureRandomInt,
): Item | null {
  let totalWeight = 0
  for (const item of items) {
    if (Number.isSafeInteger(item.weight) && item.weight > 0) {
      totalWeight += item.weight
    }
  }
  if (totalWeight <= 0) return null
  let cursor = randomInt(totalWeight)
  for (const item of items) {
    if (!Number.isSafeInteger(item.weight) || item.weight <= 0) continue
    if (cursor < item.weight) return item
    cursor -= item.weight
  }
  return items[items.length - 1] ?? null
}
