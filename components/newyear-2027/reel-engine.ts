import type { Newyear2027PrizeView, Newyear2027Tier } from '@/lib/newyear-2027/types'
import { NEWYEAR_ASSETS, OPEN_SEQUENCE_TIMING, TIER_META } from './assets'

export interface ReelCardItem {
  key: string
  prizeId: string
  name: string
  subtitle: string
  tier: Newyear2027Tier
  imageUrl: string
  isSpecialGold: boolean
  isWinner: boolean
}

export interface ReelPlan {
  cards: ReelCardItem[]
  winIndex: number
  landingRatio: number
  spinDurationMs: number
  openingDurationMs: number
}

const TOTAL_CARDS = 46
const WIN_INDEX = 34
const START_POINTER_CARD = 3.5
const SPIN_DURATION_MIN_MS = 5800
const SPIN_DURATION_MAX_MS = 6100

const ACCEL_END = 0.025
const DECEL_SPAN = 1 - ACCEL_END
const DECEL_POWER = 1.65
const ACCEL_AREA = (ACCEL_END * 2) / Math.PI
const DECEL_AREA = DECEL_SPAN / (DECEL_POWER + 1)
const TOTAL_AREA = ACCEL_AREA + DECEL_AREA

export function reelDisplacementProgress(elapsedMs: number, totalMs: number): number {
  if (totalMs <= 0 || elapsedMs >= totalMs) return 1
  if (elapsedMs <= 0) return 0
  const u = elapsedMs / totalMs

  if (u < ACCEL_END) {
    const area = (ACCEL_END * 2 * (1 - Math.cos((u / ACCEL_END) * (Math.PI / 2)))) / Math.PI
    return area / TOTAL_AREA
  }

  const remainingFraction = Math.max(0, 1 - (u - ACCEL_END) / DECEL_SPAN)
  const decelArea = DECEL_AREA * (1 - Math.pow(remainingFraction, DECEL_POWER + 1))
  return Math.min(1, (ACCEL_AREA + decelArea) / TOTAL_AREA)
}

export function reelNormalizedSpeed(elapsedMs: number, totalMs: number): number {
  if (totalMs <= 0 || elapsedMs <= 0 || elapsedMs >= totalMs) return 0
  const u = elapsedMs / totalMs
  if (u < ACCEL_END) return Math.sin((u / ACCEL_END) * (Math.PI / 2))
  const remainingFraction = Math.max(0, 1 - (u - ACCEL_END) / DECEL_SPAN)
  return Math.pow(remainingFraction, DECEL_POWER)
}

function randomUnit(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1)
    crypto.getRandomValues(arr)
    return arr[0]! / 4294967296
  }
  return Math.random()
}

function pickLandingRatio(): number {
  const roll = randomUnit()
  if (roll < 0.38) return 0.12 + randomUnit() * 0.22
  if (roll < 0.76) return 0.66 + randomUnit() * 0.22
  return 0.34 + randomUnit() * 0.32
}

function toReelCard(prize: Newyear2027PrizeView, index: number, isWinner: boolean): ReelCardItem {
  const isGold = prize.tier === 'gold'
  return {
    key: `reel-${index}-${prize.id}`,
    prizeId: prize.id,
    name: isGold ? '★ 罕见特殊物品 ★' : prize.name,
    subtitle: TIER_META[prize.tier].label,
    tier: prize.tier,
    imageUrl: isGold ? NEWYEAR_ASSETS.goldSpecialImageUrl : prize.imageUrl,
    isSpecialGold: isGold,
    isWinner,
  }
}

function buildDisplayWeights(
  prizes: Newyear2027PrizeView[],
): Array<{ prize: Newyear2027PrizeView; weight: number }> {
  const tierFloor: Record<Newyear2027Tier, number> = {
    blue: 48,
    purple: 26,
    pink: 14,
    red: 8,
    gold: 2.5,
  }
  return prizes.map(prize => ({
    prize,
    weight: Math.max(tierFloor[prize.tier], prize.weight > 0 ? Math.sqrt(prize.weight) * 4 : 2),
  }))
}

function pickWeightedPrize(
  weighted: Array<{ prize: Newyear2027PrizeView; weight: number }>,
  fallback: Newyear2027PrizeView,
): Newyear2027PrizeView {
  const total = weighted.reduce((sum, entry) => sum + entry.weight, 0)
  if (total <= 0) return fallback
  let cursor = randomUnit() * total
  for (const entry of weighted) {
    cursor -= entry.weight
    if (cursor <= 0) return entry.prize
  }
  return weighted[weighted.length - 1]?.prize ?? fallback
}

export function buildReelPlan(
  prizes: Newyear2027PrizeView[],
  wonPrize: Newyear2027PrizeView,
): ReelPlan {
  const pool = prizes.length > 0 ? prizes : [wonPrize]
  const weighted = buildDisplayWeights(pool)
  const goldPrize = pool.find(item => item.tier === 'gold') ?? null
  const cards: ReelCardItem[] = []

  for (let index = 0; index < TOTAL_CARDS; index += 1) {
    if (index === WIN_INDEX) {
      cards.push(toReelCard(wonPrize, index, true))
      continue
    }
    const picked = pickWeightedPrize(weighted, wonPrize)
    cards.push(toReelCard(picked, index, false))
  }

  if (goldPrize && wonPrize.tier !== 'gold' && randomUnit() < 0.42) {
    const teaseOffsets = [-1, 1, -2]
    const offset = teaseOffsets[Math.floor(randomUnit() * teaseOffsets.length)] ?? 1
    const teaseIndex = WIN_INDEX + offset
    if (teaseIndex >= 0 && teaseIndex < TOTAL_CARDS && teaseIndex !== WIN_INDEX) {
      cards[teaseIndex] = toReelCard(goldPrize, teaseIndex, false)
    }
  }

  const spinDurationMs = Math.round(
    SPIN_DURATION_MIN_MS + randomUnit() * (SPIN_DURATION_MAX_MS - SPIN_DURATION_MIN_MS),
  )

  return {
    cards,
    winIndex: WIN_INDEX,
    landingRatio: pickLandingRatio(),
    spinDurationMs,
    openingDurationMs: OPEN_SEQUENCE_TIMING.spinStartDelayMs,
  }
}

export function computeReelOffsets(
  viewportWidth: number,
  cardWidth: number,
  cardGap: number,
  winIndex: number,
  landingRatio: number,
): { startOffsetPx: number; targetOffsetPx: number; stepPx: number } {
  const stepPx = cardWidth + cardGap
  const centerX = viewportWidth / 2
  const startOffsetPx = Math.max(0, stepPx * START_POINTER_CARD - centerX)
  const winnerCardLeft = winIndex * stepPx
  const targetPointerPosition = winnerCardLeft + cardWidth * landingRatio
  const targetOffsetPx = Math.max(startOffsetPx + stepPx * 24, targetPointerPosition - centerX)
  return { startOffsetPx, targetOffsetPx, stepPx }
}
