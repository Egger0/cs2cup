import { formatSiteCompactDateTime } from './datetime.ts'
import type { QqGroupMessage } from './qq-bot.ts'
import { sendQqGroupPng, sendQqGroupQuery, type QqBotApiConfig } from './qq-bot-api.ts'
import type { ProMatchScreenshotBrowser } from './qq-card-screenshot.ts'

export const CLUB_KOOK_GUILD_ID = '3715592670073195'
const API = 'https://www.kookapp.cn/api/v3/'
const EMPTY = '当前没有人在语音频道。'
type Room = { name: string; members: string[] }
type Snapshot = { rooms: Room[]; total: number; readAt: number }
type KookChannel = { id: string; name: string; type: number; is_category: boolean }
type KookUser = { id: string; nickname?: string; username?: string; bot?: boolean }
export type KookVoiceBatchBinding = { rosters(ids: string[]): Promise<KookUser[][]> }
export const KOOK_VOICE_BATCH_SIZE = 32

let cached: { until: number; snapshot: Snapshot } | undefined

function label(value: string) {
  return value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').trim()
}

async function query<T>(
  token: string,
  path: string,
  params: Record<string, string>,
  signal: AbortSignal,
) {
  const url = new URL(path, API)
  url.search = new URLSearchParams(params).toString()
  const response = await fetch(url, {
    headers: { Authorization: `Bot ${token}` },
    redirect: 'manual',
    signal,
  })
  if (!response.ok) throw new Error(`KOOK API HTTP ${response.status}`)
  const result = (await response.json()) as { code?: number; data?: T }
  if (result.code !== 0 || result.data === undefined) {
    throw new Error(`KOOK API code ${Number.isInteger(result.code) ? result.code : 'unknown'}`)
  }
  return result.data
}

export async function readKookRosters(token: string, ids: string[]) {
  const signal = AbortSignal.timeout(6500)
  const rosters = []
  for (let i = 0; i < ids.length; i += 4) {
    const group = ids.slice(i, i + 4)
    rosters.push(
      ...(await Promise.all(
        group.map(id => query<KookUser[]>(token, 'channel/user-list', { channel_id: id }, signal)),
      )),
    )
  }
  return rosters
}

async function snapshotOf(token: string, now: number, batch?: KookVoiceBatchBinding) {
  if (cached && now < cached.until) return cached.snapshot
  const signal = AbortSignal.timeout(6500)

  const channels = new Map<string, string>()
  let pages = 1
  for (let page = 1; page <= pages; page++) {
    const result = await query<{ items: KookChannel[]; meta: { page_total: number } }>(
      token,
      'channel/list',
      { guild_id: CLUB_KOOK_GUILD_ID, type: '2', page: String(page), page_size: '50' },
      signal,
    )
    pages = result.meta?.page_total
    if (!Array.isArray(result.items) || !Number.isInteger(pages) || pages < 0 || pages > 10) {
      throw new Error('Invalid KOOK channel list')
    }
    for (const { id, name, type, is_category } of result.items) {
      if (type === 2 && !is_category && typeof id === 'string' && typeof name === 'string') {
        channels.set(id, label(name))
      }
    }
  }

  const people = new Set<string>()
  const rooms: Room[] = []
  const entries = [...channels]
  for (let i = 0; i < entries.length; i += KOOK_VOICE_BATCH_SIZE) {
    const group = entries.slice(i, i + KOOK_VOICE_BATCH_SIZE)
    const ids = group.map(([id]) => id)
    const rosters = batch ? await batch.rosters(ids) : await readKookRosters(token, ids)
    for (const [position, [, name]] of group.entries()) {
      const users = rosters[position]
      if (!Array.isArray(users)) throw new Error('Invalid KOOK voice roster')
      const members = []
      for (const user of users) {
        if (!user || typeof user.id !== 'string') throw new Error('Invalid KOOK voice member')
        if (user.bot || people.has(user.id)) continue
        people.add(user.id)
        members.push(label(user.nickname || user.username || '') || '未命名成员')
      }
      if (members.length) rooms.push({ name, members })
    }
  }
  const snapshot = { rooms, total: people.size, readAt: now }
  cached = { snapshot, until: now + Math.max(20, channels.size + pages + 1) * 1000 }
  return snapshot
}

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = (value: string) => value.replace(/[&<>"]/g, char => entities[char]!)

function voiceCard({ rooms, total, readAt }: Snapshot) {
  const groups = rooms.map(
    room =>
      `<section><h2><span>${escape(room.name)}</span><small>${room.members.length} 人</small></h2>
    <ul>${room.members.map(name => `<li>${escape(name)}</li>`).join('')}</ul></section>`,
  )
  return `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>KOOK 语音频道</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;background:#15171e;color:#f6f6fa}
body{font:16px/1.4 "Noto Sans CJK SC","Microsoft YaHei","WenQuanYi Zen Hei",system-ui,sans-serif;padding:15px}
main{background:#21242e;border:1px solid #373a46;border-radius:18px;overflow:hidden}
header{border-top:4px solid #8d80ff;padding:17px 20px 13px}
h1{font-size:23px;margin:0 0 6px}
p{margin:0;color:#c0c5d3}
header b{color:#bdb4ff}
section,.empty{margin:0 14px 10px;padding:10px 12px;border-radius:11px;background:#292d39}
h2{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;font-size:17px;margin:0}
h2 span,li{overflow-wrap:anywhere}
h2 small{flex:none;color:#decfff;font-size:13px;padding-top:2px}
ul{list-style:none;padding:0;margin:8px 0 0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 12px}
li{color:#eef0f7;font-size:15px}
li::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:#87d8bc;margin:0 7px 2px 0}
footer{padding:3px 20px 14px;color:#aeb6cb;font-size:12px}
</style>
<main>
<header><h1>KOOK 语音频道</h1><p><b>${total} 人在线</b> · ${rooms.length} 个活跃频道</p></header>
${groups.join('') || '<p class="empty">' + EMPTY + '</p>'}
<footer>查询于 ${formatSiteCompactDateTime(readAt)} · 北京时间</footer>
</main>
</html>`
}

export async function sendKookVoice(
  config: QqBotApiConfig,
  message: QqGroupMessage,
  token: string | undefined,
  browser: ProMatchScreenshotBrowser | undefined,
  now = Date.now(),
  batch?: KookVoiceBatchBinding,
) {
  if (!token?.trim()) return sendQqGroupQuery(config, message, 'KOOK 语音查询尚未配置。')
  let snapshot: Snapshot
  try {
    snapshot = await snapshotOf(token.trim(), now, batch)
  } catch (error) {
    console.warn('[qq-bot] KOOK voice unavailable', error instanceof Error ? error.message : '')
    return sendQqGroupQuery(config, message, '暂时查不到 KOOK 语音频道，请稍后再试。')
  }
  if (browser) {
    try {
      const response = await browser.quickAction('screenshot', {
        html: voiceCard(snapshot),
        viewport: { width: 430, height: 185, deviceScaleFactor: 1.5 },
        screenshotOptions: { fullPage: true },
        gotoOptions: { waitUntil: 'networkidle0', timeout: 8000 },
      })
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) {
        throw new Error(`Browser screenshot HTTP ${response.status}`)
      }
      const png = await response.arrayBuffer()
      if (!png.byteLength || png.byteLength > 3_500_000) throw new Error('Invalid KOOK card size')
      return await sendQqGroupPng(config, message, png, 'kook-voice.png')
    } catch (error) {
      console.warn('[qq-bot] KOOK card unavailable', error)
    }
  }
  const plain = (value: string) => value.replace(/[<@>]/g, '')
  const content = snapshot.rooms.length
    ? [
        `KOOK 语音频道 · ${snapshot.total} 人在线 · ${snapshot.rooms.length} 个活跃频道`,
        ...snapshot.rooms.map(
          room =>
            `${plain(room.name)}（${room.members.length} 人） ${room.members.map(plain).join('、')}`,
        ),
      ].join('\n')
    : EMPTY
  await sendQqGroupQuery(config, message, content.slice(0, 1400))
}
