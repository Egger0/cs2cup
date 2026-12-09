import { formatSiteCompactDateTime } from './datetime.ts'
import type { QqGroupMessage } from './qq-bot.ts'
import { sendQqGroupPng, sendQqGroupQuery, type QqBotApiConfig } from './qq-bot-api.ts'
import type { ProMatchScreenshotBrowser } from './qq-card-screenshot.ts'

export const CLUB_KOOK_GUILD_ID = '3715592670073195'
const API = 'https://www.kookapp.cn/api/v3/'
const EMPTY = '当前没有人在语音频道。'
type Member = { name: string; avatar: string | null }
type Room = { name: string; members: Member[] }
type Snapshot = { rooms: Room[]; total: number; readAt: number }
type KookChannel = { id: string; name: string; type: number; is_category: boolean }
type KookUser = {
  id: string
  nickname?: string
  username?: string
  avatar?: string
  bot?: boolean
}
export type KookVoiceBatchBinding = { rosters(ids: string[]): Promise<KookUser[][]> }
export const KOOK_VOICE_BATCH_SIZE = 32

let cached: { until: number; snapshot: Snapshot } | undefined

function label(value: string) {
  return value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').trim()
}

function avatarOf(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null
  const url = URL.parse(value)
  if (
    !url ||
    url.protocol !== 'https:' ||
    !/(^|\.)(kookapp|kaiheila)\.cn$/.test(url.hostname) ||
    url.username ||
    url.password ||
    url.port
  )
    return null
  return url.href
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
        members.push({
          name: label(user.nickname || user.username || '') || '未命名成员',
          avatar: avatarOf(user.avatar),
        })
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

function hue(value: string) {
  let hash = 0
  for (const char of value) hash = (hash * 31 + char.codePointAt(0)!) % 360
  return hash
}

function memberMarkup({ name, avatar }: Member) {
  const initial = escape(Array.from(name)[0] ?? '?')
  const photo = avatar ? `<img src="${escape(avatar)}" alt="" onerror="this.remove()">` : ''
  return `<li><span class="avatar" style="--hue:${hue(name)}">${initial}${photo}</span><span class="name">${escape(name)}</span></li>`
}

function voiceCard({ rooms, total, readAt }: Snapshot) {
  const groups = rooms.map(
    room =>
      `<section><h2><span>${escape(room.name)}</span><small>${room.members.length} 人</small></h2>
    <ul>${room.members.map(memberMarkup).join('')}</ul></section>`,
  )
  return `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>KOOK 语音频道</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;background:#111318;color:#f4f5f8}
body{font:15px/1.4 "Noto Sans CJK SC","Microsoft YaHei","WenQuanYi Zen Hei",system-ui,sans-serif;padding:14px}
main{background:#1c1f27;border:1px solid #2e323d;border-radius:20px;overflow:hidden;padding-bottom:4px}
header{padding:18px 20px 16px;background:linear-gradient(135deg,#2a2650,#1c1f27 70%)}
h1{font-size:22px;line-height:1.2;margin:0 0 4px;letter-spacing:.01em}
header p{margin:0;color:#a9aec0;font-size:13px}
header b{color:#c7bfff}
section,.empty{margin:0 12px 10px;padding:12px;border-radius:14px;background:#252935;border:1px solid #2f3442}
section:first-of-type,.empty{margin-top:12px}
h2{display:flex;justify-content:space-between;gap:10px;align-items:center;font-size:16px;margin:0 2px 10px}
h2 span{overflow-wrap:anywhere}
h2 small{flex:none;color:#c7bfff;background:#353157;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:600}
ul{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
li{display:flex;align-items:center;gap:9px;min-width:0;padding:6px 8px;border-radius:10px;background:#1e212b}
.avatar{flex:none;position:relative;width:30px;height:30px;border-radius:50%;overflow:hidden;display:grid;place-items:center;font-size:13px;font-weight:700;color:#fff;background:hsl(var(--hue) 45% 42%);box-shadow:0 0 0 2px #1e212b,0 0 0 3.5px #5fd3a8}
.avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e9ebf2;font-size:14px}
.empty{color:#a9aec0;text-align:center;padding:20px 12px}
footer{padding:2px 20px 12px;color:#8c92a6;font-size:12px}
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
            `${plain(room.name)}（${room.members.length} 人） ${room.members.map(member => plain(member.name)).join('、')}`,
        ),
      ].join('\n')
    : EMPTY
  await sendQqGroupQuery(config, message, content.slice(0, 1400))
}
