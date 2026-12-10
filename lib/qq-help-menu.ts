import { QqBotApiError, qqBotApiRequest, type QqBotApiConfig } from './qq-bot-api.ts'

const categories = {
  checkin: {
    title: '签到与星尘',
    entries: [
      ['每日签到', '/签到', '稳定获得 10 星尘'],
      ['随机签到', '/随机签到', '随机 1 到 20 星尘，平均略低于 10'],
      ['签到排行', '/签到排行', '查看连续签到排行'],
      ['我的星尘', '/星尘', '查看余额和签到状态'],
      ['绑定账号', '/绑定 ', '填入你的官网登录用户名'],
    ],
  },
  events: {
    title: '职业赛事',
    entries: [
      ['今日赛程图', '/今日赛事', '查看今日的 S 级职业赛程和比分'],
      ['星尘竞猜', '/星尘竞猜', '查看可以参与竞猜的场次'],
      ['赛事竞猜榜', '/赛事竞猜榜', '查看职业赛胜负竞猜准确率'],
      ['最近社团赛', '/最近赛事', '查看社团当前赛事安排'],
    ],
  },
  voice: {
    title: 'KOOK 语音',
    entries: [['查看语音房', '/kook', '查看频道内在线人数和成员']],
  },
  loadouts: {
    title: '三角洲改枪码',
    entries: [['查找改枪码', '/改枪码 ', '填入武器名，例如 M4A1']],
  },
} as const

const menuLinks = [
  { id: 'register', label: '前往官网注册', url: 'https://cn.nbtesportsclub.online/register' },
  { id: 'kook', label: 'KOOK 频道', url: 'https://kook.vip/aifTYw' },
]

type Category = keyof typeof categories
type HelpPage = 'main' | Category

export function qqHelpPage(buttonData: string): HelpPage | null {
  if (!buttonData.startsWith('help:')) return null
  const key = buttonData.slice('help:'.length)
  return key === 'main' || Object.hasOwn(categories, key) ? (key as HelpPage) : null
}

const button = (page: HelpPage, label: string) => ({
  id: `help:${page}`,
  render_data: { label, visited_label: label, style: 1 },
  action: {
    type: 1,
    permission: { type: 2 },
    data: `help:${page}`,
    unsupport_tips: '请发送 /帮助 查看指令',
  },
})

const menuRejectionCodes = new Set([304036, 304057, 40034011, 40034029, 40034127])

export async function sendQqHelpMenu(
  config: QqBotApiConfig,
  groupOpenId: string,
  page: HelpPage,
  reply: { msg_id: string; msg_seq: 1 } | { event_id: string },
) {
  const view = page === 'main' ? null : categories[page]
  const heading = view?.title ?? '蛋酥功能菜单'
  const intro = view ? '点蓝字填入指令，确认后发送。' : '点下方分类查看可用指令。'
  const entries = view?.entries ?? []
  const lines = entries.map(
    ([label, command, detail]) =>
      `<qqbot-cmd-input text="${encodeURIComponent(command)}" show="${encodeURIComponent(label)}" reference="false" /> · ${detail}`,
  )
  const rows = view
    ? [{ buttons: [button('main', '返回主菜单')] }]
    : [
        {
          buttons: [
            button('checkin', categories.checkin.title),
            button('events', categories.events.title),
          ],
        },
        {
          buttons: [
            button('voice', categories.voice.title),
            button('loadouts', categories.loadouts.title),
          ],
        },
        {
          buttons: menuLinks.map(({ id, label, url }) => ({
            id: `link:${id}`,
            render_data: { label, visited_label: label, style: 0 },
            action: { type: 0, permission: { type: 2 }, data: url, unsupport_tips: url },
          })),
        },
      ]
  const path = `/groups/${encodeURIComponent(groupOpenId)}/messages`
  try {
    await qqBotApiRequest(config, path, 'POST', {
      ...reply,
      msg_type: 2,
      markdown: { content: [`## ${heading}`, intro, ...lines].join('\n\n') },
      keyboard: { content: { rows } },
    })
  } catch (error) {
    if (!(error instanceof QqBotApiError) || !menuRejectionCodes.has(error.code ?? 0)) throw error
    const commands = view
      ? entries
      : Object.values(categories).flatMap(category => [...category.entries])
    await qqBotApiRequest(config, path, 'POST', {
      ...reply,
      msg_type: 0,
      content: [
        heading,
        ...commands.map(([, command, detail]) => `${command.trim()} · ${detail}`),
        ...(!view ? menuLinks.map(({ label, url }) => `${label} · ${url}`) : []),
      ].join('\n'),
    })
  }
}
