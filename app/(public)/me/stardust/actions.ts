'use server'

import { spinStardust } from '@/lib/stardust-spin'
import { revalidatePath } from 'next/cache'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { currentTimeMillis } from '@/lib/current-time'
import { getAuthContext } from '@/lib/identity/kernel'
import { type CheckInMode, MEMBERSHIP_REWARD_HINT, dailyCheckIn } from '@/lib/stardust'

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
  revalidatePath('/me/stardust')
  return {
    ok: true as const,
    message: result.reward
      ? `${mode === 'lucky' ? '随机签到成功，抽到' : '签到成功，获得'} ${result.reward} 星尘。`
      : `签到成功。${MEMBERSHIP_REWARD_HINT}`,
  }
}

export async function spinAction(id: string) {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id))
    return { ok: false as const, error: '请求无效。' }
  const context = await getAuthContext()
  if (context.kind === 'anonymous' || context.session.recoveryRestricted)
    return { ok: false as const, error: '请先登录并完成账号恢复。' }
  const result = await spinStardust(
    cloudflareBindings().db,
    context.account.id,
    'web',
    id,
    currentTimeMillis(),
  )
  revalidatePath('/me/stardust')
  return result
}
