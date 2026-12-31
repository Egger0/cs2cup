import 'server-only'

import type { Newyear2027Tier } from './types.ts'

export interface Newyear2027PrizeConfig {
  readonly id: string
  readonly name: string
  readonly tier: Newyear2027Tier
  readonly imageUrl: string
  readonly stockTotal: number | null
  readonly weight: number
  readonly isFallback: boolean
  readonly sortOrder: number
}

export interface Newyear2027RuntimeEnvironment {
  readonly NEWYEAR_2027_STARTS_AT?: string
  readonly NEWYEAR_2027_ENDS_AT?: string
  readonly NEWYEAR_2027_MAX_DRAWS_PER_USER?: string
}

export const NEWYEAR_2027_TIME_ZONE = 'Asia/Shanghai' as const
export const NEWYEAR_2027_DEFAULT_STARTS_AT_ISO = '2027-01-01T00:00:00+08:00'
export const NEWYEAR_2027_DEFAULT_ENDS_AT_ISO = '2027-01-01T23:59:59+08:00'
export const NEWYEAR_2027_DEFAULT_MAX_DRAWS_PER_USER = 3

export const NEWYEAR_2027_PRIZES: readonly Newyear2027PrizeConfig[] = [
  {
    id: 'ny2027-gold-01',
    name: '2027 跨年非凡大奖（占位）',
    tier: 'gold',
    imageUrl: '/newyear-2027/prizes/gold.png',
    stockTotal: 1,
    weight: 2,
    isFallback: false,
    sortOrder: 1,
  },
  {
    id: 'ny2027-red-01',
    name: '2027 跨年隐秘好礼（占位）',
    tier: 'red',
    imageUrl: '/newyear-2027/prizes/red.png',
    stockTotal: 3,
    weight: 8,
    isFallback: false,
    sortOrder: 2,
  },
  {
    id: 'ny2027-pink-01',
    name: '2027 跨年保密周边（占位）',
    tier: 'pink',
    imageUrl: '/newyear-2027/prizes/pink.png',
    stockTotal: 8,
    weight: 25,
    isFallback: false,
    sortOrder: 3,
  },
  {
    id: 'ny2027-purple-01',
    name: '2027 跨年受限纪念（占位）',
    tier: 'purple',
    imageUrl: '/newyear-2027/prizes/purple.png',
    stockTotal: 20,
    weight: 115,
    isFallback: false,
    sortOrder: 4,
  },
  {
    id: 'ny2027-blue-fallback',
    name: '2027 跨年纪念称号 · 军规保底',
    tier: 'blue',
    imageUrl: '/newyear-2027/prizes/blue.png',
    stockTotal: null,
    weight: 850,
    isFallback: true,
    sortOrder: 5,
  },
] as const
