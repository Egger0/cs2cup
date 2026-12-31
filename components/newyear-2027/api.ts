import type {
  Newyear2027DrawSuccessResponse,
  Newyear2027ErrorResponse,
  Newyear2027PrizeView,
  Newyear2027StateResponse,
} from '@/lib/newyear-2027/types'
import { NEWYEAR_ASSETS } from './assets'

export async function fetchNewyearState(): Promise<
  { ok: true; data: Newyear2027StateResponse } | { ok: false; error: string }
> {
  try {
    const response = await fetch('/api/newyear-2027/state', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    })
    if (!response.ok) return { ok: false, error: '无法获取活动状态，请稍后刷新重试。' }
    const data = (await response.json()) as Newyear2027StateResponse
    if (!data.ok) return { ok: false, error: '活动数据异常，请稍后刷新重试。' }
    return { ok: true, data }
  } catch {
    return { ok: false, error: '网络连接异常，请检查网络后重试。' }
  }
}

export async function postNewyearDraw(
  requestId: string,
): Promise<
  | { ok: true; data: Newyear2027DrawSuccessResponse }
  | { ok: false; networkError: false; payload: Newyear2027ErrorResponse }
  | { ok: false; networkError: true }
> {
  try {
    const response = await fetch('/api/newyear-2027/draw', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId }),
    })
    const payload = (await response.json()) as
      | Newyear2027DrawSuccessResponse
      | Newyear2027ErrorResponse
    if (!response.ok || !payload.ok) {
      return { ok: false, networkError: false, payload: payload as Newyear2027ErrorResponse }
    }
    return { ok: true, data: payload }
  } catch {
    return { ok: false, networkError: true }
  }
}

export function preloadNewyearImages(prizes: Newyear2027PrizeView[]): void {
  if (typeof window === 'undefined') return
  const urls = new Set([
    NEWYEAR_ASSETS.caseBaseImageUrl,
    NEWYEAR_ASSETS.caseLidImageUrl,
    NEWYEAR_ASSETS.caseLockImageUrl,
    NEWYEAR_ASSETS.goldSpecialImageUrl,
    ...prizes.map(prize => prize.imageUrl),
  ])
  for (const url of urls) {
    const img = new window.Image()
    img.src = url
  }
}
