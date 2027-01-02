'use server'

import { revalidatePath } from 'next/cache'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { currentTimeMillis } from '@/lib/current-time'
import { getAuthContext } from '@/lib/identity/kernel'
import {
  type CheckInMode,
  LUCKY_CHECK_IN_JACKPOT,
  MAKEUP_CARD_PRICE,
  MEMBERSHIP_REWARD_HINT,
  dailyCheckIn,
  purchaseMakeupCard,
} from '@/lib/stardust'

export async function checkInForStardustAction(mode: CheckInMode) {
  if (mode !== 'steady' && mode !== 'lucky') return { ok: false as const, error: '签到方式无效。' }
  const context = await getAuthContext()
  if (context.kind === 'anonymous') return { ok: false as const, error: '登录已失效，请重新登录。' }
  if (context.session.recoveryRestricted) {
    return { ok: false as const, error: '请先完成账号恢复，再签到。' }
  }
  const result = await dailyCheckIn(
    cloudflareBindings().db,
    context.account.id,
    currentTimeMillis(),
    mode,
  )
  if (!result.fresh && !result.reward) {
    return { ok: false as const, error: '今天已经签到过了，明天再来。' }
  }
  revalidatePath('/me')
  return {
    ok: true as const,
    message: result.reward
      ? mode === 'lucky' && result.reward === LUCKY_CHECK_IN_JACKPOT
        ? `随机签到成功，抽到 ${result.reward} 星尘，超级大奖！`
        : `${mode === 'lucky' ? '随机签到成功，抽到' : '签到成功，获得'} ${result.reward} 星尘。`
      : `签到成功。${MEMBERSHIP_REWARD_HINT}`,
  }
}

export async function buyMakeupCardAction() {
  const context = await getAuthContext()
  if (context.kind === 'anonymous') return { ok: false as const, error: '登录已失效，请重新登录。' }
  if (context.session.recoveryRestricted) {
    return { ok: false as const, error: '请先完成账号恢复，再购买补签卡。' }
  }
  const result = await purchaseMakeupCard(
    cloudflareBindings().db,
    context.account.id,
    currentTimeMillis(),
  )
  if (!result.ok) {
    return {
      ok: false as const,
      error: `星尘不足，购买补签卡需要 ${MAKEUP_CARD_PRICE} 星尘，当前余额 ${result.balance} 星尘。`,
    }
  }
  revalidatePath('/me')
  return {
    ok: true as const,
    message: `购买成功，当前持有 ${result.cards} 张补签卡，剩余 ${result.balance} 星尘。`,
  }
}
