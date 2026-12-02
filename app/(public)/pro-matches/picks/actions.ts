'use server'

import { revalidatePath } from 'next/cache'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { getAuthContext } from '@/lib/identity/kernel'
import { placeProStardustPick, PRO_PICK_MESSAGES } from '@/lib/pro-stardust'

export async function placeProPickAction(matchId: number, _previous: string, form: FormData) {
  const auth = await getAuthContext()
  if (auth.kind !== 'authenticated' || auth.session.recoveryRestricted)
    return '请先登录并完成账号验证。'
  const winnerSide = form.get('winnerSide')
  const stake = form.get('stake')
  if (
    (winnerSide !== 'A' && winnerSide !== 'B') ||
    typeof stake !== 'string' ||
    !/^\d{2,3}$/.test(stake)
  )
    return PRO_PICK_MESSAGES.invalid
  const result = await placeProStardustPick(cloudflareBindings().db, {
    accountId: auth.account.id,
    matchId,
    winnerSide,
    stake: Number(stake),
  })
  if (result === 'ok') revalidatePath('/pro-matches/picks')
  if (result === 'duplicate_or_unbound') return '你已经参与过这场比赛的竞猜。'
  return PRO_PICK_MESSAGES[result]
}
