import 'server-only'

import { NEWYEAR_2027_FALLBACK_ID, type Newyear2027Tier } from './types.ts'

export interface Newyear2027PrizeConfig {
  readonly id: string
  readonly name: string
  readonly tier: Newyear2027Tier
  readonly imageUrl: string
  readonly stockTotal: number | null
  readonly weight: number
  readonly stardust: number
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
    id: 'ny2027-cushion',
    name: '卓威抱枕',
    tier: 'gold',
    imageUrl: '/newyear-2027/prizes/cushion.svg',
    stockTotal: 1,
    weight: 400,
    stardust: 0,
    sortOrder: 1,
  },
  {
    id: 'ny2027-mat-large',
    name: '三角洲大鼠标垫',
    tier: 'gold',
    imageUrl: '/newyear-2027/prizes/mat-large.svg',
    stockTotal: 1,
    weight: 400,
    stardust: 0,
    sortOrder: 2,
  },
  {
    id: 'ny2027-pass',
    name: '三角洲烽火地带通行证',
    tier: 'red',
    imageUrl: '/newyear-2027/prizes/pass.svg',
    stockTotal: 5,
    weight: 250,
    stardust: 0,
    sortOrder: 3,
  },
  {
    id: 'ny2027-mat-small',
    name: '三角洲小鼠标垫',
    tier: 'red',
    imageUrl: '/newyear-2027/prizes/mat-small.svg',
    stockTotal: 2,
    weight: 100,
    stardust: 0,
    sortOrder: 4,
  },
  {
    id: 'ny2027-badge',
    name: '卓威吧唧',
    tier: 'purple',
    imageUrl: '/newyear-2027/prizes/badge.svg',
    stockTotal: 50,
    weight: 1800,
    stardust: 0,
    sortOrder: 5,
  },
  {
    id: 'ny2027-stars-2027',
    name: '2027 星尘',
    tier: 'blue',
    imageUrl: '/newyear-2027/prizes/stars-2027.svg',
    stockTotal: null,
    weight: 200,
    stardust: 2027,
    sortOrder: 6,
  },
  {
    id: 'ny2027-stars-288',
    name: '288 星尘',
    tier: 'blue',
    imageUrl: '/newyear-2027/prizes/stars-288.svg',
    stockTotal: null,
    weight: 1000,
    stardust: 288,
    sortOrder: 7,
  },
  {
    id: NEWYEAR_2027_FALLBACK_ID,
    name: '66 星尘',
    tier: 'blue',
    imageUrl: '/newyear-2027/prizes/stars-66.svg',
    stockTotal: null,
    weight: 5850,
    stardust: 66,
    sortOrder: 8,
  },
] as const
