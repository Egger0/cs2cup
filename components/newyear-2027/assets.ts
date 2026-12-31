import type {
  Newyear2027DrawSuccessResponse,
  Newyear2027PrizeView,
  Newyear2027StateResponse,
  Newyear2027Tier,
} from '@/lib/newyear-2027/types'

export const NEWYEAR_ASSETS = {
  caseImageUrl: '/newyear-2027/case-hero.png',
  caseBaseImageUrl: '/newyear-2027/case-base.png',
  caseLidImageUrl: '/newyear-2027/case-lid.png',
  caseLidSheetUrl: '/newyear-2027/case-lid-sheet.webp',
  caseLockImageUrl: '/newyear-2027/case-lock.png',
  goldSpecialImageUrl: '/newyear-2027/prizes/rare-special.png',
  sfx: {
    open: '/newyear-2027/sfx/open.mp3',
    tick: '/newyear-2027/sfx/tick.mp3',
    revealCommon: '/newyear-2027/sfx/reveal-common.mp3',
    revealRare: '/newyear-2027/sfx/reveal-rare.mp3',
    revealGold: '/newyear-2027/sfx/reveal-gold.mp3',
  },
} as const

export const CASE_RIG_ANCHORS = {
  lockCenterXPercent: 60.8,
  lockCenterYPercent: 50.1,
  lockShackleXPercent: 61.5,
  lockShackleYPercent: 43,
  lidHingeXPercent: 64.7,
  lidHingeYPercent: 13.5,
} as const

export const OPEN_SEQUENCE_TIMING = {
  totalOpeningMs: 1320,
  lidStartDelayMs: 250,
  lidOpenDurationMs: 620,
  reelEnterDelayMs: 920,
  spinStartDelayMs: 1120,
  settleHoldMs: 520,
} as const

export interface TierMeta {
  tier: Newyear2027Tier
  label: string
  code: string
  color: string
  glowRgb: string
  rank: number
}

export const TIER_META: Record<Newyear2027Tier, TierMeta> = {
  blue: {
    tier: 'blue',
    label: '军规级',
    code: 'MIL-SPEC',
    color: '#4b69ff',
    glowRgb: '75 105 255',
    rank: 1,
  },
  purple: {
    tier: 'purple',
    label: '受限',
    code: 'RESTRICTED',
    color: '#8847ff',
    glowRgb: '136 71 255',
    rank: 2,
  },
  pink: {
    tier: 'pink',
    label: '保密',
    code: 'CLASSIFIED',
    color: '#d32ce6',
    glowRgb: '211 44 230',
    rank: 3,
  },
  red: {
    tier: 'red',
    label: '隐秘',
    code: 'COVERT',
    color: '#eb4b4b',
    glowRgb: '235 75 75',
    rank: 4,
  },
  gold: {
    tier: 'gold',
    label: '罕见特殊物品',
    code: 'EXCEEDINGLY RARE',
    color: '#ffd700',
    glowRgb: '255 215 0',
    rank: 5,
  },
}

export interface CountdownParts {
  days: string
  hours: string
  minutes: string
  seconds: string
  totalMs: number
}

export function splitCountdown(remainingMs: number): CountdownParts {
  const safeMs = Math.max(0, remainingMs)
  const totalSeconds = Math.floor(safeMs / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
    totalMs: safeMs,
  }
}

export function createDrawRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ny27_${crypto.randomUUID().replace(/-/g, '')}`
  }
  const timePart = Date.now().toString(36)
  const randomPart = Math.random().toString(36).slice(2, 12)
  return `ny27_${timePart}_${randomPart}`
}

const shanghaiDateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

const shanghaiShortTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function formatShanghaiDateTime(timestampMs: number): string {
  return shanghaiDateTimeFormatter.format(new Date(timestampMs))
}

export function formatShanghaiShortTime(timestampMs: number): string {
  return shanghaiShortTimeFormatter.format(new Date(timestampMs))
}

export function isPrizeAvailable(prize: Newyear2027PrizeView): boolean {
  return prize.isFallback || prize.stockLeft === null || prize.stockLeft > 0
}

export function computeEffectiveOdds(prizes: Newyear2027PrizeView[]): Map<string, number> {
  const active = prizes.filter(prize => isPrizeAvailable(prize) && prize.weight > 0)
  const totalWeight = active.reduce((sum, prize) => sum + prize.weight, 0)
  const odds = new Map<string, number>()
  for (const prize of prizes) {
    if (!isPrizeAvailable(prize) || totalWeight <= 0 || prize.weight <= 0) {
      odds.set(prize.id, 0)
    } else {
      odds.set(prize.id, (prize.weight / totalWeight) * 100)
    }
  }
  return odds
}

export function formatPercent(value: number): string {
  if (value <= 0) return '0%'
  if (value < 0.1) return `${value.toFixed(2)}%`
  if (value < 10) return `${value.toFixed(1)}%`
  return `${value.toFixed(0)}%`
}

export function mergeDrawOutcome(
  prev: Newyear2027StateResponse | null,
  result: Newyear2027DrawSuccessResponse,
  includeRecord: boolean,
): Newyear2027StateResponse | null {
  if (!prev) return prev
  const nextViewer = {
    ...prev.viewer,
    remainingDraws: result.remainingDraws,
    usedDraws: Math.max(0, prev.viewer.maxDraws - result.remainingDraws),
  }
  if (!includeRecord) return { ...prev, viewer: nextViewer }
  const hasRecord = prev.myDraws.some(item => item.id === result.record.id)
  return {
    ...prev,
    prizes: prev.prizes.map(prize => (prize.id === result.prize.id ? result.prize : prize)),
    myDraws: hasRecord ? prev.myDraws : [result.record, ...prev.myDraws],
    viewer: nextViewer,
  }
}
