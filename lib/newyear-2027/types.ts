export type Newyear2027Tier = 'blue' | 'purple' | 'pink' | 'red' | 'gold'

export type Newyear2027Status = 'upcoming' | 'active' | 'ended'

export type Newyear2027ErrorCode =
  | 'UNAUTHORIZED'
  | 'ACTIVITY_NOT_STARTED'
  | 'ACTIVITY_ENDED'
  | 'DRAW_LIMIT_REACHED'
  | 'INVALID_REQUEST'
  | 'REQUEST_ID_CONFLICT'
  | 'CSRF_REJECTED'
  | 'SERVICE_UNAVAILABLE'

export const NEWYEAR_2027_FALLBACK_ID = 'ny2027-stars-66'
export const NEWYEAR_2027_LOGIN_URL = '/login?redirectKey=newyear_2027'

export interface Newyear2027PrizeView {
  id: string
  name: string
  tier: Newyear2027Tier
  imageUrl: string
  stockTotal: number | null
  stockLeft: number | null
  weight: number
  isFallback: boolean
  sortOrder: number
}

export interface Newyear2027DrawRecord {
  id: string
  prizeId: string
  prizeName: string
  tier: Newyear2027Tier
  imageUrl: string
  requestId: string
  createdAt: number
  redeemed: boolean
}

export interface Newyear2027WinnerFeedItem {
  id: string
  maskedNickname: string
  prizeId: string
  prizeName: string
  tier: Newyear2027Tier
  imageUrl: string
  createdAt: number
}

export interface Newyear2027WindowView {
  startsAt: number
  endsAt: number
  startsAtIso: string
  endsAtIso: string
  timeZone: 'Asia/Shanghai'
}

export interface Newyear2027StateResponse {
  ok: true
  status: Newyear2027Status
  serverTime: number
  window: Newyear2027WindowView
  rules: {
    maxDrawsPerUser: number
    loginUrl: string
  }
  viewer: {
    signedIn: boolean
    displayName: string | null
    usedDraws: number
    remainingDraws: number
    maxDraws: number
  }
  prizes: Newyear2027PrizeView[]
  myDraws: Newyear2027DrawRecord[]
  recentWinners: Newyear2027WinnerFeedItem[]
  winnerList: Newyear2027WinnerFeedItem[]
}

export interface Newyear2027DrawRequest {
  requestId: string
}

export interface Newyear2027DrawSuccessResponse {
  ok: true
  idempotent: boolean
  prize: Newyear2027PrizeView
  tier: Newyear2027Tier
  remainingDraws: number
  record: Newyear2027DrawRecord
}

export interface Newyear2027ErrorResponse {
  ok: false
  code: Newyear2027ErrorCode
  error: string
  status?: Newyear2027Status
  loginUrl?: string
  remainingDraws?: number
}
