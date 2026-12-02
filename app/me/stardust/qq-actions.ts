'use server'

import { revalidatePath } from 'next/cache'
import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { getAuthContext } from '@/lib/identity/kernel'
import {
  confirmQqStardustBinding,
  qqStardustBound,
  startQqStardustBinding,
} from '@/lib/qq-stardust-binding'

async function bindingContext() {
  const auth = await getAuthContext()
  const env = cloudflareEnvironment()
  const group = env.QQ_BOT_ALLOWED_GROUP_OPEN_ID?.trim()
  return auth.kind === 'authenticated' && !auth.session.recoveryRestricted && env.CS2CUP_DB && group
    ? { accountId: auth.account.id, db: env.CS2CUP_DB, group }
    : null
}

export type BindingState = { code?: string; message?: string; bound?: boolean }

export async function qqStardustBindingAction(
  previous: BindingState,
  form: FormData,
): Promise<BindingState> {
  const context = await bindingContext()
  if (!context) return { message: '请重新登录，或等 QQ 机器人配置完成后再试。' }
  const { db, accountId, group } = context
  if (await qqStardustBound(db, accountId, group)) return { bound: true }
  if (form.get('intent') === 'start') {
    return { code: await startQqStardustBinding(db, accountId) }
  }
  const receipt = form.get('receipt')
  if (
    typeof receipt === 'string' &&
    (await confirmQqStardustBinding(db, accountId, group, receipt.trim()))
  ) {
    revalidatePath('/me')
    return { bound: true }
  }
  return {
    code: previous.code,
    message: '回执无效、已过期，或已有其他 QQ 绑定。请核对回执或重新生成。',
  }
}
