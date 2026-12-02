import type { QqBotConfig } from './qq-bot.ts'
import { qqBotApiRequest } from './qq-bot-api.ts'

const COMMAND_PANEL_REMARK = 'nbt-qq-group-commands'

const COMMAND_PANEL = {
  items: [
    { type: 'command', name: '/签到', desc: '完成今天的社团打卡' },
    { type: 'command', name: '/签到排行', desc: '查看连续签到排名' },
    { type: 'command', name: '/最近赛事', desc: '查看当前赛事安排' },
    { type: 'command', name: '/今日赛事', desc: '查看今日职业赛程图' },
    { type: 'command', name: '/我的赛程', desc: '查看绑定账号的下一场比赛' },
    { type: 'command', name: '/我的报名', desc: '查看绑定账号的报名状态' },
    { type: 'command', name: '/星尘', desc: '查看今日签到和星尘余额' },
    { type: 'command', name: '/星尘竞猜', desc: '参与职业赛胜负竞猜' },
    { type: 'command', name: '/星尘榜', desc: '查看职业赛结算榜' },
    { type: 'command', name: '/赛程', desc: '查看当前赛事近期赛程' },
    { type: 'command', name: '/改枪码 武器', desc: '查看三角洲热门改枪码' },
    { type: 'command', name: '/绑定 用户名', desc: '首次关联网站账号' },
    { type: 'command', name: '/解绑', desc: '解除当前 QQ 绑定' },
  ],
  remark: COMMAND_PANEL_REMARK,
}

interface QqPanel {
  panel_id?: string
  target_type?: string
  panel?: {
    remark?: string
    items?: { type?: string; name?: string }[]
  }
  group_openids?: string[]
}

function commandName(name?: string) {
  return name?.trim().replace(/^\//, '')
}

function panelMatches(panel: QqPanel, group: string) {
  const targets = panel.group_openids
  const items = panel.panel?.items
  return (
    panel.target_type === 'specific' &&
    Array.isArray(targets) &&
    targets.length === 1 &&
    targets[0] === group &&
    Array.isArray(items) &&
    items.length === COMMAND_PANEL.items.length &&
    COMMAND_PANEL.items.every(expected =>
      items.some(
        item =>
          item?.type === expected.type && commandName(item.name) === commandName(expected.name),
      ),
    )
  )
}

export async function syncQqGroupCommandPanel(config: QqBotConfig) {
  const group = config.allowedGroupOpenId
  if (!group) throw new Error('QQ allowed group is not configured')

  const listing = await qqBotApiRequest(config, '/panels?scope=group&limit=20', 'GET')
  const { records } = (await listing.json()) as { records?: QqPanel[] }
  if (!Array.isArray(records)) throw new Error('Unexpected QQ panel list')
  const existing = records.find(record => record?.panel?.remark === COMMAND_PANEL_REMARK)
  let panelId = existing?.panel_id
  if (panelId) {
    const path = `/panels/${encodeURIComponent(panelId)}`
    const current = (await (await qqBotApiRequest(config, path, 'GET')).json()) as QqPanel
    if (current.target_type !== 'specific' || !Array.isArray(current.group_openids)) {
      throw new Error('QQ command panel does not have specific group targets')
    }
    if (panelMatches(current, group)) return 'updated'
    await qqBotApiRequest(config, path, 'PUT', { panel: COMMAND_PANEL })
    if (!current.group_openids.includes(group)) {
      await qqBotApiRequest(config, `${path}/target`, 'PUT', { op: 'add', group_openids: [group] })
    }
    const previous = current.group_openids.filter(id => id !== group)
    for (let i = 0; i < previous.length; i += 20) {
      await qqBotApiRequest(config, `${path}/target`, 'PUT', {
        op: 'del',
        group_openids: previous.slice(i, i + 20),
      })
    }
  } else {
    if (existing) throw new Error('QQ panel record is missing its ID')
    const created = await qqBotApiRequest(config, '/panels', 'POST', {
      scope: 'group',
      target_type: 'specific',
      group_openids: [group],
      panel: COMMAND_PANEL,
    })
    panelId = ((await created.json()) as QqPanel).panel_id
    if (!panelId) throw new Error('QQ did not return the new panel ID')
  }

  let confirmed: QqPanel = {}
  for (const delay of [0, 350, 900, 1800]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    const reply = await qqBotApiRequest(config, `/panels/${encodeURIComponent(panelId)}`, 'GET')
    confirmed = (await reply.json()) as QqPanel
    if (panelMatches(confirmed, group)) return existing ? 'updated' : 'created'
  }
  const items = Array.isArray(confirmed.panel?.items) ? confirmed.panel.items : []
  const missing = COMMAND_PANEL.items.filter(
    expected => !items.some(item => commandName(item?.name) === commandName(expected.name)),
  )
  throw new Error(
    `QQ has not confirmed the new command panel (items: ${items.length}, missing: ${missing.map(item => item.name).join(', ') || 'none'}, targets: ${confirmed.group_openids?.length ?? 0})`,
  )
}
