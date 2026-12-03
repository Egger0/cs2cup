'use server'

import { updateTag } from 'next/cache'
import { requireAdmin } from '@/lib/auth'
import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { qqBotConfig } from '@/lib/qq-bot'
import { QqBotApiError } from '@/lib/qq-bot-api'
import { syncQqGroupCommandPanel } from '@/lib/qq-command-panel'
import { adminSaveSiteSetting } from '@/lib/queries/content'

export async function updateSiteSetting(form: FormData) {
  await requireAdmin()
  await adminSaveSiteSetting({
    club_name: String(form.get('clubName') ?? '').trim(),
    club_name_en: String(form.get('clubNameEn') ?? '').trim() || null,
    school: String(form.get('school') ?? '').trim(),
    contact_qq: String(form.get('contactQq') ?? '').trim() || null,
    contact_wechat: String(form.get('contactWechat') ?? '').trim() || null,
    footer_copy: String(form.get('footerCopy') ?? '').trim() || null,
  })
  updateTag('site_setting')
}

export async function syncQqCommandPanel() {
  await requireAdmin()
  const env = cloudflareEnvironment()
  if (env.QQ_DELIVERY) {
    try {
      return await env.QQ_DELIVERY.syncCommandPanel()
    } catch (error) {
      console.error('[qq-bot] command panel service unavailable', error)
      return { ok: false, error: 'QQ 指令面板同步失败。' }
    }
  }
  const config = qqBotConfig(env)
  if (!config?.allowedGroupOpenId) return { ok: false, error: 'QQ 机器人或目标群尚未配置。' }
  try {
    await syncQqGroupCommandPanel(config)
    return { ok: true }
  } catch (error) {
    console.error('[qq-bot] command panel sync failed', error)
    const detail =
      error instanceof QqBotApiError
        ? `（HTTP ${error.status}${error.code === null ? '' : `，QQ 错误码 ${error.code}`}）`
        : ''
    return { ok: false, error: `QQ 指令面板同步失败${detail}。` }
  }
}
